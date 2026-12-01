import type { AuditLogger } from "@/privacy-engine/audit";
import {
  SENSITIVITY_RANK,
  type ClassificationPatternRule,
  type ClassificationResult,
  type FieldPolicy,
  type PrivacyAppConfig,
  type Sensitivity
} from "@/privacy-engine/types";

/**
 * Generic built-in PII & financial name dictionary (domain-agnostic).
 */
const BUILTIN_NAME_DICTIONARY: Record<string, Sensitivity> = {
  name: "HIGHLY_SENSITIVE",
  full_name: "HIGHLY_SENSITIVE",
  first_name: "HIGHLY_SENSITIVE",
  last_name: "HIGHLY_SENSITIVE",
  national_id: "HIGHLY_SENSITIVE",
  ssn: "HIGHLY_SENSITIVE",
  tax_id: "HIGHLY_SENSITIVE",
  passport: "HIGHLY_SENSITIVE",
  dob: "HIGHLY_SENSITIVE",
  date_of_birth: "HIGHLY_SENSITIVE",
  birth_date: "HIGHLY_SENSITIVE",
  email: "HIGHLY_SENSITIVE",
  email_address: "HIGHLY_SENSITIVE",
  phone: "HIGHLY_SENSITIVE",
  phone_number: "HIGHLY_SENSITIVE",
  mobile: "HIGHLY_SENSITIVE",
  address: "HIGHLY_SENSITIVE",
  street_address: "HIGHLY_SENSITIVE",
  home_address: "HIGHLY_SENSITIVE",
  health: "HIGHLY_SENSITIVE",
  health_condition: "HIGHLY_SENSITIVE",
  medical_history: "HIGHLY_SENSITIVE",
  employer: "SENSITIVE",
  employer_name: "SENSITIVE"
};

/**
 * Generic built-in PII & financial regex rules (domain-agnostic).
 * Highest-severity matching rule wins; unknown fields default to SENSITIVE.
 */
