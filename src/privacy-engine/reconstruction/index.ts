import { AuditLogger } from "@/privacy-engine/audit";
import type { ZodTypeAny } from "zod";

export interface ReconstructionParams<TLocal, TRemote, TResult> {
  localContext: TLocal;
  rawRemoteResponse: unknown;
  responseSchema: ZodTypeAny;
  reconstruct: (localContext: TLocal, validatedRemote: TRemote) => TResult;
  audit?: AuditLogger;
  computationId?: string;
}

export type ReconstructionOutcome<TResult> =
  | { ok: true; data: TResult; indicativeOnly: true }
  | { ok: false; errorCode: string; reason: string };

/**
 * Validates the remote response against a strict schema and combines it locally
 * with in-browser values without mutating or merging arbitrary server fields into the profile.
 */
export function reconstructWithLocalContext<TLocal, TRemote, TResult>(
  params: ReconstructionParams<TLocal, TRemote, TResult>
): ReconstructionOutcome<TResult> {
  const parsed = params.responseSchema.safeParse(params.rawRemoteResponse);
  if (!parsed.success) {
    params.audit?.record({
      type: "REMOTE_ERROR",
      reasonCode: "RECONSTRUCTION_RESPONSE_INVALID",
      ...(params.computationId ? { computationId: params.computationId } : {})
    });
    return {
      ok: false,
      errorCode: "RECONSTRUCTION_RESPONSE_INVALID",
      reason: "Server response rejected during reconstruction schema check."
    };
  }

  const reconstructed = params.reconstruct(params.localContext, parsed.data as TRemote);
  params.audit?.record({
    type: "RECONSTRUCTION",
    reasonCode: "LOCAL_RECONSTRUCTION_COMPLETE",
    schemaVersion: "1",
    ...(params.computationId ? { computationId: params.computationId } : {})
  });

  return {
    ok: true,
    data: reconstructed,
    indicativeOnly: true
  };
}
