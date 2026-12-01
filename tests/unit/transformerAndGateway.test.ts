import { describe, expect, it, vi } from "vitest";
import { MatchRequestSchema } from "@/api/schemas";
import { loanAppConfig } from "@/app/config/loanApp.config";
import { AuditLogger } from "@/privacy-engine/audit";
import { classifyRecord } from "@/privacy-engine/classifier";
import {
  sendViaOutboundGateway,
  validateOutboundPayload
} from "@/privacy-engine/gateway";
import { transformForRemote } from "@/privacy-engine/transformer";

const SAMPLE_PROFILE = {
  monthlyIncome: 9200,
  monthlyDebt: 2100,
  savings: 45000,
  loanAmount: 38000,
  loanTenureMonths: 36,
  creditHistoryTier: "GOOD",
  name: "Synthetic Applicant",
  nationalId: "000-12-3456",
  email: "synthetic@example.invalid"
};

describe("Transformer & Outbound Privacy Gateway", () => {
  it("produces deterministic canonical bands and drops raw savings & PII", () => {
    const classifications = classifyRecord(SAMPLE_PROFILE, loanAppConfig);
    for (const mode of ["STRICT", "BALANCED", "PERFORMANCE"] as const) {
      const result = transformForRemote(
        SAMPLE_PROFILE,
        classifications,
        loanAppConfig,
        "match-v1",
        mode
      );
      expect(result.ok).toBe(true);
      expect(result.payload).not.toBeNull();
      const parsed = MatchRequestSchema.parse(result.payload);
      expect(parsed.schemaVersion).toBe("1");
      expect(parsed.incomeBand).toBe("BAND_4");
      expect(parsed.dtiBand).toBe("BAND_2"); // 2100/9200 = 0.228
      expect(parsed.loanAmountBand).toBe("BAND_3");
      expect(parsed.tenureBand).toBe("BAND_2");
      expect(parsed.creditHistoryBand).toBe("GOOD");
      expect(result.droppedFields).toContain("savings");
      expect(result.droppedFields).toContain("nationalId");
      expect(result.droppedFields).toContain("email");
      expect(JSON.stringify(result.payload)).not.toContain("9200");
      expect(JSON.stringify(result.payload)).not.toContain("000-12-3456");
      expect(JSON.stringify(result.payload)).not.toContain("synthetic@example.invalid");
    }
  });

  it("blocks unknown fields, nested objects, exact numeric fields, and PII patterns before fetch", async () => {
    const schemaConfig = loanAppConfig.remoteSchemas["match-v1"]!;
    const validBase = {
      schemaVersion: "1",
      requestId: "ds_1234567890abcdef",
      incomeBand: "BAND_4",
      dtiBand: "BAND_2",
      loanAmountBand: "BAND_3",
      tenureBand: "BAND_2",
      creditHistoryBand: "GOOD"
    };

    const adversarialCases = [
      { ...validBase, monthlyIncome: 9200 },
      { ...validBase, nationalId: "000-12-3456" },
      { ...validBase, nested: { secret: "x" } },
      { ...validBase, incomeBand: 9200 },
      { ...validBase, requestId: "alice@example.invalid" }
    ];

    const fetchSpy = vi.fn();
    const audit = new AuditLogger();

    for (const badPayload of adversarialCases) {
      const guardRes = validateOutboundPayload(badPayload, schemaConfig, SAMPLE_PROFILE);
      expect(guardRes.allowed).toBe(false);

      const gwRes = await sendViaOutboundGateway({
        config: loanAppConfig,
        schemaId: "match-v1",
        payload: badPayload,
        fetchImpl: fetchSpy as unknown as typeof fetch,
        audit,
        rawSensitiveValues: SAMPLE_PROFILE
      });
      expect(gwRes.ok).toBe(false);
      expect(gwRes.blocked).toBe(true);
    }

    expect(fetchSpy).not.toHaveBeenCalled();

    const serializedAudit = JSON.stringify(audit.list());
    expect(serializedAudit).not.toContain("9200");
    expect(serializedAudit).not.toContain("000-12-3456");
    expect(serializedAudit).not.toContain("alice@example.invalid");
  });

  it("rejects unexpected fields returned by a misbehaving server", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        schemaVersion: "1",
        requestId: "ds_1234567890abcdef",
        generatedAt: new Date().toISOString(),
        disclaimer: "Mock",
        matches: [],
        unexpectedServerField: "should-be-rejected"
      })
    });

    const validBase = {
      schemaVersion: "1",
      requestId: "ds_1234567890abcdef",
      incomeBand: "BAND_4",
      dtiBand: "BAND_2",
      loanAmountBand: "BAND_3",
      tenureBand: "BAND_2",
      creditHistoryBand: "GOOD"
    };

    const res = await sendViaOutboundGateway({
      config: loanAppConfig,
      schemaId: "match-v1",
      payload: validBase,
      fetchImpl: fetchSpy as unknown as typeof fetch
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errorCode).toBe("RESPONSE_SCHEMA_INVALID");
    }
  });
});
