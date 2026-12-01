import type {
  AuditEvent,
  AuditEventType,
  Decision,
  TransformOp
} from "@/privacy-engine/types";

export interface PrivacyMetricsSummary {
  sensitiveFieldsWithheld: number;
  sensitiveFieldsTransformed: number;
  rawSensitiveFieldsSent: number;
  rawHighlySensitiveFieldsSent: number;
  baselineProfileBytes: number;
  actualRequestBytes: number;
  /** Byte-size metric only; NOT a privacy or information-leakage guarantee. */
  payloadSizeReductionPercent: number | null;
  /** Field-count metric only; NOT an information-theoretic leakage metric. */
  sensitiveFieldReductionPercent: number | null;
  localCompletedComputations: number;
  totalCompletedComputations: number;
  localComputationRatioPercent: number | null;
}

const ALLOWED_AUDIT_KEYS = new Set<keyof AuditEvent>([
  "id",
  "timestamp",
  "type",
  "computationId",
  "decision",
  "reasonCode",
  "transformNames",
  "schemaVersion",
  "payloadBytes",
  "httpStatus",
  "retryOutcome"
]);

function nextAuditId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `aud_${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  return `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Application-level local event history (metadata only).
 * Never stores raw user values, raw payloads, or rejected bodies.
 */
export class AuditLogger {
  private events: AuditEvent[] = [];
  private readonly maxEvents: number;

  constructor(maxEvents = 500) {
    this.maxEvents = maxEvents;
  }

  record(input: {
    type: AuditEventType;
    reasonCode: string;
    computationId?: string;
    decision?: Decision;
    transformNames?: TransformOp[];
    schemaVersion?: string;
    payloadBytes?: number;
    httpStatus?: number;
    retryOutcome?: AuditEvent["retryOutcome"];
  }): AuditEvent {
    const sanitized: AuditEvent = {
      id: nextAuditId(),
      timestamp: new Date().toISOString(),
      type: input.type,
      reasonCode: input.reasonCode
    };
    if (input.computationId !== undefined) sanitized.computationId = input.computationId;
    if (input.decision !== undefined) sanitized.decision = input.decision;
    if (input.transformNames !== undefined) sanitized.transformNames = [...input.transformNames];
    if (input.schemaVersion !== undefined) sanitized.schemaVersion = input.schemaVersion;
    if (input.payloadBytes !== undefined) sanitized.payloadBytes = input.payloadBytes;
    if (input.httpStatus !== undefined) sanitized.httpStatus = input.httpStatus;
    if (input.retryOutcome !== undefined) sanitized.retryOutcome = input.retryOutcome;

    // Defense-in-depth: strip any unexpected properties before storing
    for (const key of Object.keys(sanitized)) {
      if (!ALLOWED_AUDIT_KEYS.has(key as keyof AuditEvent)) {
        delete (sanitized as unknown as Record<string, unknown>)[key];
      }
    }

    this.events.push(sanitized);
    if (this.events.length > this.maxEvents) {
      this.events = this.events.slice(-this.maxEvents);
    }
    return sanitized;
  }

  list(): AuditEvent[] {
    return [...this.events];
  }

  clear(): void {
    this.events = [];
  }
}

export function computePrivacyMetrics(params: {
  sensitiveFieldsWithheld: number;
  sensitiveFieldsTransformed: number;
  rawSensitiveFieldsSent: number;
  rawHighlySensitiveFieldsSent: number;
  baselineSensitiveFields: number;
  baselineProfileBytes: number;
  actualRequestBytes: number;
  localCompletedComputations: number;
  totalCompletedComputations: number;
}): PrivacyMetricsSummary {
  const payloadSizeReductionPercent =
    params.baselineProfileBytes > 0
      ? Number(
          (
            ((params.baselineProfileBytes - params.actualRequestBytes) /
              params.baselineProfileBytes) *
            100
          ).toFixed(1)
        )
      : null;

  const sensitiveFieldReductionPercent =
    params.baselineSensitiveFields > 0
      ? Number(
          (
            ((params.baselineSensitiveFields - params.rawSensitiveFieldsSent) /
              params.baselineSensitiveFields) *
            100
          ).toFixed(1)
        )
      : null;

  const localComputationRatioPercent =
    params.totalCompletedComputations > 0
      ? Number(
          (
            (params.localCompletedComputations / params.totalCompletedComputations) *
            100
          ).toFixed(1)
        )
      : null;

  return {
    sensitiveFieldsWithheld: params.sensitiveFieldsWithheld,
    sensitiveFieldsTransformed: params.sensitiveFieldsTransformed,
    rawSensitiveFieldsSent: params.rawSensitiveFieldsSent,
    rawHighlySensitiveFieldsSent: params.rawHighlySensitiveFieldsSent,
    baselineProfileBytes: params.baselineProfileBytes,
    actualRequestBytes: params.actualRequestBytes,
    payloadSizeReductionPercent,
    sensitiveFieldReductionPercent,
    localCompletedComputations: params.localCompletedComputations,
    totalCompletedComputations: params.totalCompletedComputations,
    localComputationRatioPercent
  };
}
