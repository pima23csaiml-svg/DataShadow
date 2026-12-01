import type { LenderMatch, MatchRequest, MatchResponse } from "@server/schemas";

interface MockLenderCatalogEntry {
  lenderId: string;
  lenderName: string;
  productName: string;
  baseAprPercent: number;
  minAmount: number;
  maxAmount: number;
  minTenureMonths: number;
  maxTenureMonths: number;
  maxDtiRatio: number;
  processingFeePercent: number;
  minIncomeBandRank: number;
  notes: string;
}

const BAND_RANK: Record<string, number> = {
  BAND_1: 1,
  BAND_2: 2,
  BAND_3: 3,
  BAND_4: 4,
  BAND_5: 5
};

const CREDIT_ADJUSTMENT: Record<MatchRequest["creditHistoryBand"], number> = {
  EXCELLENT: -1.4,
  GOOD: -0.6,
  FAIR: 1.2,
  POOR: 3.5,
  NOT_PROVIDED: 0.4
};

const DTI_ADJUSTMENT: Record<MatchRequest["dtiBand"], number> = {
  BAND_1: -0.5,
  BAND_2: 0.0,
  BAND_3: 1.4,
  BAND_4: 3.2
};

const MOCK_LENDERS: MockLenderCatalogEntry[] = [
  {
    lenderId: "lender-alpha-prime",
    lenderName: "Apex Community Credit (Demo)",
    productName: "Prime Personal Flex",
    baseAprPercent: 9.2,
    minAmount: 5000,
    maxAmount: 100000,
    minTenureMonths: 12,
    maxTenureMonths: 72,
    maxDtiRatio: 0.4,
    processingFeePercent: 1.0,
    minIncomeBandRank: 2,
    notes: "Indicative match using banded profile only; local DTI check applies."
  },
  {
    lenderId: "lender-beta-steady",
    lenderName: "Harbor Mutual Bank (Demo)",
    productName: "Balanced Installment Loan",
    baseAprPercent: 10.8,
    minAmount: 2000,
    maxAmount: 60000,
    minTenureMonths: 6,
    maxTenureMonths: 60,
    maxDtiRatio: 0.48,
    processingFeePercent: 1.5,
    minIncomeBandRank: 1,
    notes: "Broad eligibility demo product; final EMI computed locally."
  },
  {
    lenderId: "lender-gamma-growth",
    lenderName: "Summit Digital Lending (Demo)",
    productName: "High-Limit Term Note",
    baseAprPercent: 8.6,
    minAmount: 25000,
    maxAmount: 250000,
    minTenureMonths: 24,
    maxTenureMonths: 96,
    maxDtiRatio: 0.36,
    processingFeePercent: 0.75,
    minIncomeBandRank: 3,
    notes: "Designed for mid-to-upper income bands and longer tenures."
  },
  {
    lenderId: "lender-delta-starter",
    lenderName: "Civic Micro-Credit Union (Demo)",
    productName: "Starter Micro-Loan",
    baseAprPercent: 12.4,
    minAmount: 1000,
    maxAmount: 20000,
    minTenureMonths: 6,
    maxTenureMonths: 36,
    maxDtiRatio: 0.55,
    processingFeePercent: 0.5,
    minIncomeBandRank: 1,
    notes: "Higher DTI tolerance for smaller loan amount bands."
  }
];

function approximateAmountForBand(band: MatchRequest["loanAmountBand"]): number {
  switch (band) {
    case "BAND_1":
      return 5000;
    case "BAND_2":
      return 17500;
    case "BAND_3":
      return 42500;
    case "BAND_4":
      return 100000;
    case "BAND_5":
      return 180000;
  }
}

function approximateTenureForBand(band: MatchRequest["tenureBand"]): number {
  switch (band) {
    case "BAND_1":
      return 12;
    case "BAND_2":
      return 36;
    case "BAND_3":
      return 60;
    case "BAND_4":
      return 96;
  }
}

/**
 * Computes deterministic mock lender matches using ONLY the canonical minimized bands.
 */
export function matchLendersFromBands(req: MatchRequest): MatchResponse {
  const incomeRank = BAND_RANK[req.incomeBand] ?? 1;
  const dtiAdj = DTI_ADJUSTMENT[req.dtiBand];
  const creditAdj = CREDIT_ADJUSTMENT[req.creditHistoryBand];
  const approxAmount = approximateAmountForBand(req.loanAmountBand);
  const approxTenure = approximateTenureForBand(req.tenureBand);

  const matches: LenderMatch[] = MOCK_LENDERS.map((lender) => {
    const apr = Number(
      Math.max(5.5, Math.min(28.0, lender.baseAprPercent + dtiAdj + creditAdj)).toFixed(2)
    );

    const incomeFits = incomeRank >= lender.minIncomeBandRank;
    const dtiLikelyOk =
      req.dtiBand === "BAND_1" ||
      req.dtiBand === "BAND_2" ||
      (req.dtiBand === "BAND_3" && lender.maxDtiRatio >= 0.45) ||
      (req.dtiBand === "BAND_4" && lender.maxDtiRatio >= 0.52);

    const amountBandInRange =
      approxAmount >= lender.minAmount && approxAmount <= lender.maxAmount;
    const tenureBandInRange =
      approxTenure >= lender.minTenureMonths && approxTenure <= lender.maxTenureMonths;

    let indicativeTier: LenderMatch["indicativeTier"] = "PRE_QUALIFIED_INDICATIVE";
    if (!amountBandInRange || !tenureBandInRange) {
      indicativeTier = "OUT_OF_BAND";
    } else if (!incomeFits || !dtiLikelyOk || req.creditHistoryBand === "POOR") {
      indicativeTier = "CONDITIONAL_INDICATIVE";
    }

    return {
      lenderId: lender.lenderId,
      lenderName: lender.lenderName,
      productName: lender.productName,
      indicativeAprPercent: apr,
      minAmount: lender.minAmount,
      maxAmount: lender.maxAmount,
      minTenureMonths: lender.minTenureMonths,
      maxTenureMonths: lender.maxTenureMonths,
      maxDtiRatio: lender.maxDtiRatio,
      processingFeePercent: lender.processingFeePercent,
      indicativeTier,
      notes: lender.notes
    };
  }).sort((a, b) => a.indicativeAprPercent - b.indicativeAprPercent);

  return {
    schemaVersion: "1",
    requestId: req.requestId,
    generatedAt: new Date().toISOString(),
    disclaimer:
      "Indicative mock lender matches generated strictly from coarse bands. Verify exact constraints and EMI locally in your browser.",
    matches
  };
}
