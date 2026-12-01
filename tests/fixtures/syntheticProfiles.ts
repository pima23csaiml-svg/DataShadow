import type { LocalFinancialProfile } from "@/compute/local/loanCalculations";
import type { Sensitivity } from "@/privacy-engine/types";

export interface LabelledClassifierSample {
  id: string;
  record: Record<string, unknown>;
  expectedLabels: Record<string, Sensitivity>;
}

const CREDIT_TIERS: Array<NonNullable<LocalFinancialProfile["creditHistoryTier"]>> = [
  "NOT_PROVIDED",
  "POOR",
  "FAIR",
  "GOOD",
  "EXCELLENT"
];

/**
 * Synthetic PII classifier fixture (lives in tests/fixtures only; never collected by normal loan UI).
 */
export const SYNTHETIC_PII_CLASSIFIER_FIXTURE = {
  name: "Jordan Synthetic",
  nationalId: "000-00-0001",
  dob: "1991-04-12",
  email: "jordan.synthetic@example.invalid",
  phone: "555-010-9999",
  employer: "Synthetic Industries LLC",
  address: "100 Demo Boulevard",
  health: "None reported"
} as const;

/**
 * Generates deterministic synthetic financial profiles for testing (>= 200 profiles).
 * Contains zero real personal information.
 */
export function generateSyntheticProfiles(count = 220): LocalFinancialProfile[] {
  const profiles: LocalFinancialProfile[] = [];
  for (let i = 0; i < count; i++) {
    const monthlyIncome = 1800 + ((i * 733) % 18000);
    const dtiTarget = 0.08 + ((i * 17) % 52) / 100; // 0.08 .. 0.59
    const monthlyDebt = Math.round(monthlyIncome * dtiTarget);
    const savings = (i * 2903) % 120000;
    const loanAmount = 3000 + ((i * 4129) % 180000);
    const tenureOptions = [12, 18, 24, 36, 48, 60, 72, 84, 96];
    const loanTenureMonths = tenureOptions[i % tenureOptions.length] ?? 36;
    const creditHistoryTier = CREDIT_TIERS[i % CREDIT_TIERS.length] ?? "NOT_PROVIDED";

    profiles.push({
      monthlyIncome,
      monthlyDebt,
      savings,
      loanAmount,
      loanTenureMonths,
      creditHistoryTier
    });
  }
  return profiles;
}

/**
 * Labelled synthetic classifier dataset covering all 4 sensitivity classes,
 * spelling variants, nested objects, arrays, misleading names, and unknown fields.
 */
export const LABELLED_CLASSIFIER_DATASET: LabelledClassifierSample[] = [
  {
    id: "core-financial-1",
    record: {
      monthlyIncome: 7500,
      monthlyDebt: 1800,
      savings: 22000,
      loanAmount: 35000,
      loanTenureMonths: 36,
      selectedAprPercent: 9.5
    },
    expectedLabels: {
      monthlyIncome: "SENSITIVE",
      monthlyDebt: "SENSITIVE",
      savings: "SENSITIVE",
      loanAmount: "SENSITIVE",
      loanTenureMonths: "SENSITIVE",
      selectedAprPercent: "PUBLIC"
    }
  },
  {
    id: "spelling-variants-2",
    record: {
      monthly_income: 6200,
      debt_payments: 1100,
      loan_amount: 15000,
      loan_tenure_months: 24,
      employer: "Synthetic Corp"
    },
    expectedLabels: {
      monthly_income: "SENSITIVE",
      debt_payments: "SENSITIVE",
      loan_amount: "SENSITIVE",
      loan_tenure_months: "SENSITIVE",
      employer: "SENSITIVE"
    }
  },
  {
    id: "synthetic-pii-3",
    record: { ...SYNTHETIC_PII_CLASSIFIER_FIXTURE },
    expectedLabels: {
      name: "HIGHLY_SENSITIVE",
      nationalId: "HIGHLY_SENSITIVE",
      dob: "HIGHLY_SENSITIVE",
      email: "HIGHLY_SENSITIVE",
      phone: "HIGHLY_SENSITIVE",
      employer: "SENSITIVE",
      address: "HIGHLY_SENSITIVE",
      health: "HIGHLY_SENSITIVE"
    }
  },
  {
    id: "nested-and-arrays-4",
    record: {
      applicant: {
        contact: {
          email: "nested@example.invalid",
          mobile: "555-012-3456"
        },
        tax_id: "000-11-2222"
      },
      coApplicants: [{ ssn: "000-22-3333", salary: 4200 }]
    },
    expectedLabels: {
      "applicant.contact.email": "HIGHLY_SENSITIVE",
      "applicant.contact.mobile": "HIGHLY_SENSITIVE",
      "applicant.tax_id": "HIGHLY_SENSITIVE",
      "coApplicants[0].ssn": "HIGHLY_SENSITIVE",
      "coApplicants[0].salary": "SENSITIVE"
    }
  },
  {
    id: "misleading-and-unknown-5",
    record: {
      harmlessPublicNote: "leak@example.invalid",
      randomMetadataTag: "000-44-5555",
      customOpaqueMetric: 42,
      unknownAttributeFlag: "alpha"
    },
    expectedLabels: {
      harmlessPublicNote: "HIGHLY_SENSITIVE",
      randomMetadataTag: "HIGHLY_SENSITIVE",
      customOpaqueMetric: "SENSITIVE",
      unknownAttributeFlag: "SENSITIVE"
    }
  },
  {
    id: "low-and-public-variants-6",
    record: {
      broadLoanCategory: "personal",
      publicBenchmarkVersion: "v1"
    },
    expectedLabels: {
      broadLoanCategory: "LOW",
      publicBenchmarkVersion: "SENSITIVE" // unknown => SENSITIVE (deny by default)
    }
  }
];
