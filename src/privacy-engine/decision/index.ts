import type {
  ComputationSpec,
  DecisionContext,
  DecisionResult,
  PrivacyMode,
  Sensitivity
} from "@/privacy-engine/types";

/**
 * Derives whether policy requires local execution for the given computation.
 * Always true when a computation would otherwise require transmitting raw
 * HIGHLY_SENSITIVE data, or when sensitive personal inputs lack an approved safe payload.
 */
export function computeRequiresLocalByPolicy(
  spec: ComputationSpec,
  fieldSensitivities: Record<string, Sensitivity>,
  privacyMode: PrivacyMode,
  safePayloadAvailable: boolean
): boolean {
  const inputSensitivities = spec.inputFields.map(
    (f) => fieldSensitivities[f] ?? "SENSITIVE"
  );

  const hasHighlySensitive = inputSensitivities.some((s) => s === "HIGHLY_SENSITIVE");
  const hasSensitive = inputSensitivities.some((s) => s === "SENSITIVE");

  // Highly Sensitive raw data may NEVER leave the browser in Strict, Balanced, or Performance mode.
  if (hasHighlySensitive && !safePayloadAvailable) {
    return true;
  }

  // If computation has no safe minimized payload and requires sensitive data, keep local.
  if (spec.needsPersonalData && hasSensitive && !safePayloadAvailable) {
    return true;
  }

  // In STRICT mode, require local execution whenever LOCAL mode is permitted for personal inputs.
  if (
    privacyMode === "STRICT" &&
    spec.needsPersonalData &&
    spec.allowedModes.includes("LOCAL") &&
    (hasSensitive || hasHighlySensitive)
  ) {
    return true;
  }

  return false;
}

/**
 * Pure decision function aligned with TRD Section 6.2 & 6.3.
 * Note: The decision engine is NOT the final security boundary; the Outbound Gateway
 * independently enforces the canonical schema and blocks prohibited payloads.
 */
export function decide(
  spec: ComputationSpec | undefined,
  ctx: DecisionContext,
  computationIdFallback = "unknown"
): DecisionResult {
  if (!spec) {
    return {
      computationId: computationIdFallback,
      decision: "BLOCKED",
      reasonCode: "UNKNOWN_COMPUTATION",
      reason: "Unknown computation ID rejected by registry.",
      requiresLocalByPolicy: true
    };
  }

  const localAllowed = spec.allowedModes.includes("LOCAL");
  const remoteAllowed = spec.allowedModes.includes("REMOTE");
  const remoteAvailable = ctx.remoteAvailable ?? true;
  const localReady =
    localAllowed &&
    ctx.localAvailable &&
    (!spec.requiresLocalCapability || ctx.capabilities.has(spec.requiresLocalCapability));

  const requiresLocalByPolicy = computeRequiresLocalByPolicy(
    spec,
    ctx.fieldSensitivities,
    ctx.privacyMode,
    ctx.safePayloadAvailable
  );

  if (!ctx.inputsPresent) {
    return {
      computationId: spec.id,
      decision: "BLOCKED",
      reasonCode: "MISSING_INPUTS",
      reason: "Required inputs are missing.",
      requiresLocalByPolicy
    };
  }

  if (spec.localOnly) {
    return localReady
      ? {
          computationId: spec.id,
          decision: "LOCAL",
          reasonCode: "LOCAL_ONLY_READY",
          reason: "This computation is local-only.",
          requiresLocalByPolicy: true
        }
      : {
          computationId: spec.id,
          decision: "BLOCKED",
          reasonCode: "LOCAL_ONLY_UNAVAILABLE",
          reason: "Local execution is required but unavailable.",
          requiresLocalByPolicy: true
        };
  }

  if (requiresLocalByPolicy) {
    return localReady
      ? {
          computationId: spec.id,
          decision: "LOCAL",
          reasonCode: "POLICY_REQUIRES_LOCAL",
          reason: "Privacy policy requires local execution.",
          requiresLocalByPolicy: true
        }
      : {
          computationId: spec.id,
          decision: "BLOCKED",
          reasonCode: "POLICY_BLOCKED_NO_FALLBACK",
          reason: "Policy requires local execution; no safe fallback exists.",
          requiresLocalByPolicy: true
        };
  }

  if (!ctx.online) {
    if (localReady) {
      return {
        computationId: spec.id,
        decision: "LOCAL",
        reasonCode: "OFFLINE_LOCAL_EXECUTION",
        reason: "Offline: computation can run locally.",
        requiresLocalByPolicy
      };
    }
    if (remoteAllowed && ctx.safePayloadAvailable && spec.remoteEndpoint) {
      return {
        computationId: spec.id,
        decision: "QUEUED",
        reasonCode: "OFFLINE_QUEUED_MINIMIZED",
        reason: "Offline: only the minimized payload may be queued.",
        requiresLocalByPolicy
      };
    }
    return {
      computationId: spec.id,
      decision: "BLOCKED",
      reasonCode: "OFFLINE_NO_PERMITTED_PATH",
      reason: "Offline and no permitted execution path is available.",
      requiresLocalByPolicy
    };
  }

  const preferLocal =
    ctx.preferLocal ?? spec.preferLocal ?? ctx.privacyMode === "STRICT";

  if (preferLocal && localReady) {
    return {
      computationId: spec.id,
      decision: "LOCAL",
      reasonCode: "LOCAL_FIRST_SELECTED",
      reason: "Local-first policy selected browser execution.",
      requiresLocalByPolicy
    };
  }

  if (remoteAllowed && remoteAvailable && ctx.safePayloadAvailable && spec.remoteEndpoint) {
    return {
      computationId: spec.id,
      decision: "REMOTE",
      reasonCode: "REMOTE_MINIMIZED_ALLOWED",
      reason: "Remote execution is allowed with a validated minimized payload.",
      requiresLocalByPolicy
    };
  }

  if (localReady) {
    return {
      computationId: spec.id,
      decision: "LOCAL",
      reasonCode: "REMOTE_UNAVAILABLE_LOCAL_FALLBACK",
      reason: "Remote path is unavailable; local execution is permitted.",
      requiresLocalByPolicy
    };
  }

  return {
    computationId: spec.id,
    decision: "BLOCKED",
    reasonCode: "NO_PERMITTED_PATH",
    reason: "No permitted and available execution path exists.",
    requiresLocalByPolicy
  };
}

export const decideExecution = decide;
