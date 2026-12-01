import { z } from "zod";
import {
  HealthResponseSchema,
  MatchRequestSchema,
  MatchResponseSchema,
  RatesResponseSchema
} from "@/api/schemas";
import type { BandDefinition, PrivacyAppConfig } from "@/privacy-engine/types";

/**
 * Documented band boundaries for the Loan Eligibility reference application.
 * All loan-specific fields, thresholds, computations, and remote schemas live here.
 *
 * Band Boundaries:
 * - Income (monthly net): BAND_1 (< 2,500), BAND_2 (2,500-4,999), BAND_3 (5,000-8,499), BAND_4 (8,500-14,999), BAND_5 (15,000+)
 * - DTI (monthlyDebt / monthlyIncome): BAND_1 (< 20%), BAND_2 (20%-35.9%), BAND_3 (36%-49.9%), BAND_4 (50%+)
 * - Loan Amount: BAND_1 (< 10,000), BAND_2 (10,000-24,999), BAND_3 (25,000-59,999), BAND_4 (60,000-149,999), BAND_5 (150,000+)
 * - Tenure (months): BAND_1 (1-23), BAND_2 (24-47), BAND_3 (48-83), BAND_4 (84+)
 */
export const INCOME_BANDS: BandDefinition[] = [
  { band: "BAND_1", minInclusive: 0, maxExclusive: 2500, label: "Up to 2,499 / mo" },
  { band: "BAND_2", minInclusive: 2500, maxExclusive: 5000, label: "2,500 – 4,999 / mo" },
  { band: "BAND_3", minInclusive: 5000, maxExclusive: 8500, label: "5,000 – 8,499 / mo" },
  { band: "BAND_4", minInclusive: 8500, maxExclusive: 15000, label: "8,500 – 14,999 / mo" },
  { band: "BAND_5", minInclusive: 15000, maxExclusive: null, label: "15,000+ / mo" }
];

export const DTI_BANDS: BandDefinition[] = [
  { band: "BAND_1", minInclusive: 0, maxExclusive: 0.2, label: "Low (< 20%)" },
  { band: "BAND_2", minInclusive: 0.2, maxExclusive: 0.36, label: "Moderate (20% – 35.9%)" },
  { band: "BAND_3", minInclusive: 0.36, maxExclusive: 0.5, label: "Elevated (36% – 49.9%)" },
  { band: "BAND_4", minInclusive: 0.5, maxExclusive: null, label: "High (50%+)" }
];

export const LOAN_AMOUNT_BANDS: BandDefinition[] = [
  { band: "BAND_1", minInclusive: 0, maxExclusive: 10000, label: "Under 10,000" },
  { band: "BAND_2", minInclusive: 10000, maxExclusive: 25000, label: "10,000 – 24,999" },
  { band: "BAND_3", minInclusive: 25000, maxExclusive: 60000, label: "25,000 – 59,999" },
  { band: "BAND_4", minInclusive: 60000, maxExclusive: 150000, label: "60,000 – 149,999" },
  { band: "BAND_5", minInclusive: 150000, maxExclusive: null, label: "150,000+" }
];

export const TENURE_BANDS: BandDefinition[] = [
  { band: "BAND_1", minInclusive: 1, maxExclusive: 24, label: "Short (1 – 23 months)" },
  { band: "BAND_2", minInclusive: 24, maxExclusive: 48, label: "Medium (24 – 47 months)" },
  { band: "BAND_3", minInclusive: 48, maxExclusive: 84, label: "Long (48 – 83 months)" },
  { band: "BAND_4", minInclusive: 84, maxExclusive: null, label: "Extended (84+ months)" }
];

export const LOAN_COMPUTATION_IDS = {
  DTI: "dtiCalc",
  SAVINGS_RUNWAY: "savingsRunway",
  LOCAL_RISK_TIER: "localRiskTier",
  EMI: "emiCalc",
  LENDER_MATCH: "lenderMatch",
  PUBLIC_RATES: "publicRateLookup"
} as const;

