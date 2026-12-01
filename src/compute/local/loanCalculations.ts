import { MatchResponseSchema, type LenderMatch, type MatchResponse } from "@/api/schemas";
import { AuditLogger, reconstructWithLocalContext } from "@/privacy-engine";

export interface LocalFinancialProfile {
  monthlyIncome: number;
  monthlyDebt: number;
  savings: number;
  loanAmount: number;
  loanTenureMonths: number;
  estimatedMonthlyExpenses?: number;
  creditHistoryTier?: "NOT_PROVIDED" | "POOR" | "FAIR" | "GOOD" | "EXCELLENT";
}

export interface DtiResult {
  dtiRatio: number;
  dtiPercent: number;
  category: "LOW" | "MODERATE" | "ELEVATED" | "HIGH";
}

export interface SavingsRunwayResult {
  runwayMonths: number;
  monthlyBurnEstimate: number;
  category: "CRITICAL" | "LIMITED" | "ADEQUATE" | "STRONG";
}

export interface LocalRiskTierResult {
  tier: "STRONG" | "MODERATE" | "CAUTIOUS" | "HIGH_STRESS";
  scoreFactors: {
    dtiRatio: number;
    savingsRunwayMonths: number;
    loanToAnnualIncomeRatio: number;
  };
  explanation: string;
}

export interface EmiResult {
  principal: number;
  annualRatePercent: number;
  tenureMonths: number;
  monthlyEmi: number;
  totalPayment: number;
  totalInterest: number;
}

export interface LocalSummaryResult {
  dti: DtiResult;
  savingsRunway: SavingsRunwayResult;
  riskTier: LocalRiskTierResult;
  baselineEmi: EmiResult;
  computedAt: string;
  durationMs: number;
}

export interface ReconstructedLenderOffer {
  lenderId: string;
  lenderName: string;
  productName: string;
  indicativeAprPercent: number;
  indicativeTier: LenderMatch["indicativeTier"];
  emi: EmiResult;
  processingFeeAmount: number;
  postLoanDtiRatio: number;
  fitsLocalConstraints: boolean;
  constraintReasons: string[];
  notes: string;
}

export interface ReconstructedMatchResult {
  requestId: string;
  disclaimer: string;
  indicativeOnly: true;
  offers: ReconstructedLenderOffer[];
}

export function calculateDti(monthlyDebt: number, monthlyIncome: number): DtiResult {
  if (!Number.isFinite(monthlyDebt) || !Number.isFinite(monthlyIncome) || monthlyIncome <= 0 || monthlyDebt < 0) {
    throw new Error("Invalid inputs for DTI calculation: monthlyIncome must be > 0 and monthlyDebt >= 0.");
  }
  const dtiRatio = monthlyDebt / monthlyIncome;
  const dtiPercent = Number((dtiRatio * 100).toFixed(2));
  let category: DtiResult["category"] = "LOW";
  if (dtiRatio >= 0.5) category = "HIGH";
  else if (dtiRatio >= 0.36) category = "ELEVATED";
  else if (dtiRatio >= 0.2) category = "MODERATE";

  return {
    dtiRatio: Number(dtiRatio.toFixed(4)),
    dtiPercent,
    category
  };
}

export function calculateSavingsRunway(
  savings: number,
  monthlyDebt: number,
  estimatedMonthlyExpenses = 0
): SavingsRunwayResult {
  if (!Number.isFinite(savings) || savings < 0 || !Number.isFinite(monthlyDebt) || monthlyDebt < 0) {
    throw new Error("Invalid inputs for savings runway: savings and monthlyDebt must be >= 0.");
  }
  const safeExpenses = Number.isFinite(estimatedMonthlyExpenses) && estimatedMonthlyExpenses > 0
    ? estimatedMonthlyExpenses
    : 0;
  // Conservative baseline burn: debt obligations + living expenses (or minimum 1000 fallback if both 0)
  const monthlyBurnEstimate = monthlyDebt + safeExpenses > 0 ? monthlyDebt + safeExpenses : 1000;
  const runwayMonths = Number((savings / monthlyBurnEstimate).toFixed(1));

  let category: SavingsRunwayResult["category"] = "CRITICAL";
  if (runwayMonths >= 6) category = "STRONG";
  else if (runwayMonths >= 3) category = "ADEQUATE";
  else if (runwayMonths >= 1) category = "LIMITED";

  return {
    runwayMonths,
    monthlyBurnEstimate: Number(monthlyBurnEstimate.toFixed(2)),
    category
  };
}

