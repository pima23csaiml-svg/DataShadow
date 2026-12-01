import type {
  HealthResponse,
  MatchResponse,
  RatesResponse
} from "@/api/schemas";
import { loanAppConfig } from "@/app/config/loanApp.config";
import {
  AuditLogger,
  classifyRecord,
  decideExecution,
  sendViaOutboundGateway,
  transformForRemote,
  type ClassificationResult,
  type DecisionResult,
  type GatewayResponse,
  type PrivacyAppConfig,
  type PrivacyMode,
  type TransformResult
} from "@/privacy-engine";

export interface ClientGatewayOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  audit?: AuditLogger;
  config?: PrivacyAppConfig;
  online?: boolean;
}

export interface MatchPipelineResult {
  classifications: ClassificationResult[];
  decision: DecisionResult;
  transform: TransformResult | null;
  gatewayResponse: GatewayResponse<MatchResponse> | null;
}

function buildGatewayOptionalParams(options: ClientGatewayOptions) {
  return {
    ...(options.baseUrl !== undefined ? { baseUrl: options.baseUrl } : {}),
    ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.audit !== undefined ? { audit: options.audit } : {})
  };
}

/**
 * High-level API client that routes every call through the Outbound Privacy Gateway.
 * Direct fetch() is prohibited here and enforced by ESLint.
 */
export async function executeMinimizedMatchPipeline(
  rawProfile: Record<string, unknown>,
  privacyMode: PrivacyMode,
  options: ClientGatewayOptions = {}
): Promise<MatchPipelineResult> {
  const config = options.config ?? loanAppConfig;
  const audit = options.audit;
  const classifications = classifyRecord(rawProfile, config);

  const fieldSensitivities = Object.fromEntries(
    classifications.map((c) => [c.field, c.label])
  );

  const matchSpec = config.computations.find((c) => c.remoteSchemaId === "match-v1");
  const transform = transformForRemote(
    rawProfile,
    classifications,
    config,
    "match-v1",
    privacyMode
  );

  if (audit) {
    audit.record({
      type: "TRANSFORM",
      reasonCode: transform.ok ? "TRANSFORM_OK" : (transform.errorCode ?? "TRANSFORM_FAILED"),
      transformNames: transform.appliedTransforms.map((t) => t.operation),
      schemaVersion: "1",
      ...(matchSpec ? { computationId: matchSpec.id } : {})
    });
  }

  const inputsPresent =
    matchSpec?.inputFields.every((f) => rawProfile[f] !== undefined && rawProfile[f] !== null) ??
    false;

  const decision = decideExecution(
    matchSpec,
    {
      privacyMode,
      inputsPresent,
      localAvailable: false,
      capabilities: new Set(["local-compute"]),
      online: options.online ?? true,
      safePayloadAvailable: transform.ok,
      preferLocal: false,
      fieldSensitivities
    },
    "lenderMatch"
  );

  audit?.record({
    type: "DECISION",
    computationId: decision.computationId,
    decision: decision.decision,
    reasonCode: decision.reasonCode
  });

  if (decision.decision !== "REMOTE" || !transform.ok || !transform.payload) {
    return {
      classifications,
      decision,
      transform,
      gatewayResponse: null
    };
  }

  const gatewayResponse = await sendViaOutboundGateway<MatchResponse>({
    config,
    schemaId: "match-v1",
    payload: transform.payload,
    computationId: decision.computationId,
    rawSensitiveValues: rawProfile,
    ...buildGatewayOptionalParams(options)
  });

  return {
    classifications,
    decision,
    transform,
    gatewayResponse
  };
}

export async function fetchPublicRates(
  options: ClientGatewayOptions = {}
): Promise<GatewayResponse<RatesResponse>> {
  const config = options.config ?? loanAppConfig;
  return sendViaOutboundGateway<RatesResponse>({
    config,
    schemaId: "rates-v1",
    computationId: "publicRateLookup",
    ...buildGatewayOptionalParams(options)
  });
}

export async function checkApiHealth(
  options: ClientGatewayOptions = {}
): Promise<GatewayResponse<HealthResponse>> {
  const config = options.config ?? loanAppConfig;
  return sendViaOutboundGateway<HealthResponse>({
    config,
    schemaId: "health-v1",
    ...buildGatewayOptionalParams(options)
  });
}