export const loanAppConfig: PrivacyAppConfig = {
  appId: "datashadow-loan-checker",
  appName: "Loan Eligibility & Financial Health Checker",
  fields: [
    {
      key: "monthlyIncome",
      label: "Monthly Net Income",
      sensitivity: "SENSITIVE",
      defaultTransform: "GENERALIZE",
      allowedRemoteRepresentations: ["incomeBand"],
      allowPolicyOverride: true,
      requiredForCoreWorkflow: true
    },
    {
      key: "monthlyDebt",
      label: "Monthly Debt Payments",
      sensitivity: "SENSITIVE",
      defaultTransform: "DERIVE",
      allowedRemoteRepresentations: ["dtiBand"],
      allowPolicyOverride: true,
      requiredForCoreWorkflow: true
    },
    {
      key: "savings",
      label: "Liquid Savings",
      sensitivity: "SENSITIVE",
      defaultTransform: "DROP",
      allowedRemoteRepresentations: [],
      allowPolicyOverride: true,
      requiredForCoreWorkflow: true
    },
    {
      key: "loanAmount",
      label: "Requested Loan Amount",
      sensitivity: "SENSITIVE",
      defaultTransform: "GENERALIZE",
      allowedRemoteRepresentations: ["loanAmountBand"],
      allowPolicyOverride: true,
      requiredForCoreWorkflow: true
    },
    {
      key: "loanTenureMonths",
      label: "Loan Tenure (Months)",
      sensitivity: "SENSITIVE",
      defaultTransform: "GENERALIZE",
      allowedRemoteRepresentations: ["tenureBand"],
      allowPolicyOverride: true,
      requiredForCoreWorkflow: true
    },
    {
      key: "creditHistoryTier",
      label: "Self-Reported Credit Tier",
      sensitivity: "SENSITIVE",
      defaultTransform: "GENERALIZE",
      allowedRemoteRepresentations: ["creditHistoryBand"],
      allowPolicyOverride: true,
      requiredForCoreWorkflow: false
    },
    {
      key: "selectedAprPercent",
      label: "Selected Indicative APR (%)",
      sensitivity: "PUBLIC",
      defaultTransform: "DROP",
      allowedRemoteRepresentations: [],
      allowPolicyOverride: false,
      requiredForCoreWorkflow: false
    }
  ],
  fieldAliases: {
    income: "monthlyIncome",
    monthly_income: "monthlyIncome",
    net_monthly_income: "monthlyIncome",
    debt: "monthlyDebt",
    monthly_debt: "monthlyDebt",
    debt_payments: "monthlyDebt",
    total_savings: "savings",
    liquid_savings: "savings",
    requestedLoanAmount: "loanAmount",
    loan_amount: "loanAmount",
    amount: "loanAmount",
    tenureMonths: "loanTenureMonths",
    tenure: "loanTenureMonths",
    tenure_months: "loanTenureMonths",
    loan_tenure_months: "loanTenureMonths",
    loan_term_months: "loanTenureMonths",
    creditScoreTier: "creditHistoryTier",
    credit_history: "creditHistoryTier"
  },
  computations: [
    {
      id: LOAN_COMPUTATION_IDS.DTI,
      name: "Debt-to-Income (DTI) Ratio",
      description: "Computes exact DTI percentage locally from monthly debt and monthly income.",
      inputFields: ["monthlyIncome", "monthlyDebt"],
      allowedModes: ["LOCAL"],
      estimatedCostMs: 5,
      needsPersonalData: true,
      localOnly: true,
      preferLocal: true,
      requiresLocalCapability: "local-compute"
    },
    {
      id: LOAN_COMPUTATION_IDS.SAVINGS_RUNWAY,
      name: "Savings Runway",
      description: "Estimates how many months liquid savings can cover debt/living obligations.",
      inputFields: ["savings", "monthlyDebt"],
      allowedModes: ["LOCAL"],
      estimatedCostMs: 5,
      needsPersonalData: true,
      localOnly: true,
      preferLocal: true,
      requiresLocalCapability: "local-compute"
    },
    {
      id: LOAN_COMPUTATION_IDS.LOCAL_RISK_TIER,
      name: "Indicative Local Risk Tier",
      description: "Derives a local-only financial resilience tier without transmitting raw inputs.",
      inputFields: ["monthlyIncome", "monthlyDebt", "savings"],
      allowedModes: ["LOCAL"],
      estimatedCostMs: 15,
      needsPersonalData: true,
      localOnly: true,
      preferLocal: true,
      requiresLocalCapability: "web-worker"
    },
    {
      id: LOAN_COMPUTATION_IDS.EMI,
      name: "Exact Monthly EMI Schedule",
      description: "Calculates exact monthly EMI and total interest locally using exact principal and tenure.",
      inputFields: ["loanAmount", "loanTenureMonths", "selectedAprPercent"],
      allowedModes: ["LOCAL"],
      estimatedCostMs: 10,
      needsPersonalData: true,
      localOnly: true,
      preferLocal: true,
      requiresLocalCapability: "local-compute"
    },
    {
      id: LOAN_COMPUTATION_IDS.LENDER_MATCH,
      name: "Minimized Lender / Product Matching",
      description: "Sends only canonical coarse bands to retrieve indicative lender matches.",
      inputFields: ["monthlyIncome", "monthlyDebt", "loanAmount", "loanTenureMonths"],
      allowedModes: ["REMOTE"],
      estimatedCostMs: 250,
      needsPersonalData: true,
      localOnly: false,
      preferLocal: false,
      remoteEndpoint: "/api/match",
      remoteSchemaId: "match-v1"
    },
    {
      id: LOAN_COMPUTATION_IDS.PUBLIC_RATES,
      name: "Public Benchmark Rate Lookup",
      description: "Fetches public benchmark APR ranges without sending any personal profile.",
      inputFields: [],
      allowedModes: ["REMOTE"],
      estimatedCostMs: 120,
      needsPersonalData: false,
      localOnly: false,
      preferLocal: false,
      remoteEndpoint: "/api/rates",
      remoteSchemaId: "rates-v1"
    }
  ],
  remoteSchemas: {
    "match-v1": {
      schemaId: "match-v1",
      endpoint: "/api/match",
      method: "POST",
      requestSchema: MatchRequestSchema,
      responseSchema: MatchResponseSchema,
      allowedModes: ["STRICT", "BALANCED", "PERFORMANCE"],
      transforms: [
        { kind: "STATIC", targetField: "schemaVersion", value: "1" },
        { kind: "PSEUDONYMIZE", targetField: "requestId" },
        {
          kind: "GENERALIZE",
          sourceField: "monthlyIncome",
          targetField: "incomeBand",
          bands: INCOME_BANDS
        },
        {
          kind: "DERIVE",
          sourceFields: ["monthlyDebt", "monthlyIncome"],
          targetField: "dtiBand",
          deriveNumeric: (inputs) => {
            const debt = Number(inputs["monthlyDebt"]);
            const income = Number(inputs["monthlyIncome"]);
            if (!Number.isFinite(debt) || !Number.isFinite(income) || income <= 0 || debt < 0) {
              return null;
            }
            return debt / income;
          },
          bands: DTI_BANDS
        },
        {
          kind: "GENERALIZE",
          sourceField: "loanAmount",
          targetField: "loanAmountBand",
          bands: LOAN_AMOUNT_BANDS
        },
        {
          kind: "GENERALIZE",
          sourceField: "loanTenureMonths",
          targetField: "tenureBand",
          bands: TENURE_BANDS
        },
        {
          kind: "CATEGORICAL",
          sourceField: "creditHistoryTier",
          targetField: "creditHistoryBand",
          defaultValue: "NOT_PROVIDED",
          mapping: {
            NOT_PROVIDED: "NOT_PROVIDED",
            POOR: "POOR",
            FAIR: "FAIR",
            GOOD: "GOOD",
            EXCELLENT: "EXCELLENT"
          }
        }
      ]
    },
    "rates-v1": {
      schemaId: "rates-v1",
      endpoint: "/api/rates",
      method: "GET",
      requestSchema: z.undefined(),
      responseSchema: RatesResponseSchema,
      allowedModes: ["STRICT", "BALANCED", "PERFORMANCE"],
      transforms: []
    },
    "health-v1": {
      schemaId: "health-v1",
      endpoint: "/api/health",
      method: "GET",
      requestSchema: z.undefined(),
      responseSchema: HealthResponseSchema,
      allowedModes: ["STRICT", "BALANCED", "PERFORMANCE"],
      transforms: []
    }
  }
};
