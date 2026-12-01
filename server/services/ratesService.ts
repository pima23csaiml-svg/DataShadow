import type { RatesResponse } from "@server/schemas";

export function getPublicDemoRates(): RatesResponse {
  const updatedAt = new Date().toISOString();
  return {
    schemaVersion: "1",
    disclaimer:
      "Public synthetic benchmark rates for demonstration purposes only; not real financial offers.",
    rates: [
      {
        category: "Prime Personal Loan (Demo)",
        benchmarkAprRange: { minPercent: 7.5, maxPercent: 12.5 },
        typicalTenureMonths: [12, 24, 36, 48, 60],
        updatedAt
      },
      {
        category: "Standard Installment Loan (Demo)",
        benchmarkAprRange: { minPercent: 9.5, maxPercent: 16.5 },
        typicalTenureMonths: [12, 24, 36, 48],
        updatedAt
      },
      {
        category: "Starter Micro-Loan (Demo)",
        benchmarkAprRange: { minPercent: 11.0, maxPercent: 19.5 },
        typicalTenureMonths: [6, 12, 24, 36],
        updatedAt
      }
    ]
  };
}
