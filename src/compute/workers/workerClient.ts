import {
  computeLocalLoanSummary,
  type LocalFinancialProfile,
  type LocalSummaryResult
} from "@/compute/local/loanCalculations";
import type {
  WorkerComputeRequest,
  WorkerComputeResponse
} from "@/compute/workers/loanCompute.worker";

/**
 * Executes local financial computations in a Web Worker when available in the browser,
 * falling back cleanly to local in-process execution in non-worker environments.
 */
export async function runLocalComputeOffThread(
  profile: LocalFinancialProfile,
  referenceAprPercent?: number
): Promise<LocalSummaryResult> {
  if (typeof Worker === "undefined") {
    return computeLocalLoanSummary(profile, referenceAprPercent);
  }

  return new Promise<LocalSummaryResult>((resolve, reject) => {
    const worker = new Worker(
      new URL("./loanCompute.worker.ts", import.meta.url),
      { type: "module" }
    );
    const id = `wrk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const cleanup = () => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<WorkerComputeResponse>) => {
      if (event.data.id !== id) return;
      cleanup();
      if (event.data.ok) {
        resolve(event.data.result);
      } else {
        reject(new Error(event.data.error));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || "Web Worker execution failed."));
    };

    const request: WorkerComputeRequest = {
      id,
      profile,
      ...(referenceAprPercent !== undefined ? { referenceAprPercent } : {})
    };
    worker.postMessage(request);
  });
}
