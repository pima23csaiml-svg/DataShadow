import {
  computeLocalLoanSummary,
  type LocalFinancialProfile,
  type LocalSummaryResult
} from "@/compute/local/loanCalculations";

export interface WorkerComputeRequest {
  id: string;
  profile: LocalFinancialProfile;
  referenceAprPercent?: number;
}

export type WorkerComputeResponse =
  | { id: string; ok: true; result: LocalSummaryResult }
  | { id: string; ok: false; error: string };

self.onmessage = (event: MessageEvent<WorkerComputeRequest>) => {
  const { id, profile, referenceAprPercent } = event.data;
  try {
    const result = computeLocalLoanSummary(profile, referenceAprPercent);
    const response: WorkerComputeResponse = { id, ok: true, result };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerComputeResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : "Worker calculation error"
    };
    self.postMessage(response);
  }
};
