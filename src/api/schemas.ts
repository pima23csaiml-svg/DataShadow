import { z } from "zod";

/**
 * Canonical band enums for POST /api/match v1.
 * Band boundaries are defined in src/app/config/loanApp.config.ts.
 */
export const IncomeBandSchema = z.enum([
  "BAND_1",
  "BAND_2",
  "BAND_3",
  "BAND_4",
  "BAND_5"
]);

export const DtiBandSchema = z.enum([
  "BAND_1",
  "BAND_2",
  "BAND_3",
  "BAND_4"
]);

export const LoanAmountBandSchema = z.enum([
  "BAND_1",
  "BAND_2",
  "BAND_3",
  "BAND_4",
  "BAND_5"
]);

export const TenureBandSchema = z.enum([
  "BAND_1",
  "BAND_2",
  "BAND_3",
  "BAND_4"
]);

export const CreditHistoryBandSchema = z.enum([
  "NOT_PROVIDED",
  "POOR",
  "FAIR",
  "GOOD",
  "EXCELLENT"
]);

export type IncomeBand = z.infer<typeof IncomeBandSchema>;
export type DtiBand = z.infer<typeof DtiBandSchema>;
export type LoanAmountBand = z.infer<typeof LoanAmountBandSchema>;
export type TenureBand = z.infer<typeof TenureBandSchema>;
export type CreditHistoryBand = z.infer<typeof CreditHistoryBandSchema>;

export const EphemeralRequestIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{8,64}$/, "requestId must be an 8-64 char ephemeral token");

/**
 * Canonical POST /api/match request payload (v1).
 * Strict allowlist: unknown fields and raw personal/financial values are rejected.
 */
export const MatchRequestSchema = z
  .object({
    schemaVersion: z.literal("1"),
    requestId: EphemeralRequestIdSchema,
    incomeBand: IncomeBandSchema,
    dtiBand: DtiBandSchema,
    loanAmountBand: LoanAmountBandSchema,
    tenureBand: TenureBandSchema,
    creditHistoryBand: CreditHistoryBandSchema
  })
  .strict();

export type MatchRequest = z.infer<typeof MatchRequestSchema>;

export const IndicativeTierSchema = z.enum([
  "PRE_QUALIFIED_INDICATIVE",
  "CONDITIONAL_INDICATIVE",
  "OUT_OF_BAND"
]);

export const LenderMatchSchema = z
  .object({
    lenderId: z.string().min(1).max(64),
    lenderName: z.string().min(1).max(120),
    productName: z.string().min(1).max(120),
    indicativeAprPercent: z.number().min(0).max(100),
    minAmount: z.number().nonnegative(),
    maxAmount: z.number().positive(),
    minTenureMonths: z.number().int().positive(),
    maxTenureMonths: z.number().int().positive(),
    maxDtiRatio: z.number().min(0).max(1),
    processingFeePercent: z.number().min(0).max(10),
    indicativeTier: IndicativeTierSchema,
    notes: z.string().max(240)
  })
  .strict();

export type LenderMatch = z.infer<typeof LenderMatchSchema>;

export const MatchResponseSchema = z
  .object({
    schemaVersion: z.literal("1"),
    requestId: EphemeralRequestIdSchema,
    generatedAt: z.string().datetime(),
    disclaimer: z.string().min(1).max(300),
    matches: z.array(LenderMatchSchema).max(20)
  })
  .strict();

export type MatchResponse = z.infer<typeof MatchResponseSchema>;

export const PublicRateSchema = z
  .object({
    category: z.string().min(1).max(80),
    benchmarkAprRange: z
      .object({
        minPercent: z.number().min(0).max(100),
        maxPercent: z.number().min(0).max(100)
      })
      .strict(),
    typicalTenureMonths: z.array(z.number().int().positive()).max(10),
    updatedAt: z.string().datetime()
  })
  .strict();

export type PublicRate = z.infer<typeof PublicRateSchema>;

export const RatesResponseSchema = z
  .object({
    schemaVersion: z.literal("1"),
    rates: z.array(PublicRateSchema).max(20),
    disclaimer: z.string().min(1).max(300)
  })
  .strict();

export type RatesResponse = z.infer<typeof RatesResponseSchema>;

export const HealthResponseSchema = z
  .object({
    status: z.literal("ok"),
    schemaVersion: z.literal("1"),
    timestamp: z.string().datetime()
  })
  .strict();

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const GuardTestResponseSchema = z
  .object({
    accepted: z.boolean(),
    schemaVersion: z.literal("1"),
    requestId: z.string().optional(),
    errorCode: z.string().optional(),
    rejectedFieldNames: z.array(z.string()).optional(),
    message: z.string()
  })
  .strict();

export type GuardTestResponse = z.infer<typeof GuardTestResponseSchema>;
