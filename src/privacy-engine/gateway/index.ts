import { AuditLogger } from "@/privacy-engine/audit";
import type {
  OutboundGuardResult,
  PrivacyAppConfig,
  RemoteSchemaConfig
} from "@/privacy-engine/types";

/**
 * Secondary defense-in-depth patterns to detect prohibited PII/raw content inside outbound values.
 * Note: Regex scanning alone is not a guarantee; primary enforcement is strict Zod allowlisting.
 */
const PROHIBITED_VALUE_PATTERNS: Array<{ code: string; regex: RegExp }> = [
  { code: "EMAIL_PATTERN", regex: /[^\s@]+@[^\s@]+\.[^\s@]{2,}/ },
  { code: "SSN_PATTERN", regex: /\b\d{3}-\d{2}-\d{4}\b/ },
  { code: "PHONE_PATTERN", regex: /\b(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/ },
  { code: "CARD_PATTERN", regex: /\b(?:\d[ -]*?){13,19}\b/ }
];

const PROHIBITED_KEY_PATTERN =
  /(income|debt|savings|amount|tenure|name|email|phone|ssn|national|dob|birth|address|employer|health|password|token|secret|region|riskTier)/i;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function measureJsonBytes(value: unknown): number {
  if (value === undefined) return 0;
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/**
 * Validates an outbound payload strictly before any network call.
 * Blocks unknown keys, nested objects, raw numbers, invalid enums, and PII patterns.
 */
export function validateOutboundPayload(
  payload: unknown,
  schemaConfig: RemoteSchemaConfig,
  rawSensitiveValues?: Record<string, unknown>
): OutboundGuardResult {
  if (schemaConfig.method === "GET") {
    if (payload !== undefined && payload !== null) {
      return {
        allowed: false,
        reasonCode: "GET_BODY_PROHIBITED",
        reason: "GET requests cannot carry an outbound payload.",
        payloadBytes: measureJsonBytes(payload)
      };
    }
    return {
      allowed: true,
      reasonCode: "GUARD_ALLOW_GET",
      reason: "GET request has no payload and matches allow-listed endpoint.",
      validatedPayload: undefined,
      payloadBytes: 0
    };
  }

  if (!isPlainObject(payload)) {
    return {
      allowed: false,
      reasonCode: "INVALID_PAYLOAD_TYPE",
      reason: "Outbound payload must be a plain JSON object.",
      payloadBytes: measureJsonBytes(payload)
    };
  }

  const payloadBytes = measureJsonBytes(payload);
  const blockedFieldNames: string[] = [];

  // Pre-scan for nested objects/arrays or blatantly prohibited key names (metadata only)
  for (const [key, val] of Object.entries(payload)) {
    if (typeof val === "object" && val !== null) {
      blockedFieldNames.push(key);
    }
    if (
      PROHIBITED_KEY_PATTERN.test(key) &&
      !key.endsWith("Band")
    ) {
      blockedFieldNames.push(key);
    }
  }

  // Strict Zod allowlist validation
  const parsed = schemaConfig.requestSchema.safeParse(payload);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.code === "unrecognized_keys") {
        blockedFieldNames.push(...issue.keys);
      } else if (issue.path.length > 0) {
        blockedFieldNames.push(String(issue.path[0]));
      }
    }
    return {
      allowed: false,
      reasonCode: "OUTBOUND_SCHEMA_VIOLATION",
      reason: "Payload rejected by strict outbound allowlist schema.",
      payloadBytes,
      blockedFieldNames: Array.from(new Set(blockedFieldNames))
    };
  }

  const validatedObj = parsed.data as Record<string, unknown>;
  const categoricalTargetFields = new Set(
    schemaConfig.transforms
      .filter((t) => t.kind === "CATEGORICAL")
      .map((t) => t.targetField)
  );

  // Secondary defense-in-depth scan on serialized string fields
  for (const [key, val] of Object.entries(validatedObj)) {
    if (typeof val === "number") {
      return {
        allowed: false,
        reasonCode: "EXACT_NUMERIC_PROHIBITED",
        reason: `Exact numeric field '${key}' is prohibited in outbound payload.`,
        payloadBytes,
        blockedFieldNames: [key]
      };
    }
    if (typeof val === "string") {
      for (const pattern of PROHIBITED_VALUE_PATTERNS) {
        if (pattern.regex.test(val)) {
          return {
            allowed: false,
            reasonCode: `PATTERN_BLOCKED_${pattern.code}`,
            reason: `Outbound field '${key}' matched a prohibited sensitive pattern.`,
            payloadBytes,
            blockedFieldNames: [key]
          };
        }
      }

      // Check against any caller-provided raw sensitive values (exact leak check).
      // Skip strictly allow-listed CATEGORICAL transform targets whose enum token is already validated.
      if (rawSensitiveValues && !categoricalTargetFields.has(key) && key !== "schemaVersion") {
        for (const [rawKey, rawVal] of Object.entries(rawSensitiveValues)) {
          if (rawVal === undefined || rawVal === null) continue;
          const rawStr = String(rawVal).trim();
          if (rawStr.length < 2) continue;
          const isGeneratedHexUuid = /^ds_[0-9a-f]{32}$/i.test(val);
          const exactLeak = val === rawStr;
          const substringLeak =
            rawStr.length >= 6 &&
            !(typeof rawVal === "number" && isGeneratedHexUuid) &&
            val.includes(rawStr);
          if (exactLeak || substringLeak) {
            return {
              allowed: false,
              reasonCode: "RAW_SENSITIVE_VALUE_DETECTED",
              reason: `Outbound field '${key}' contains raw value from sensitive field '${rawKey}'.`,
              payloadBytes,
              blockedFieldNames: [key]
            };
          }
        }
      }
    }
  }

  return {
    allowed: true,
    reasonCode: "OUTBOUND_GUARD_ALLOWED",
    reason: "Outbound payload passed strict allowlist and pattern checks.",
    validatedPayload: validatedObj,
    payloadBytes
  };
}

