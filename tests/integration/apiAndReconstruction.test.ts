import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { MatchRequestSchema } from "@/api/schemas";
import { executeMinimizedMatchPipeline, fetchPublicRates, checkApiHealth } from "@/api/client";
import { calculateDti, calculateExactEmi, reconstructLoanOffers } from "@/compute/local/loanCalculations";
import { AuditLogger, computePrivacyMetrics } from "@/privacy-engine/audit";
import { buildServer } from "@server/app";
import type { MetadataLogEntry } from "@server/routes/api";
import { generateSyntheticProfiles } from "../fixtures/syntheticProfiles";

function createFastifyFetchAdapter(app: FastifyInstance): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const parsedUrl = new URL(url, "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase() as "GET" | "POST";
    const headers = init?.headers as Record<string, string> | undefined;

    const injectRes = await app.inject({
      method,
      url: parsedUrl.pathname + parsedUrl.search,
      ...(headers ? { headers } : {}),
      ...(typeof init?.body === "string" ? { payload: init.body } : {})
    });

    return {
      ok: injectRes.statusCode >= 200 && injectRes.statusCode < 300,
      status: injectRes.statusCode,
      json: async () => injectRes.json()
    } as Response;
  }) as typeof fetch;
}

describe("API, Server Guard 422, & Local Reconstruction Integration", () => {
  let app: FastifyInstance;
  const serverMetadataLogs: MetadataLogEntry[] = [];
  let fetchAdapter: typeof fetch;

  beforeAll(async () => {
    app = await buildServer({ metadataLogSink: serverMetadataLogs });
    await app.ready();
    fetchAdapter = createFastifyFetchAdapter(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it("handles health and public rates with zero profile data", async () => {
    const health = await checkApiHealth({ fetchImpl: fetchAdapter });
    expect(health.ok).toBe(true);
    if (health.ok) expect(health.data.status).toBe("ok");

    const rates = await fetchPublicRates({ fetchImpl: fetchAdapter });
    expect(rates.ok).toBe(true);
    if (rates.ok) expect(rates.data.rates.length).toBeGreaterThan(0);
  });

  it("sends strictly canonical payload through gateway to server and reconstructs offers locally", async () => {
    const audit = new AuditLogger();
    const rawProfile = {
      monthlyIncome: 11200,
      monthlyDebt: 2100,
      savings: 60000,
      loanAmount: 45000,
      loanTenureMonths: 36,
      creditHistoryTier: "EXCELLENT" as const,
      name: "Synthetic Demo",
      nationalId: "000-99-8888"
    };

    const pipeline = await executeMinimizedMatchPipeline(rawProfile, "BALANCED", {
      fetchImpl: fetchAdapter,
      audit
    });

    expect(pipeline.decision.decision).toBe("REMOTE");
    expect(pipeline.transform?.ok).toBe(true);
    expect(pipeline.gatewayResponse?.ok).toBe(true);

    const sentPayload = MatchRequestSchema.parse(pipeline.transform?.payload);
    expect(Object.keys(sentPayload).sort()).toEqual([
      "creditHistoryBand",
      "dtiBand",
      "incomeBand",
      "loanAmountBand",
      "requestId",
      "schemaVersion",
      "tenureBand"
    ]);

    if (pipeline.gatewayResponse?.ok) {
      const reconstructed = reconstructLoanOffers(
        rawProfile,
        pipeline.gatewayResponse.data,
        audit
      );
      expect(reconstructed.ok).toBe(true);
      if (reconstructed.ok) {
        expect(reconstructed.indicativeOnly).toBe(true);
        expect(reconstructed.data.offers.length).toBeGreaterThan(0);
        const firstOffer = reconstructed.data.offers[0]!;
        const expectedEmi = calculateExactEmi(45000, firstOffer.indicativeAprPercent, 36);
        expect(firstOffer.emi.monthlyEmi).toBe(expectedEmi.monthlyEmi);
      }
    }

    const baselineBytes = new TextEncoder().encode(JSON.stringify(rawProfile)).length;
    const actualBytes = pipeline.gatewayResponse?.ok
      ? pipeline.gatewayResponse.guardResult.payloadBytes
      : 0;
    const metrics = computePrivacyMetrics({
      sensitiveFieldsWithheld: 3,
      sensitiveFieldsTransformed: 4,
      rawSensitiveFieldsSent: 0,
      rawHighlySensitiveFieldsSent: 0,
      baselineSensitiveFields: 7,
      baselineProfileBytes: baselineBytes,
      actualRequestBytes: actualBytes,
      localCompletedComputations: 4,
      totalCompletedComputations: 5
    });
    expect(metrics.rawHighlySensitiveFieldsSent).toBe(0);
    expect(metrics.sensitiveFieldReductionPercent).toBe(100);
    expect(metrics.payloadSizeReductionPercent).toBe(
      Number((((baselineBytes - actualBytes) / baselineBytes) * 100).toFixed(1))
    );

    const traditionalBaselineBytes = new TextEncoder().encode(
      JSON.stringify({
        ...rawProfile,
        email: "applicant@example.invalid",
        phone: "555-010-2000",
        address: "123 Traditional Form Lane",
        dob: "1990-05-20",
        employer: "Legacy Form Corp"
      })
    ).length;
    const traditionalMetrics = computePrivacyMetrics({
      sensitiveFieldsWithheld: 8,
      sensitiveFieldsTransformed: 4,
      rawSensitiveFieldsSent: 0,
      rawHighlySensitiveFieldsSent: 0,
      baselineSensitiveFields: 12,
      baselineProfileBytes: traditionalBaselineBytes,
      actualRequestBytes: actualBytes,
      localCompletedComputations: 4,
      totalCompletedComputations: 5
    });
    expect(traditionalMetrics.payloadSizeReductionPercent).toBeGreaterThan(0);
  });

  it("server guard independently returns HTTP 422 on unknown or prohibited fields without logging raw bodies", async () => {
    const adversarialPayloads = [
      {
        schemaVersion: "1",
        requestId: "ds_adv_00000001",
        incomeBand: "BAND_3",
        dtiBand: "BAND_2",
        loanAmountBand: "BAND_2",
        tenureBand: "BAND_2",
        creditHistoryBand: "GOOD",
        monthlyIncome: 7500
      },
      {
        schemaVersion: "1",
        requestId: "ds_adv_00000002",
        incomeBand: "BAND_3",
        dtiBand: "BAND_2",
        loanAmountBand: "BAND_2",
        tenureBand: "BAND_2",
        creditHistoryBand: "GOOD",
        nationalId: "000-55-6666"
      },
      {
        schemaVersion: "1",
        requestId: "alice@example.invalid",
        incomeBand: "BAND_3",
        dtiBand: "BAND_2",
        loanAmountBand: "BAND_2",
        tenureBand: "BAND_2",
        creditHistoryBand: "GOOD"
      }
    ];

    for (const payload of adversarialPayloads) {
      const matchRes = await app.inject({
        method: "POST",
        url: "/api/match",
        payload
      });
      expect(matchRes.statusCode).toBe(422);

      const guardTestRes = await app.inject({
        method: "POST",
        url: "/api/guard/test",
        payload
      });
      expect(guardTestRes.statusCode).toBe(422);
      const body = guardTestRes.json();
      expect(body.accepted).toBe(false);
    }

    const logString = JSON.stringify(serverMetadataLogs);
    expect(logString).not.toContain("7500");
    expect(logString).not.toContain("000-55-6666");
    expect(logString).not.toContain("alice@example.invalid");
  });

  it("achieves >= 95% deterministic result agreement across 220 synthetic profiles", async () => {
    const profiles = generateSyntheticProfiles(220);
    let agreed = 0;

    for (const profile of profiles) {
      const res = await executeMinimizedMatchPipeline(
        profile as unknown as Record<string, unknown>,
        "BALANCED",
        { fetchImpl: fetchAdapter }
      );
      expect(res.gatewayResponse?.ok).toBe(true);
      if (!res.gatewayResponse?.ok) continue;

      const reconstructed = reconstructLoanOffers(profile, res.gatewayResponse.data);
      expect(reconstructed.ok).toBe(true);
      if (!reconstructed.ok) continue;

      const exactDti = calculateDti(profile.monthlyDebt, profile.monthlyIncome).dtiRatio;
      const allMatchBaseline = reconstructed.data.offers.every((offer, idx) => {
        const rawMatch = res.gatewayResponse!.ok
          ? res.gatewayResponse!.data.matches[idx]!
          : null;
        if (!rawMatch) return false;
        const expectedFit =
          profile.loanAmount >= rawMatch.minAmount &&
          profile.loanAmount <= rawMatch.maxAmount &&
          profile.loanTenureMonths >= rawMatch.minTenureMonths &&
          profile.loanTenureMonths <= rawMatch.maxTenureMonths &&
          exactDti <= rawMatch.maxDtiRatio;
        return offer.fitsLocalConstraints === expectedFit;
      });

      if (allMatchBaseline) agreed++;
    }

    const agreementRate = agreed / profiles.length;
    expect(agreementRate).toBeGreaterThanOrEqual(0.95);
  });
});
