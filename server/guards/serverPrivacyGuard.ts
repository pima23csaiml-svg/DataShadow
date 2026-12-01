import { MatchRequestSchema, type MatchRequest } from "@server/schemas";

export interface ServerGuardSuccess {
  ok: true;
  data: MatchRequest;
  metadata: {
    schemaVersion: "1";
    requestId: string;
  };
}

export interface ServerGuardFailure {
  ok: false;
  statusCode: 422;
  errorCode: string;
  rejectedFieldNames: string[];
  message: string;
}

export type ServerGuardResult = ServerGuardSuccess | ServerGuardFailure;

const PROHIBITED_VALUE_PATTERNS = [
  /[^\s@]+@[^\s@]+\.[^\s@]{2,}/,
  /\b\d{3}-\d{2}-\d{4}\b/,
  /\b(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/
];

/**
 * Independent server-side guard for POST /api/match and POST /api/guard/test.
 * Rejects unknown or prohibited fields with HTTP 422 and metadata-only diagnostics.
 * Never persists or echoes raw request bodies.
 */
export function validateMatchRequestServer(body: unknown): ServerGuardResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      ok: false,
      statusCode: 422,
      errorCode: "INVALID_BODY_SHAPE",
      rejectedFieldNames: [],
      message: "Request body must be a flat JSON object matching canonical v1 schema."
    };
  }

  const parsed = MatchRequestSchema.safeParse(body);
  if (!parsed.success) {
    const rejectedFieldNames: string[] = [];
    let hasUnknown = false;

    for (const issue of parsed.error.issues) {
      if (issue.code === "unrecognized_keys") {
        hasUnknown = true;
        rejectedFieldNames.push(...issue.keys);
      } else if (issue.path.length > 0) {
        rejectedFieldNames.push(String(issue.path[0]));
      }
    }

    return {
      ok: false,
      statusCode: 422,
      errorCode: hasUnknown ? "PROHIBITED_OR_UNKNOWN_FIELDS" : "CANONICAL_SCHEMA_VIOLATION",
      rejectedFieldNames: Array.from(new Set(rejectedFieldNames)),
      message: hasUnknown
        ? "Request rejected: unknown or prohibited fields are not permitted."
        : "Request rejected: payload failed canonical v1 schema validation."
    };
  }

  // Secondary check: ensure no field value carries PII-like strings
  for (const [key, value] of Object.entries(parsed.data)) {
    if (typeof value === "string") {
      for (const pattern of PROHIBITED_VALUE_PATTERNS) {
        if (pattern.test(value)) {
          return {
            ok: false,
            statusCode: 422,
            errorCode: "PROHIBITED_PATTERN_IN_FIELD",
            rejectedFieldNames: [key],
            message: "Request rejected: prohibited content pattern detected."
          };
        }
      }
    }
  }

  return {
    ok: true,
    data: parsed.data,
    metadata: {
      schemaVersion: parsed.data.schemaVersion,
      requestId: parsed.data.requestId
    }
  };
}
