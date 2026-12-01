import { describe, expect, it } from "vitest";
import { loanAppConfig } from "@/app/config/loanApp.config";
import { AuditLogger } from "@/privacy-engine/audit";
import { classifyField, classifyRecord } from "@/privacy-engine/classifier";
import type { Sensitivity } from "@/privacy-engine/types";
import {
  LABELLED_CLASSIFIER_DATASET,
  SYNTHETIC_PII_CLASSIFIER_FIXTURE
} from "../fixtures/syntheticProfiles";

describe("Privacy Engine Classifier", () => {
  it("classifies unknown fields as SENSITIVE by default (deny by default)", () => {
    const res = classifyField("arbitrary_unregistered_field", "harmless", loanAppConfig);
    expect(res.label).toBe("SENSITIVE");
    expect(res.matchedRules).toContain("default:unknown-field-deny-by-default");
  });

  it("separates severity and confidence cleanly", () => {
    const exact = classifyField("monthlyIncome", 6000, loanAppConfig);
    const unknown = classifyField("mysteryField", 123, loanAppConfig);
    expect(exact.label).toBe("SENSITIVE");
    expect(exact.confidence).toBeGreaterThan(0.9);
    expect(unknown.label).toBe("SENSITIVE");
    expect(unknown.confidence).toBeLessThan(0.7);
  });

  it("detects all synthetic PII fixture fields from tests/fixtures without storing PII in loanApp.config", () => {
    // Ensure loanApp.config does not register PII fields directly
    const configKeys = new Set(loanAppConfig.fields.map((f) => f.key));
    expect(configKeys.has("nationalId")).toBe(false);
    expect(configKeys.has("email")).toBe(false);

    const results = classifyRecord(
      SYNTHETIC_PII_CLASSIFIER_FIXTURE as unknown as Record<string, unknown>,
      loanAppConfig
    );
    const byField = new Map(results.map((r) => [r.field, r.label]));

    expect(byField.get("name")).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("nationalId")).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("dob")).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("email")).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("phone")).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("employer")).toBe("SENSITIVE");
    expect(byField.get("address")).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("health")).toBe("HIGHLY_SENSITIVE");
  });

  it("handles spelling variants, nested objects, arrays, and misleading names", () => {
    const record = {
      monthly_income: 5500,
      nested: {
        ssn_backup: "000-12-3456",
        publicLabel: "user@example.invalid"
      },
      items: [{ phone: "555-019-1234" }]
    };

    const results = classifyRecord(record, loanAppConfig);
    const byField = new Map(results.map((r) => [r.field, r]));

    expect(byField.get("monthly_income")?.label).toBe("SENSITIVE");
    expect(byField.get("nested.ssn_backup")?.label).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("nested.publicLabel")?.label).toBe("HIGHLY_SENSITIVE");
    expect(byField.get("items[0].phone")?.label).toBe("HIGHLY_SENSITIVE");
  });

  it("audits manual overrides and blocks downgrading HIGHLY_SENSITIVE fields", () => {
    const audit = new AuditLogger();
    const blocked = classifyField(
      "nationalId",
      "000-00-0001",
      loanAppConfig,
      { nationalId: "PUBLIC" },
      audit
    );
    expect(blocked.label).toBe("HIGHLY_SENSITIVE");
    expect(blocked.overridden).toBe(false);
    expect(blocked.matchedRules).toContain("override:blocked-highly-sensitive-downgrade");

    const allowed = classifyField(
      "loanTenureMonths",
      36,
      loanAppConfig,
      { loanTenureMonths: "LOW" },
      audit
    );
    expect(allowed.label).toBe("LOW");
    expect(allowed.overridden).toBe(true);

    const events = audit.list();
    expect(events.map((e) => e.reasonCode)).toEqual([
      "OVERRIDE_BLOCKED_HIGHLY_SENSITIVE",
      "OVERRIDE_APPLIED_LOW"
    ]);
    // Audit events contain metadata only (never raw values)
    expect(JSON.stringify(events)).not.toContain("000-00-0001");
  });

  it("computes per-class accuracy/precision/recall and achieves >= 90% accuracy on the labelled synthetic dataset", () => {
    const benchmarkConfig = {
      ...loanAppConfig,
      fields: [
        ...loanAppConfig.fields,
        {
          key: "broadLoanCategory",
          sensitivity: "LOW" as const,
          defaultTransform: "DROP" as const,
          allowedRemoteRepresentations: []
        }
      ]
    };

    const classes: Sensitivity[] = ["PUBLIC", "LOW", "SENSITIVE", "HIGHLY_SENSITIVE"];
    const tp: Record<Sensitivity, number> = { PUBLIC: 0, LOW: 0, SENSITIVE: 0, HIGHLY_SENSITIVE: 0 };
    const fp: Record<Sensitivity, number> = { PUBLIC: 0, LOW: 0, SENSITIVE: 0, HIGHLY_SENSITIVE: 0 };
    const fn: Record<Sensitivity, number> = { PUBLIC: 0, LOW: 0, SENSITIVE: 0, HIGHLY_SENSITIVE: 0 };

    let total = 0;
    let correct = 0;

    for (const sample of LABELLED_CLASSIFIER_DATASET) {
      const results = classifyRecord(sample.record, benchmarkConfig);
      const resultMap = new Map(results.map((r) => [r.field, r.label]));

      for (const [field, expected] of Object.entries(sample.expectedLabels)) {
        total++;
        const actual = resultMap.get(field) ?? "SENSITIVE";
        if (actual === expected) {
          correct++;
          tp[expected]++;
        } else {
          fn[expected]++;
          fp[actual]++;
        }
      }
    }

    const overallAccuracy = correct / total;
    expect(overallAccuracy).toBeGreaterThanOrEqual(0.9);

    for (const cls of classes) {
      const support = tp[cls] + fn[cls];
      if (support > 0) {
        const recall = tp[cls] / support;
        const precision = tp[cls] / (tp[cls] + fp[cls]);
        expect(recall).toBeGreaterThanOrEqual(0.9);
        expect(precision).toBeGreaterThanOrEqual(0.9);
      }
    }
  });
});
