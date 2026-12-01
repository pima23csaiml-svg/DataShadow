import { describe, expect, it } from "vitest";
import {
  HealthResponseSchema,
  MatchRequestSchema,
  MatchResponseSchema,
  RatesResponseSchema
} from "@/api/schemas";

describe("Canonical Zod Contracts", () => {
  const validMatchPayload = {
    schemaVersion: "1" as const,
    requestId: "ds_1234567890abcdef",
    incomeBand: "BAND_3" as const,
    dtiBand: "BAND_2" as const,
    loanAmountBand: "BAND_3" as const,
    tenureBand: "BAND_2" as const,
    creditHistoryBand: "NOT_PROVIDED" as const
  };

  it("accepts canonical POST /api/match payload including NOT_PROVIDED creditHistoryBand", () => {
    const parsed = MatchRequestSchema.safeParse(validMatchPayload);
    expect(parsed.success).toBe(true);
  });

  it("rejects unknown keys and exact raw income/debt/PII fields", () => {
    expect(
      MatchRequestSchema.safeParse({ ...validMatchPayload, income: 8500 }).success
    ).toBe(false);
    expect(
      MatchRequestSchema.safeParse({ ...validMatchPayload, monthlyIncome: 8500 }).success
    ).toBe(false);
    expect(
      MatchRequestSchema.safeParse({ ...validMatchPayload, unknownField: "abc" }).success
    ).toBe(false);
    expect(
      MatchRequestSchema.safeParse({ ...validMatchPayload, nationalId: "000-11-2222" }).success
    ).toBe(false);
    expect(
      MatchRequestSchema.safeParse({ ...validMatchPayload, incomeBand: 8500 }).success
    ).toBe(false);
  });

  it("enforces strict schemas on MatchResponse, RatesResponse, and HealthResponse", () => {
    expect(
      HealthResponseSchema.safeParse({
        status: "ok",
        schemaVersion: "1",
        timestamp: new Date().toISOString(),
        extra: true
      }).success
    ).toBe(false);

    expect(
      RatesResponseSchema.safeParse({
        schemaVersion: "1",
        disclaimer: "Synthetic rates",
        rates: [
          {
            category: "Demo",
            benchmarkAprRange: { minPercent: 8, maxPercent: 12 },
            typicalTenureMonths: [12, 24],
            updatedAt: new Date().toISOString()
          }
        ]
      }).success
    ).toBe(true);

    expect(
      MatchResponseSchema.safeParse({
        schemaVersion: "1",
        requestId: "ds_1234567890abcdef",
        generatedAt: new Date().toISOString(),
        disclaimer: "Indicative only",
        matches: [
          {
            lenderId: "l1",
            lenderName: "Demo Bank",
            productName: "Demo Loan",
            indicativeAprPercent: 9.5,
            minAmount: 1000,
            maxAmount: 50000,
            minTenureMonths: 12,
            maxTenureMonths: 60,
            maxDtiRatio: 0.45,
            processingFeePercent: 1,
            indicativeTier: "PRE_QUALIFIED_INDICATIVE",
            notes: "Indicative"
          }
        ]
      }).success
    ).toBe(true);
  });
});
