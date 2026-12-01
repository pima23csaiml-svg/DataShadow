import type { ZodTypeAny } from "zod";

export type Sensitivity = "PUBLIC" | "LOW" | "SENSITIVE" | "HIGHLY_SENSITIVE";
export type PrivacyMode = "STRICT" | "BALANCED" | "PERFORMANCE";
export type ExecutionMode = "LOCAL" | "REMOTE";
export type Decision = "LOCAL" | "REMOTE" | "QUEUED" | "BLOCKED";
export type TransformOp = "DROP" | "GENERALIZE" | "DERIVE" | "PSEUDONYMIZE" | "NOISE";

export const SENSITIVITY_RANK: Record<Sensitivity, number> = {
  PUBLIC: 0,
  LOW: 1,
  SENSITIVE: 2,
  HIGHLY_SENSITIVE: 3
};

export interface FieldPolicy {
  key: string;
  label?: string;
  sensitivity: Sensitivity;
  defaultTransform: TransformOp;
  allowedRemoteRepresentations: string[];
  /** Explicit config flag allowing demo override; HIGHLY_SENSITIVE raw still cannot leave. */
  allowPolicyOverride?: boolean;
  /** Whether field is required by the active minimal application workflow. */
  requiredForCoreWorkflow?: boolean;
}

export interface ClassificationPatternRule {
  id: string;
  description: string;
  sensitivity: Sensitivity;
  confidence: number;
  keyRegex?: RegExp;
  valueRegex?: RegExp;
}

export interface ClassificationResult {
  field: string;
  label: Sensitivity;
  confidence: number;
  matchedRules: string[];
  overridden?: boolean;
}

export interface BandDefinition {
  band: string;
  minInclusive: number;
  maxExclusive: number | null;
  label: string;
}

export interface ComputationSpec {
  id: string;
  name: string;
  description: string;
  inputFields: string[];
  allowedModes: ExecutionMode[];
  estimatedCostMs: number;
  needsPersonalData: boolean;
  localOnly?: boolean;
  preferLocal?: boolean;
  requiresLocalCapability?: string;
  remoteEndpoint?: string;
  remoteSchemaId?: string;
}

export interface DecisionContext {
  privacyMode: PrivacyMode;
  inputsPresent: boolean;
  localAvailable: boolean;
  capabilities: ReadonlySet<string>;
  online: boolean;
  remoteAvailable?: boolean;
  safePayloadAvailable: boolean;
  preferLocal?: boolean;
  fieldSensitivities: Record<string, Sensitivity>;
}

export interface DecisionResult {
  computationId: string;
  decision: Decision;
  reason: string;
  reasonCode: string;
  requiresLocalByPolicy: boolean;
}

export interface GeneralizeTransformRule {
  kind: "GENERALIZE";
  sourceField: string;
  targetField: string;
  bands: BandDefinition[];
  /** Optional bounded perturbation config for experimental NOISE transform only. */
  noiseEpsilon?: number;
}

export interface DeriveTransformRule {
  kind: "DERIVE";
  sourceFields: string[];
  targetField: string;
  deriveNumeric: (inputs: Record<string, unknown>) => number | null;
  bands: BandDefinition[];
}

export interface CategoricalTransformRule {
  kind: "CATEGORICAL";
  sourceField: string;
  targetField: string;
  defaultValue: string;
  mapping: Record<string, string>;
}

export interface PseudonymizeTransformRule {
  kind: "PSEUDONYMIZE";
  targetField: string;
}

export interface StaticTransformRule {
  kind: "STATIC";
  targetField: string;
  value: string;
}

export type FieldTransformRule =
  | GeneralizeTransformRule
  | DeriveTransformRule
  | CategoricalTransformRule
  | PseudonymizeTransformRule
  | StaticTransformRule;

export interface RemoteSchemaConfig {
  schemaId: string;
  endpoint: string;
  method: "GET" | "POST";
  requestSchema: ZodTypeAny;
  responseSchema: ZodTypeAny;
  /** Modes under which this remote transform is permitted to produce a payload. */
  allowedModes: PrivacyMode[];
  /** Transform pipeline used to construct the minimized outbound payload. */
  transforms: FieldTransformRule[];
}

export interface PrivacyAppConfig {
  appId: string;
  appName: string;
  fields: FieldPolicy[];
  /** Optional domain-specific field aliases mapped to canonical policy keys. */
  fieldAliases?: Record<string, string>;
  /** Optional domain-specific pattern rules for classifier. */
  patternRules?: ClassificationPatternRule[];
  computations: ComputationSpec[];
  remoteSchemas: Record<string, RemoteSchemaConfig>;
}

export interface TransformRecord {
  targetField: string;
  sourceFields: string[];
  operation: TransformOp;
  outputPreview?: string;
}

export interface TransformResult {
  ok: boolean;
  schemaId: string;
  payload: Record<string, unknown> | null;
  appliedTransforms: TransformRecord[];
  droppedFields: string[];
  errorCode?: string;
  reason?: string;
}

export interface OutboundGuardResult {
  allowed: boolean;
  reasonCode: string;
  reason: string;
  validatedPayload?: unknown;
  payloadBytes: number;
  blockedFieldNames?: string[];
}

export type AuditEventType =
  | "CLASSIFICATION"
  | "POLICY_OVERRIDE"
  | "DECISION"
  | "TRANSFORM"
  | "GATEWAY_ALLOW"
  | "GATEWAY_BLOCK"
  | "REMOTE_RESPONSE"
  | "REMOTE_ERROR"
  | "LOCAL_COMPUTE"
  | "RECONSTRUCTION"
  | "QUEUE_ENQUEUE"
  | "QUEUE_RETRY"
  | "QUEUE_CANCEL"
  | "DATA_CLEAR";

export interface AuditEvent {
  id: string;
  timestamp: string;
  type: AuditEventType;
  computationId?: string;
  decision?: Decision;
  reasonCode: string;
  transformNames?: TransformOp[];
  schemaVersion?: string;
  payloadBytes?: number;
  httpStatus?: number;
  retryOutcome?: "SUCCESS" | "RETRY_SCHEDULED" | "EXPIRED" | "CANCELLED" | "FAILED";
}