const BUILTIN_PATTERN_RULES: ClassificationPatternRule[] = [
  {
    id: "pattern:key:national-id",
    description: "Direct government or national identifier key",
    sensitivity: "HIGHLY_SENSITIVE",
    confidence: 0.98,
    keyRegex: /(^|_)(ssn|social_?security|national_?id|passport|aadhaar|pan_?card|tax_?id|driver_?licen[cs]e|tin)(_|$)/i
  },
  {
    id: "pattern:key:credential-secret",
    description: "Authentication credential or financial account secret key",
    sensitivity: "HIGHLY_SENSITIVE",
    confidence: 0.99,
    keyRegex: /(password|passphrase|secret|api_?key|token|pin_?code|cvv|card_?number|iban|account_?number)/i
  },
  {
    id: "pattern:key:contact-identity",
    description: "Direct contact or identity key",
    sensitivity: "HIGHLY_SENSITIVE",
    confidence: 0.94,
    keyRegex: /(^|_)(e?mail|email_?address|phone|phone_?number|mobile|tel|address|street_?address|home_?address|dob|date_?of_?birth|birth_?date|name|full_?name|first_?name|last_?name|applicant_?name)(_|$)/i
  },
  {
    id: "pattern:key:health",
    description: "Health or medical condition key",
    sensitivity: "HIGHLY_SENSITIVE",
    confidence: 0.96,
    keyRegex: /(^|_)(health|health_?condition|medical|medical_?history|diagnosis|medication|illness|disability)(_|$)/i
  },
  {
    id: "pattern:value:email",
    description: "Value matches email address format",
    sensitivity: "HIGHLY_SENSITIVE",
    confidence: 0.95,
    valueRegex: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
  },
  {
    id: "pattern:value:ssn",
    description: "Value matches SSN-like pattern (NNN-NN-NNNN)",
    sensitivity: "HIGHLY_SENSITIVE",
    confidence: 0.95,
    valueRegex: /\b\d{3}-\d{2}-\d{4}\b/
  },
  {
    id: "pattern:value:phone",
    description: "Value matches phone number format",
    sensitivity: "HIGHLY_SENSITIVE",
    confidence: 0.88,
    valueRegex: /^(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/
  },
  {
    id: "pattern:key:financial-sensitive",
    description: "Personal financial or employment metric key",
    sensitivity: "SENSITIVE",
    confidence: 0.86,
    keyRegex: /(income|salary|wage|debt|loan|savings|balance|expense|asset|net_?worth|employer|company|city|postal|zip)/i
  }
];

function normalizeKey(key: string): string {
  return key
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toLowerCase();
}

function buildPolicyLookup(config: PrivacyAppConfig): Map<string, FieldPolicy> {
  const map = new Map<string, FieldPolicy>();
  for (const field of config.fields) {
    map.set(field.key, field);
    map.set(normalizeKey(field.key), field);
  }
  if (config.fieldAliases) {
    for (const [alias, canonicalKey] of Object.entries(config.fieldAliases)) {
      const target = map.get(canonicalKey);
      if (target) {
        map.set(alias, target);
        map.set(normalizeKey(alias), target);
      }
    }
  }
  return map;
}

function pickHigherSeverity(
  current: { label: Sensitivity; confidence: number } | null,
  candidateLabel: Sensitivity,
  candidateConfidence: number
): { label: Sensitivity; confidence: number } {
  if (!current) {
    return { label: candidateLabel, confidence: candidateConfidence };
  }
  const currentRank = SENSITIVITY_RANK[current.label];
  const candidateRank = SENSITIVITY_RANK[candidateLabel];
  if (candidateRank > currentRank) {
    return { label: candidateLabel, confidence: candidateConfidence };
  }
  if (candidateRank === currentRank && candidateConfidence > current.confidence) {
    return { label: candidateLabel, confidence: candidateConfidence };
  }
  return current;
}

export function classifyField(
  fieldPath: string,
  value: unknown,
  config: PrivacyAppConfig,
  overrides?: Record<string, Sensitivity>,
  audit?: AuditLogger
): ClassificationResult {
  const leafKey = fieldPath.split(".").pop()?.replace(/\[\d+\]$/, "") ?? fieldPath;
  const normalizedLeaf = normalizeKey(leafKey);
  const policyLookup = buildPolicyLookup(config);
  const policy = policyLookup.get(leafKey) ?? policyLookup.get(normalizedLeaf);

  const matchedRules: string[] = [];
  let best: { label: Sensitivity; confidence: number } | null = null;

  // 1a. Configured application field-name dictionary
  if (policy) {
    const ruleId =
      policy.key === leafKey ? `policy:exact:${policy.key}` : `policy:alias:${policy.key}`;
    matchedRules.push(ruleId);
    best = pickHigherSeverity(best, policy.sensitivity, 0.99);
  }

  // 1b. Built-in generic PII name dictionary
  const dictSensitivity = BUILTIN_NAME_DICTIONARY[normalizedLeaf];
  if (dictSensitivity) {
    matchedRules.push(`dict:builtin:${normalizedLeaf}`);
    best = pickHigherSeverity(best, dictSensitivity, 0.97);
  }

  // 2. Regex & pattern rules (config rules + built-in generic PII rules)
  const allPatternRules = [...(config.patternRules ?? []), ...BUILTIN_PATTERN_RULES];
  const valueStr = typeof value === "string" ? value.trim() : null;

  for (const rule of allPatternRules) {
    let matched = false;
    const allowKeyRule = !policy || rule.sensitivity === "HIGHLY_SENSITIVE";
    if (
      allowKeyRule &&
      rule.keyRegex &&
      (rule.keyRegex.test(leafKey) || rule.keyRegex.test(normalizedLeaf))
    ) {
      matched = true;
    }
    if (rule.valueRegex && valueStr !== null && rule.valueRegex.test(valueStr)) {
      matched = true;
    }
    if (matched) {
      matchedRules.push(rule.id);
      best = pickHigherSeverity(best, rule.sensitivity, rule.confidence);
    }
  }

  // 3. Conservative deny-by-default heuristic for unknown fields
  if (!best) {
    matchedRules.push("default:unknown-field-deny-by-default");
    best = { label: "SENSITIVE", confidence: 0.5 };
  }

  // 4. Optional manual override (audited; can NEVER downgrade HIGHLY_SENSITIVE)
  const requestedOverride = overrides?.[fieldPath] ?? overrides?.[leafKey];
  if (requestedOverride) {
    if (best.label === "HIGHLY_SENSITIVE" && requestedOverride !== "HIGHLY_SENSITIVE") {
      matchedRules.push("override:blocked-highly-sensitive-downgrade");
      audit?.record({
        type: "POLICY_OVERRIDE",
        reasonCode: "OVERRIDE_BLOCKED_HIGHLY_SENSITIVE",
        computationId: `field:${leafKey}`
      });
      return {
        field: fieldPath,
        label: "HIGHLY_SENSITIVE",
        confidence: best.confidence,
        matchedRules,
        overridden: false
      };
    }
    if (policy && policy.allowPolicyOverride === false) {
      matchedRules.push("override:disallowed-by-field-policy");
      audit?.record({
        type: "POLICY_OVERRIDE",
        reasonCode: "OVERRIDE_DISALLOWED_BY_POLICY",
        computationId: `field:${leafKey}`
      });
      return {
        field: fieldPath,
        label: best.label,
        confidence: best.confidence,
        matchedRules,
        overridden: false
      };
    }
    matchedRules.push(`override:manual:${requestedOverride}`);
    audit?.record({
      type: "POLICY_OVERRIDE",
      reasonCode: `OVERRIDE_APPLIED_${requestedOverride}`,
      computationId: `field:${leafKey}`
    });
    return {
      field: fieldPath,
      label: requestedOverride,
      confidence: 1.0,
      matchedRules,
      overridden: true
    };
  }

  return {
    field: fieldPath,
    label: best.label,
    confidence: best.confidence,
    matchedRules
  };
}

/**
 * Recursively classifies all fields in a record (supports nested objects and arrays).
 */
export function classifyRecord(
  record: Record<string, unknown>,
  config: PrivacyAppConfig,
  overrides?: Record<string, Sensitivity>,
  audit?: AuditLogger
): ClassificationResult[] {
  const results: ClassificationResult[] = [];

  function visit(prefix: string, obj: unknown): void {
    if (obj === null || obj === undefined) return;
    if (Array.isArray(obj)) {
      obj.forEach((item, idx) => {
        const itemPath = `${prefix}[${idx}]`;
        if (item !== null && typeof item === "object") {
          visit(itemPath, item);
        } else {
          results.push(classifyField(itemPath, item, config, overrides, audit));
        }
      });
      return;
    }
    if (typeof obj === "object") {
      for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (val !== null && typeof val === "object") {
          visit(path, val);
        } else {
          results.push(classifyField(path, val, config, overrides, audit));
        }
      }
    }
  }

  visit("", record);
  return results;
}
