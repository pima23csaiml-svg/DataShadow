import type { ComputationSpec, PrivacyAppConfig } from "@/privacy-engine/types";

export class RegistryValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistryValidationError";
  }
}

export class ComputationRegistry {
  private readonly specs: Map<string, ComputationSpec>;

  constructor(config: PrivacyAppConfig) {
    if (!config.appId || config.appId.trim() === "") {
      throw new RegistryValidationError("PrivacyAppConfig.appId must be a non-empty string.");
    }

    const fieldKeys = new Set<string>();
    for (const field of config.fields) {
      if (!field.key || field.key.trim() === "") {
        throw new RegistryValidationError("FieldPolicy.key must be non-empty.");
      }
      if (fieldKeys.has(field.key)) {
        throw new RegistryValidationError(`Duplicate FieldPolicy key '${field.key}'.`);
      }
      fieldKeys.add(field.key);
    }

    const seenComputationIds = new Set<string>();
    for (const spec of config.computations) {
      if (!spec.id || spec.id.trim() === "") {
        throw new RegistryValidationError("ComputationSpec.id must be non-empty.");
      }
      if (seenComputationIds.has(spec.id)) {
        throw new RegistryValidationError(`Duplicate ComputationSpec id '${spec.id}'.`);
      }
      seenComputationIds.add(spec.id);

      if (spec.allowedModes.length === 0) {
        throw new RegistryValidationError(
          `ComputationSpec '${spec.id}' must specify at least one allowedMode.`
        );
      }
      if (spec.estimatedCostMs < 0) {
        throw new RegistryValidationError(
          `ComputationSpec '${spec.id}' estimatedCostMs must be >= 0.`
        );
      }
      if (spec.localOnly && spec.allowedModes.includes("REMOTE")) {
        throw new RegistryValidationError(
          `ComputationSpec '${spec.id}' is localOnly=true and cannot allow REMOTE mode.`
        );
      }
      if (spec.allowedModes.includes("REMOTE") && !spec.remoteEndpoint) {
        throw new RegistryValidationError(
          `ComputationSpec '${spec.id}' allows REMOTE mode without a remoteEndpoint.`
        );
      }
      if (spec.remoteSchemaId && !config.remoteSchemas[spec.remoteSchemaId]) {
        throw new RegistryValidationError(
          `ComputationSpec '${spec.id}' references unregistered remoteSchemaId '${spec.remoteSchemaId}'.`
        );
      }
    }

    this.specs = new Map(config.computations.map((c) => [c.id, c]));
  }

  get(id: string): ComputationSpec | undefined {
    return this.specs.get(id);
  }

  has(id: string): boolean {
    return this.specs.has(id);
  }

  list(): ComputationSpec[] {
    return Array.from(this.specs.values());
  }

  areInputsPresent(spec: ComputationSpec, inputs: Record<string, unknown>): boolean {
    return spec.inputFields.every((field) => {
      const val = inputs[field];
      if (val === undefined || val === null) return false;
      if (typeof val === "number" && Number.isNaN(val)) return false;
      if (typeof val === "string" && val.trim() === "") return false;
      return true;
    });
  }
}