export function calculateIndicativeLocalRiskTier(
  profile: LocalFinancialProfile
): LocalRiskTierResult {
  const dti = calculateDti(profile.monthlyDebt, profile.monthlyIncome);
  const defaultLivingExpense = profile.estimatedMonthlyExpenses ?? profile.monthlyIncome * 0.35;
  const runway = calculateSavingsRunway(
    profile.savings,
    profile.monthlyDebt,
    defaultLivingExpense
  );
  const annualIncome = profile.monthlyIncome * 12;
  const loanToAnnualIncomeRatio = Number(
    (profile.loanAmount / annualIncome).toFixed(3)
  );

  let points = 0;
  if (dti.dtiRatio < 0.2) points += 3;
  else if (dti.dtiRatio < 0.36) points += 2;
  else if (dti.dtiRatio < 0.5) points += 1;

  if (runway.runwayMonths >= 6) points += 3;
  else if (runway.runwayMonths >= 3) points += 2;
  else if (runway.runwayMonths >= 1) points += 1;

  if (loanToAnnualIncomeRatio <= 1.0) points += 2;
  else if (loanToAnnualIncomeRatio <= 2.5) points += 1;

  let tier: LocalRiskTierResult["tier"] = "HIGH_STRESS";
  if (points >= 7) tier = "STRONG";
  else if (points >= 5) tier = "MODERATE";
  else if (points >= 3) tier = "CAUTIOUS";

  return {
    tier,
    scoreFactors: {
      dtiRatio: dti.dtiRatio,
      savingsRunwayMonths: runway.runwayMonths,
      loanToAnnualIncomeRatio
    },
    explanation: `Local assessment (${tier}): DTI ${dti.dtiPercent}%, savings runway ${runway.runwayMonths} mo, loan-to-annual-income ${loanToAnnualIncomeRatio}x.`
  };
}

export function calculateExactEmi(
  principal: number,
  annualRatePercent: number,
  tenureMonths: number
): EmiResult {
  if (!Number.isFinite(principal) || principal <= 0) {
    throw new Error("Principal must be > 0.");
  }
  if (!Number.isFinite(annualRatePercent) || annualRatePercent < 0) {
    throw new Error("Annual interest rate must be >= 0.");
  }
  if (!Number.isFinite(tenureMonths) || tenureMonths <= 0 || !Number.isInteger(tenureMonths)) {
    throw new Error("Tenure months must be a positive integer.");
  }

  let monthlyEmi: number;
  if (annualRatePercent === 0) {
    monthlyEmi = principal / tenureMonths;
  } else {
    const monthlyRate = annualRatePercent / 12 / 100;
    const factor = Math.pow(1 + monthlyRate, tenureMonths);
    monthlyEmi = (principal * monthlyRate * factor) / (factor - 1);
  }

  const totalPayment = monthlyEmi * tenureMonths;
  const totalInterest = totalPayment - principal;

  return {
    principal: Number(principal.toFixed(2)),
    annualRatePercent: Number(annualRatePercent.toFixed(2)),
    tenureMonths,
    monthlyEmi: Number(monthlyEmi.toFixed(2)),
    totalPayment: Number(totalPayment.toFixed(2)),
    totalInterest: Number(totalInterest.toFixed(2))
  };
}

