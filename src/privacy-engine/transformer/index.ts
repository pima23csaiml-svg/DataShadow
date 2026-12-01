import type {
  BandDefinition,
  ClassificationResult,
  PrivacyAppConfig,
  PrivacyMode,
  TransformRecord,
  TransformResult
} from "@/privacy-engine/types";

function generateEphemeralRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `ds_${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `ds_${hex}`;
}

function mapValueToBand(value: number, bands: BandDefinition[]): string | null {
  if (!Number.isFinite(value)) return null;
  for (const band of bands) {
    const meetsMin = value >= band.minInclusive;
    const meetsMax = band.maxExclusive === null || value < band.maxExclusive;
    if (meetsMin && meetsMax) {
      return band.band;
    }
  }
  return null;
}

/**
 * Domain-agnostic data transformer driven solely by PrivacyAppConfig.remoteSchemas.
 * Produces only allow-listed minimized representations; never passes raw HIGHLY_SENSITIVE fields.
 */
export function transformForRemote(
  rawInputs: Record<string, unknown>,
  classifications: ClassificationResult[],
  config: PrivacyAppConfig,
  schemaId: string,
  privacyMode: PrivacyMode,
  options?: {
    experimentalNoise?: boolean;
    noiseRng?: () => number;
  }
): TransformResult {
  const schemaConfig = config.remoteSchemas[schemaId];
  if (!schemaConfig) {
    return {
      ok: false,
      schemaId,
      payload: null,
      appliedTransforms: [],
      droppedFields: Object.keys(rawInputs),
      errorCode: "UNKNOWN_REMOTE_SCHEMA",
      reason: `Remote schema '${schemaId}' is not registered.`
    };
  }

  if (!schemaConfig.allowedModes.includes(privacyMode)) {
    return {
      ok: false,
      schemaId,
      payload: null,
      appliedTransforms: [],
      droppedFields: Object.keys(rawInputs),
      errorCode: "MODE_DISALLOWED_FOR_SCHEMA",
      reason: `Privacy mode '${privacyMode}' does not permit schema '${schemaId}'.`
    };
  }

  const sensitivityByField = new Map<string, string>(
    classifications.map((c) => [c.field, c.label])
  );

  const output: Record<string, unknown> = {};
  const appliedTransforms: TransformRecord[] = [];
  const consumedSourceFields = new Set<string>();

  for (const rule of schemaConfig.transforms) {
    switch (rule.kind) {
      case "STATIC": {
        output[rule.targetField] = rule.value;
        break;
      }
      case "PSEUDONYMIZE": {
        const token = generateEphemeralRequestId();
        output[rule.targetField] = token;
        appliedTransforms.push({
          targetField: rule.targetField,
          sourceFields: [],
          operation: "PSEUDONYMIZE",
          outputPreview: `${token.slice(0, 8)}...`
        });
        break;
      }
      case "GENERALIZE": {
        // Ensure a HIGHLY_SENSITIVE field is never generalized into a remote payload if policy forbids it
        if (sensitivityByField.get(rule.sourceField) === "HIGHLY_SENSITIVE") {
          return {
            ok: false,
            schemaId,
            payload: null,
            appliedTransforms,
            droppedFields: Object.keys(rawInputs),
            errorCode: "HIGHLY_SENSITIVE_TRANSFORM_PROHIBITED",
            reason: `Field '${rule.sourceField}' is HIGHLY_SENSITIVE and cannot be generalized for remote transmission.`
          };
        }
        consumedSourceFields.add(rule.sourceField);
        const rawNum = Number(rawInputs[rule.sourceField]);
        let numericVal = rawNum;
        let op: "GENERALIZE" | "NOISE" = "GENERALIZE";
        if (
          options?.experimentalNoise &&
          typeof rule.noiseEpsilon === "number" &&
          rule.noiseEpsilon > 0 &&
          Number.isFinite(rawNum)
        ) {
          const rng = options.noiseRng ?? Math.random;
          const delta = (rng() * 2 - 1) * rule.noiseEpsilon * Math.max(1, Math.abs(rawNum));
          numericVal = Math.max(0, rawNum + delta);
          op = "NOISE";
        }
        const band = mapValueToBand(numericVal, rule.bands);
        if (!band) {
          return {
            ok: false,
            schemaId,
            payload: null,
            appliedTransforms,
            droppedFields: Object.keys(rawInputs),
            errorCode: "GENERALIZE_OUT_OF_RANGE",
            reason: `Could not generalize field '${rule.sourceField}' into configured bands.`
          };
        }
        output[rule.targetField] = band;
        appliedTransforms.push({
          targetField: rule.targetField,
          sourceFields: [rule.sourceField],
          operation: op,
          outputPreview: band
        });
        break;
      }
      case "DERIVE": {
        for (const sf of rule.sourceFields) {
          if (sensitivityByField.get(sf) === "HIGHLY_SENSITIVE") {
            return {
              ok: false,
              schemaId,
              payload: null,
              appliedTransforms,
              droppedFields: Object.keys(rawInputs),
              errorCode: "HIGHLY_SENSITIVE_DERIVE_PROHIBITED",
              reason: `Field '${sf}' is HIGHLY_SENSITIVE and cannot be used for remote derivation.`
            };
          }
          consumedSourceFields.add(sf);
        }
        const derived = rule.deriveNumeric(rawInputs);
        if (derived === null) {
          return {
            ok: false,
            schemaId,
            payload: null,
            appliedTransforms,
            droppedFields: Object.keys(rawInputs),
            errorCode: "DERIVE_FAILED",
            reason: `Derivation for '${rule.targetField}' returned null.`
          };
        }
        const band = mapValueToBand(derived, rule.bands);
        if (!band) {
          return {
            ok: false,
            schemaId,
            payload: null,
            appliedTransforms,
            droppedFields: Object.keys(rawInputs),
            errorCode: "DERIVE_OUT_OF_RANGE",
            reason: `Derived value for '${rule.targetField}' fell outside configured bands.`
          };
        }
        output[rule.targetField] = band;
        appliedTransforms.push({
          targetField: rule.targetField,
          sourceFields: [...rule.sourceFields],
          operation: "DERIVE",
          outputPreview: band
        });
        break;
      }
      case "CATEGORICAL": {
        consumedSourceFields.add(rule.sourceField);
        const rawVal = rawInputs[rule.sourceField];
        const mapped =
          typeof rawVal === "string" && rule.mapping[rawVal]
            ? rule.mapping[rawVal]
            : rule.defaultValue;
        output[rule.targetField] = mapped;
        appliedTransforms.push({
          targetField: rule.targetField,
          sourceFields: [rule.sourceField],
          operation: "GENERALIZE",
          outputPreview: mapped
        });
        break;
      }
    }
  }

  // Every raw input field is dropped (either omitted entirely or replaced by derived/generalized band)
  const droppedFields = Object.keys(rawInputs).filter((k) => !consumedSourceFields.has(k));
  for (const df of droppedFields) {
    appliedTransforms.push({
      targetField: df,
      sourceFields: [df],
      operation: "DROP"
    });
  }

  const parsed = schemaConfig.requestSchema.safeParse(output);
  if (!parsed.success) {
    return {
      ok: false,
      schemaId,
      payload: null,
      appliedTransforms,
      droppedFields,
      errorCode: "TRANSFORM_SCHEMA_MISMATCH",
      reason: "Transformed payload failed canonical schema validation."
    };
  }

  return {
    ok: true,
    schemaId,
    payload: parsed.data as Record<string, unknown>,
    appliedTransforms,
    droppedFields
  };
}