export interface GatewayRequestOptions {
  config: PrivacyAppConfig;
  schemaId: string;
  payload?: unknown;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  audit?: AuditLogger;
  computationId?: string;
  rawSensitiveValues?: Record<string, unknown>;
}

export type GatewayResponse<T = unknown> =
  | {
      ok: true;
      blocked: false;
      status: number;
      data: T;
      guardResult: OutboundGuardResult;
    }
  | {
      ok: false;
      blocked: boolean;
      status?: number;
      errorCode: string;
      reason: string;
      guardResult?: OutboundGuardResult;
    };

/**
 * Single non-bypassable Outbound Privacy Gateway.
 * All application-data network requests MUST pass through this function.
 */
export async function sendViaOutboundGateway<T = unknown>(
  options: GatewayRequestOptions
): Promise<GatewayResponse<T>> {
  const schemaConfig = options.config.remoteSchemas[options.schemaId];
  if (!schemaConfig) {
    options.audit?.record({
      type: "GATEWAY_BLOCK",
      reasonCode: "UNKNOWN_SCHEMA_ID",
      ...(options.computationId ? { computationId: options.computationId } : {})
    });
    return {
      ok: false,
      blocked: true,
      errorCode: "UNKNOWN_SCHEMA_ID",
      reason: `Schema '${options.schemaId}' is not registered in app config.`
    };
  }

  const guardResult = validateOutboundPayload(
    options.payload,
    schemaConfig,
    options.rawSensitiveValues
  );

  if (!guardResult.allowed) {
    options.audit?.record({
      type: "GATEWAY_BLOCK",
      reasonCode: guardResult.reasonCode,
      schemaVersion: "1",
      payloadBytes: guardResult.payloadBytes,
      ...(options.computationId ? { computationId: options.computationId } : {})
    });
    return {
      ok: false,
      blocked: true,
      errorCode: guardResult.reasonCode,
      reason: guardResult.reason,
      guardResult
    };
  }

  options.audit?.record({
    type: "GATEWAY_ALLOW",
    reasonCode: guardResult.reasonCode,
    schemaVersion: "1",
    payloadBytes: guardResult.payloadBytes,
    ...(options.computationId ? { computationId: options.computationId } : {})
  });

  const doFetch = options.fetchImpl ?? globalThis.fetch;
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
  const url = `${baseUrl}${schemaConfig.endpoint}`;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 5000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fetchInit: RequestInit = {
      method: schemaConfig.method,
      signal: controller.signal
    };
    if (schemaConfig.method === "POST") {
      fetchInit.headers = { "Content-Type": "application/json" };
      fetchInit.body = JSON.stringify(guardResult.validatedPayload);
    }

    const response = await doFetch(url, fetchInit);

    if (!response.ok) {
      options.audit?.record({
        type: "REMOTE_ERROR",
        reasonCode: `HTTP_${response.status}`,
        httpStatus: response.status,
        schemaVersion: "1",
        ...(options.computationId ? { computationId: options.computationId } : {})
      });
      return {
        ok: false,
        blocked: false,
        status: response.status,
        errorCode: `HTTP_${response.status}`,
        reason: `Remote service returned HTTP ${response.status}.`,
        guardResult
      };
    }

    const rawJson: unknown = await response.json();
    const parsedResponse = schemaConfig.responseSchema.safeParse(rawJson);
    if (!parsedResponse.success) {
      options.audit?.record({
        type: "REMOTE_ERROR",
        reasonCode: "RESPONSE_SCHEMA_INVALID",
        httpStatus: response.status,
        schemaVersion: "1",
        ...(options.computationId ? { computationId: options.computationId } : {})
      });
      return {
        ok: false,
        blocked: false,
        status: response.status,
        errorCode: "RESPONSE_SCHEMA_INVALID",
        reason: "Remote response failed strict response schema validation.",
        guardResult
      };
    }

    options.audit?.record({
      type: "REMOTE_RESPONSE",
      reasonCode: "RESPONSE_VALIDATED",
      httpStatus: response.status,
      schemaVersion: "1",
      ...(options.computationId ? { computationId: options.computationId } : {})
    });

    return {
      ok: true,
      blocked: false,
      status: response.status,
      data: parsedResponse.data as T,
      guardResult
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    const errorCode = isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR";
    options.audit?.record({
      type: "REMOTE_ERROR",
      reasonCode: errorCode,
      schemaVersion: "1",
      ...(options.computationId ? { computationId: options.computationId } : {})
    });
    return {
      ok: false,
      blocked: false,
      errorCode,
      reason: isAbort ? "Remote request timed out." : "Network request failed.",
      guardResult
    };
  } finally {
    clearTimeout(timer);
  }
}