export function computeLocalLoanSummary(
  profile: LocalFinancialProfile,
  referenceAprPercent = 10.5
): LocalSummaryResult {
  const start = performance.now();
  const dti = calculateDti(profile.monthlyDebt, profile.monthlyIncome);
  const savingsRunway = calculateSavingsRunway(
    profile.savings,
    profile.monthlyDebt,
    profile.estimatedMonthlyExpenses ?? profile.monthlyIncome * 0.35
  );
  const riskTier = calculateIndicativeLocalRiskTier(profile);
  const baselineEmi = calculateExactEmi(
    profile.loanAmount,
    referenceAprPercent,
    profile.loanTenureMonths
  );
  const durationMs = Number((performance.now() - start).toFixed(2));

  return {
    dti,
    savingsRunway,
    riskTier,
    baselineEmi,
    computedAt: new Date().toISOString(),
    durationMs
  };
}

/**
 * Reconstructs exact lender offer suitability locally from minimized remote matches
 * and local profile values without sharing exact figures with the server.
 */
export function reconstructLoanOffers(
  profile: LocalFinancialProfile,
  rawRemoteResponse: unknown,
  audit?: AuditLogger
) {
  return reconstructWithLocalContext<
    LocalFinancialProfile,
    MatchResponse,
    ReconstructedMatchResult
  >({
    localContext: profile,
    rawRemoteResponse,
    responseSchema: MatchResponseSchema,
    ...(audit ? { audit } : {}),
    computationId: "emiCalc",
    reconstruct: (local, remote) => {
      const currentDti = calculateDti(local.monthlyDebt, local.monthlyIncome).dtiRatio;
      const offers: ReconstructedLenderOffer[] = remote.matches.map((match) => {
        const emi = calculateExactEmi(
          local.loanAmount,
          match.indicativeAprPercent,
          local.loanTenureMonths
        );
        const processingFeeAmount = Number(
          ((local.loanAmount * match.processingFeePercent) / 100).toFixed(2)
        );
        const postLoanDtiRatio = Number(
          ((local.monthlyDebt + emi.monthlyEmi) / local.monthlyIncome).toFixed(4)
        );

        const constraintReasons: string[] = [];
        if (local.loanAmount < match.minAmount) {
          constraintReasons.push(
            `Requested amount (${local.loanAmount}) is below lender minimum (${match.minAmount}).`
          );
        }
        if (local.loanAmount > match.maxAmount) {
          constraintReasons.push(
            `Requested amount (${local.loanAmount}) exceeds lender maximum (${match.maxAmount}).`
          );
        }
        if (local.loanTenureMonths < match.minTenureMonths) {
          constraintReasons.push(
            `Tenure (${local.loanTenureMonths} mo) is below minimum (${match.minTenureMonths} mo).`
          );
        }
        if (local.loanTenureMonths > match.maxTenureMonths) {
          constraintReasons.push(
            `Tenure (${local.loanTenureMonths} mo) exceeds maximum (${match.maxTenureMonths} mo).`
          );
        }
        if (currentDti > match.maxDtiRatio) {
          constraintReasons.push(
            `Current DTI (${(currentDti * 100).toFixed(1)}%) exceeds product cap (${(match.maxDtiRatio * 100).toFixed(1)}%).`
          );
        }

        return {
          lenderId: match.lenderId,
          lenderName: match.lenderName,
          productName: match.productName,
          indicativeAprPercent: match.indicativeAprPercent,
          indicativeTier: match.indicativeTier,
          emi,
          processingFeeAmount,
          postLoanDtiRatio,
          fitsLocalConstraints: constraintReasons.length === 0,
          constraintReasons,
          notes: match.notes
        };
      });

      return {
        requestId: remote.requestId,
        disclaimer: remote.disclaimer,
        indicativeOnly: true,
        offers
      };
    }
  });
}
