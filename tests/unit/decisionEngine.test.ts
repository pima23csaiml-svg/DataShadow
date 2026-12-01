import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loanAppConfig, LOAN_COMPUTATION_IDS } from "@/app/config/loanApp.config";
import { decide } from "@/privacy-engine/decision";
import { ComputationRegistry, RegistryValidationError } from "@/privacy-engine/registry";
import type {
  ComputationSpec,
  DecisionContext,
  ExecutionMode,
  PrivacyAppConfig
} from "@/privacy-engine/types";

function makeContext(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return {
    privacyMode: "BALANCED",
    inputsPresent: true,
    localAvailable: true,
    capabilities: new Set(["local-compute", "web-worker"]),
    online: true,
    remoteAvailable: true,
    safePayloadAvailable: true,
    fieldSensitivities: {
      monthlyIncome: "SENSITIVE",
      monthlyDebt: "SENSITIVE",
      savings: "SENSITIVE",
      loanAmount: "SENSITIVE",
      loanTenureMonths: "SENSITIVE",
      selectedAprPercent: "PUBLIC"
    },
    ...overrides
  };
}

describe("Computation Registry & Exhaustive Decision Matrix", () => {
  const registry = new ComputationRegistry(loanAppConfig);

  it("validates specs on load and rejects malformed configs", () => {
    expect(
      () =>
        new ComputationRegistry({
          ...loanAppConfig,
          computations: [
            {
              id: "bad.local_remote",
              name: "Invalid",
              description: "localOnly with REMOTE",
              inputFields: [],
              allowedModes: ["LOCAL", "REMOTE"],
              estimatedCostMs: 1,
              needsPersonalData: false,
              localOnly: true,
              remoteEndpoint: "/api/x"
            }
          ]
        })
    ).toThrow(RegistryValidationError);

    expect(
      () =>
        new ComputationRegistry({
          ...loanAppConfig,
          computations: [
            {
              id: "bad.no_endpoint",
              name: "Invalid",
              description: "REMOTE without endpoint",
              inputFields: [],
              allowedModes: ["REMOTE"],
              estimatedCostMs: 1,
              needsPersonalData: false
            }
          ]
        })
    ).toThrow(RegistryValidationError);

    expect(
      () =>
        new ComputationRegistry({
          ...loanAppConfig,
          computations: [
            ...loanAppConfig.computations,
            loanAppConfig.computations[0]!
          ]
        })
    ).toThrow(RegistryValidationError);
  });

  it("blocks unknown computation IDs and missing required inputs", () => {
    const unknown = decide(registry.get("unknown.op"), makeContext(), "unknown.op");
    expect(unknown.decision).toBe("BLOCKED");
    expect(unknown.reasonCode).toBe("UNKNOWN_COMPUTATION");

    const missing = decide(
      registry.get(LOAN_COMPUTATION_IDS.DTI),
      makeContext({ inputsPresent: false })
    );
    expect(missing.decision).toBe("BLOCKED");
    expect(missing.reasonCode).toBe("MISSING_INPUTS");
  });

  it("covers all allowedModes combinations cleanly", () => {
    const modesMatrix: Array<{
      allowedModes: ExecutionMode[];
      safePayloadAvailable: boolean;
      localAvailable: boolean;
      expected: "LOCAL" | "REMOTE" | "BLOCKED";
    }> = [
      { allowedModes: ["LOCAL"], safePayloadAvailable: false, localAvailable: true, expected: "LOCAL" },
      { allowedModes: ["LOCAL"], safePayloadAvailable: true, localAvailable: false, expected: "BLOCKED" },
      { allowedModes: ["REMOTE"], safePayloadAvailable: true, localAvailable: false, expected: "REMOTE" },
      { allowedModes: ["REMOTE"], safePayloadAvailable: false, localAvailable: true, expected: "BLOCKED" },
      { allowedModes: ["LOCAL", "REMOTE"], safePayloadAvailable: true, localAvailable: true, expected: "REMOTE" },
      { allowedModes: ["LOCAL", "REMOTE"], safePayloadAvailable: false, localAvailable: true, expected: "LOCAL" },
      { allowedModes: ["LOCAL", "REMOTE"], safePayloadAvailable: false, localAvailable: false, expected: "BLOCKED" }
    ];

    for (const row of modesMatrix) {
      const spec: ComputationSpec = {
        id: "matrix.op",
        name: "Matrix Op",
        description: "Test",
        inputFields: ["monthlyIncome"],
        allowedModes: row.allowedModes,
        estimatedCostMs: 10,
        needsPersonalData: true,
        ...(row.allowedModes.includes("REMOTE") ? { remoteEndpoint: "/api/match" } : {})
      };
      const res = decide(
        spec,
        makeContext({
          privacyMode: "BALANCED",
          preferLocal: false,
          safePayloadAvailable: row.safePayloadAvailable,
          localAvailable: row.localAvailable
        })
      );
      expect(res.decision).toBe(row.expected);
    }
  });

  it("localOnly with local unavailable => BLOCKED (never falls back to remote)", () => {
    const spec = registry.get(LOAN_COMPUTATION_IDS.LOCAL_RISK_TIER);
    expect(decide(spec, makeContext()).decision).toBe("LOCAL");
    expect(
      decide(spec, makeContext({ capabilities: new Set(["local-compute"]) })).decision
    ).toBe("BLOCKED");
    expect(decide(spec, makeContext({ localAvailable: false })).decision).toBe("BLOCKED");
  });

  it("offline handles LOCAL, QUEUED, and BLOCKED deterministically", () => {
    const dti = registry.get(LOAN_COMPUTATION_IDS.DTI);
    expect(decide(dti, makeContext({ online: false })).decision).toBe("LOCAL");

    const match = registry.get(LOAN_COMPUTATION_IDS.LENDER_MATCH);
    expect(
      decide(match, makeContext({ online: false, safePayloadAvailable: true })).decision
    ).toBe("QUEUED");
    expect(
      decide(match, makeContext({ online: false, safePayloadAvailable: false })).decision
    ).toBe("BLOCKED");
  });

  it("remote unavailable falls back to LOCAL if permitted, else BLOCKED", () => {
    const hybrid: ComputationSpec = {
      id: "hybrid.op",
      name: "Hybrid",
      description: "Test",
      inputFields: ["monthlyIncome"],
      allowedModes: ["LOCAL", "REMOTE"],
      estimatedCostMs: 10,
      needsPersonalData: true,
      remoteEndpoint: "/api/match"
    };

    expect(
      decide(hybrid, makeContext({ remoteAvailable: false, preferLocal: false })).decision
    ).toBe("LOCAL");

    const remoteOnly = registry.get(LOAN_COMPUTATION_IDS.LENDER_MATCH);
    expect(decide(remoteOnly, makeContext({ remoteAvailable: false })).decision).toBe("BLOCKED");
  });

  it("blocks or keeps HIGHLY_SENSITIVE local in Strict, Balanced, and Performance modes", () => {
    const hybridSpec: ComputationSpec = {
      id: "hybrid.pii",
      name: "Hybrid PII",
      description: "Test",
      inputFields: ["nationalId"],
      allowedModes: ["LOCAL", "REMOTE"],
      estimatedCostMs: 10,
      needsPersonalData: true,
      remoteEndpoint: "/api/match"
    };

    for (const mode of ["STRICT", "BALANCED", "PERFORMANCE"] as const) {
      const localRes = decide(
        hybridSpec,
        makeContext({
          privacyMode: mode,
          safePayloadAvailable: false,
          fieldSensitivities: { nationalId: "HIGHLY_SENSITIVE" }
        })
      );
      expect(localRes.decision).toBe("LOCAL");
      expect(localRes.requiresLocalByPolicy).toBe(true);

      const blockedRes = decide(
        hybridSpec,
        makeContext({
          privacyMode: mode,
          localAvailable: false,
          safePayloadAvailable: false,
          fieldSensitivities: { nationalId: "HIGHLY_SENSITIVE" }
        })
      );
      expect(blockedRes.decision).toBe("BLOCKED");
      expect(blockedRes.requiresLocalByPolicy).toBe(true);
    }
  });

  it("remains domain-agnostic on a non-loan configuration", () => {
    const eduConfig: PrivacyAppConfig = {
      appId: "edu-advisor",
      appName: "Student Aid Checker",
      fields: [
        {
          key: "studentId",
          sensitivity: "HIGHLY_SENSITIVE",
          defaultTransform: "DROP",
          allowedRemoteRepresentations: []
        }
      ],
      computations: [
        {
          id: "edu.grantCheck",
          name: "Local Grant Check",
          description: "Runs locally",
          inputFields: ["studentId"],
          allowedModes: ["LOCAL", "REMOTE"],
          estimatedCostMs: 5,
          needsPersonalData: true,
          remoteEndpoint: "/api/grants"
        }
      ],
      remoteSchemas: {
        "grants-v1": {
          schemaId: "grants-v1",
          endpoint: "/api/grants",
          method: "POST",
          requestSchema: z.object({ bracket: z.string() }).strict(),
          responseSchema: z.object({ ok: z.boolean() }).strict(),
          allowedModes: ["BALANCED"],
          transforms: []
        }
      }
    };

    const eduRegistry = new ComputationRegistry(eduConfig);
    const res = decide(
      eduRegistry.get("edu.grantCheck"),
      makeContext({
        privacyMode: "PERFORMANCE",
        safePayloadAvailable: false,
        fieldSensitivities: { studentId: "HIGHLY_SENSITIVE" }
      })
    );
    expect(res.decision).toBe("LOCAL");
    expect(res.requiresLocalByPolicy).toBe(true);
  });
});
