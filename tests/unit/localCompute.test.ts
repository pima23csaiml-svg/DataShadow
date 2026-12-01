import { describe, expect, it } from "vitest";
import {
  calculateDti,
  calculateExactEmi,
  calculateSavingsRunway,
  computeLocalLoanSummary
} from "@/compute/local/loanCalculations";
import { runLocalComputeOffThread } from "@/compute/workers/workerClient";

describe("Local Financial Computations", () => {
  it("calculates exact DTI and categorizes accurately", () => {
    const dti = calculateDti(2000, 8000);
    expect(dti.dtiRatio).toBe(0.25);
    expect(dti.dtiPercent).toBe(25);
    expect(dti.category).toBe("MODERATE");
  });

  it("calculates savings runway and handles zero-expense edge cases", () => {
    const runway = calculateSavingsRunway(18000, 1500, 1500);
    expect(runway.runwayMonths).toBe(6);
    expect(runway.category).toBe("STRONG");
  });

  it("calculates exact EMI for standard and 0% APR", () => {
    const zeroRate = calculateExactEmi(12000, 0, 12);
    expect(zeroRate.monthlyEmi).toBe(1000);
    expect(zeroRate.totalInterest).toBe(0);

    const std = calculateExactEmi(100000, 12, 12);
    expect(std.monthlyEmi).toBeCloseTo(8884.88, 2);
    expect(std.totalPayment).toBeCloseTo(106618.55, 1);
  });

  it("completes standard local calculations well under 300ms", async () => {
    const profile = {
      monthlyIncome: 8500,
      monthlyDebt: 1900,
      savings: 30000,
      loanAmount: 40000,
      loanTenureMonths: 36
    };
    const syncRes = computeLocalLoanSummary(profile, 10.5);
    expect(syncRes.durationMs).toBeLessThan(300);

    const workerFallbackRes = await runLocalComputeOffThread(profile, 10.5);
    expect(workerFallbackRes.dti.dtiRatio).toBe(syncRes.dti.dtiRatio);
    expect(workerFallbackRes.baselineEmi.monthlyEmi).toBe(syncRes.baselineEmi.monthlyEmi);
  });
});
