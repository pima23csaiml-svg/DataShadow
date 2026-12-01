TECHNICAL REQUIREMENTS
DOCUMENT

DataShadow Web — Browser-first privacy engine and reference implementation.


Version 1.1  |  1 December 2026


## Document control

| Item | Value |
| --- | --- |
| Project | DataShadow Web |
| Challenge ID | 03SNH-WD-03 / SNH-WD-03 |
| Document | Technical Requirements Document (TRD) |
| Version | 1.1 — corrected and consolidated |
| Status | Hackathon implementation baseline |
| Architecture | Browser-first PWA + guarded API + mock matching service |



## 1. Technical overview
This document defines the implementation architecture for DataShadow Web. The privacy engine is domain-agnostic and configured by an application profile. The loan checker is the first reference application. The core execution path is: classify → decide → compute locally where possible → transform → validate at outbound boundary → remote service → validate response → reconstruct locally.


## 2. Architecture

### 2.1 Browser components

| Component | Responsibility |
| --- | --- |
| React UI | Loan checker, privacy controls, live transmission view, audit trail, offline state. |
| Privacy Engine | Classifier, policy resolver, computation registry, decision engine, transformer. |
| Web Worker | Runs CPU-heavy local computations without blocking the UI. |
| Local Data Store | In-memory state by default; optional encrypted IndexedDB for explicitly persisted data. |
| Outbound Privacy Gateway | Single network boundary; validates allow-listed payloads and blocks prohibited fields before fetch. |
| Offline Manager | Connectivity checks, minimized request queue, expiry, cancellation, retry. |
| Local Audit Trail | Application event history; metadata only, not represented as tamper-proof proof. |



### 2.2 Server components

| Component | Responsibility |
| --- | --- |
| API Gateway | HTTPS endpoints and request-size/rate limits. |
| Server Privacy Guard | Independent schema validation and rejection of unknown or prohibited fields. |
| Matching Service | Mock lender/product matching based only on minimized features. |
| Rate/Policy Service | Returns public demo rates and product conditions. |
| Metadata Logger | Logs request ID, schema version, outcome, timing, and validation error codes; never logs request bodies. |



### 2.3 Data flow
1. User enters the minimum financial inputs required by the loan demo.
1. Classifier labels fields and records confidence plus matched-rule explanations.
1. Computation registry identifies required inputs, allowed modes, cost, and capability requirements.
1. Decision engine chooses LOCAL, REMOTE, QUEUED, or BLOCKED.
1. Local computations execute in the browser/worker.
1. For remote matching, transformer creates the canonical minimized payload.
1. Outbound gateway validates schema and scans for prohibited content; on failure it blocks before fetch.
1. Server independently validates the payload, performs mock matching, and returns an allow-listed response.
1. Browser validates the response, combines it with locally held values, and calculates exact EMI/conditions.
1. Privacy Control Center displays decisions, payload metadata, and audit events.

## 3. Recommended technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18 + TypeScript + Vite |
| Styling | Tailwind CSS |
| State | Zustand or React state; choose one source of truth |
| Local compute | Web Workers; Comlink optional |
| Persistence | IndexedDB via idb; WebCrypto AES-GCM for persisted sensitive data |
| PWA | Service Worker + Workbox or Vite PWA plugin |
| Backend | Node.js + Fastify (or FastAPI if team is Python-first) |
| Validation | Zod shared contracts; server validates independently |
| Charts | Recharts or simple native visualizations |
| Testing | Vitest, Testing Library, Playwright |
| Deployment | Vercel/Netlify frontend; Render/Fly.io backend; local mock fallback |



## 4. Reusable engine configuration
The core engine must not hard-code loan field names or lender rules. Each application supplies a PrivacyAppConfig that registers fields, transform policies, computations, and remote endpoint schemas. The loan checker is one configuration; a future healthcare or education app can register different policies without changing the engine implementation.


```typescript
type Sensitivity = "PUBLIC" | "LOW" | "SENSITIVE" | "HIGHLY_SENSITIVE";
type ExecutionMode = "LOCAL" | "REMOTE";

interface FieldPolicy {
  key: string;
  sensitivity: Sensitivity;
  defaultTransform: "DROP" | "GENERALIZE" | "DERIVE" | "PSEUDONYMIZE";
  allowedRemoteRepresentations: string[];
}

interface ComputationSpec {
  id: string;
  inputFields: string[];
  allowedModes: ExecutionMode[];
  estimatedCostMs: number;
  needsPersonalData: boolean;
  localOnly?: boolean;
  requiresLocalCapability?: string;
  remoteEndpoint?: string;
  remoteSchemaId?: string;
}

interface PrivacyAppConfig {
  appId: string;
  appName: string;
  fields: FieldPolicy[];
  computations: ComputationSpec[];
  remoteSchemas: Record<string, unknown>;
}
```


## 5. Data classification

### 5.1 Severity and confidence

| Label | Meaning | Example |
| --- | --- | --- |
| PUBLIC | Intended for public release or non-personal lookup. | Public benchmark/rate table. |
| LOW | Low-risk contextual value when considered alone. | Broad non-identifying category. |
| SENSITIVE | Personal or financial information requiring protection. | Income, debt, savings, city. |
| HIGHLY_SENSITIVE | Direct identifiers or particularly sensitive personal information. | National ID, precise identity credential, health details. |


Severity and confidence are separate outputs. Severity determines policy; confidence communicates classifier certainty. The highest-severity matching rule wins. An unknown field defaults to SENSITIVE and is not eligible for raw remote transmission.


### 5.2 Classifier behavior
- Use configured field-name dictionaries first, then regex/pattern rules, then conservative heuristics.
- Return {field, label, confidence, matchedRules[]} for each field.
- Do not infer that a field is safe solely because a regex did not match.
- Allow explicit configuration overrides for testing, but never permit a HIGHLY_SENSITIVE raw value to bypass the outbound invariant.
- Test spelling variations, nested objects, arrays, unknown fields, and misleading field names.

## 6. Computation registry and decision engine

### 6.1 Registered demo computations

| Computation | Preferred execution | Inputs / notes |
| --- | --- | --- |
| DTI calculation | LOCAL | Exact monthly debt and income; exact values stay in browser. |
| Savings runway | LOCAL | Exact savings and monthly expense estimate; local only. |
| Indicative local risk tier | LOCAL | Derived locally; do not send unless explicitly justified and approved. |
| EMI calculation | LOCAL | Exact principal, rate, and tenure; calculate after rate response if needed. |
| Lender/product matching | REMOTE when safe payload exists | Receives only canonical bands. |
| Public rate lookup | REMOTE when online | No personal profile required; may use cached public data offline. |



### 6.2 Decision order
1. Reject unknown computation IDs or missing required inputs.
1. Determine which registered execution modes are allowed.
1. If the computation is local-only, run locally only when the required local capability is available; otherwise BLOCK.
1. If policy requires local execution for any required raw Highly Sensitive input, use local execution if permitted and available; otherwise BLOCK.
1. If offline, run locally when allowed and capable; otherwise QUEUE only if a safe minimized payload can be built and the computation permits remote execution; otherwise BLOCK.
1. When online, prefer LOCAL for local-first computations if allowed and capable.
1. Choose REMOTE only if remote is allowed, connectivity is available, and a schema-valid minimized payload can be produced.
1. If no permitted path remains, BLOCK. Never fall back to sending original/raw values.

### 6.3 Corrected decision engine pseudocode

```typescript
type Decision = "LOCAL" | "REMOTE" | "QUEUED" | "BLOCKED";

function decide(spec, ctx): { decision: Decision; reason: string } {
  const localAllowed = spec.allowedModes.includes("LOCAL");
  const remoteAllowed = spec.allowedModes.includes("REMOTE");
  const localReady =
    localAllowed && ctx.localAvailable &&
    (!spec.requiresLocalCapability ||
      ctx.capabilities.has(spec.requiresLocalCapability));

  if (!ctx.inputsPresent)
    return { decision: "BLOCKED", reason: "Required inputs are missing." };

  if (spec.localOnly) {
    return localReady
      ? { decision: "LOCAL", reason: "This computation is local-only." }
      : { decision: "BLOCKED", reason: "Local execution is required but unavailable." };
  }

  if (ctx.requiresLocalByPolicy) {
    return localReady
      ? { decision: "LOCAL", reason: "Privacy policy requires local execution." }
      : { decision: "BLOCKED", reason: "Policy requires local execution; no safe fallback exists." };
  }

  if (!ctx.online) {
    if (localReady)
      return { decision: "LOCAL", reason: "Offline: computation can run locally." };
    if (remoteAllowed && ctx.safePayloadAvailable && spec.remoteEndpoint)
      return { decision: "QUEUED", reason: "Offline: only the minimized payload may be queued." };
    return { decision: "BLOCKED", reason: "Offline and no permitted execution path is available." };
  }

  if (ctx.preferLocal && localReady)
    return { decision: "LOCAL", reason: "Local-first policy selected browser execution." };

  if (remoteAllowed && ctx.safePayloadAvailable && spec.remoteEndpoint)
    return { decision: "REMOTE", reason: "Remote execution is allowed with a validated minimized payload." };

  if (localReady)
    return { decision: "LOCAL", reason: "Remote path is unavailable; local execution is permitted." };

  return { decision: "BLOCKED", reason: "No permitted and available execution path exists." };
}
```

Implementation note: requiresLocalByPolicy must be derived from registered field policies and the current privacy mode. It must be true when the computation would otherwise require transmitting raw Highly Sensitive data. safePayloadAvailable means the transformer has produced a candidate payload; the outbound guard must still validate it independently. The decision engine is not itself the security boundary.


## 7. Transformation and canonical API contract

### 7.1 Transformation operations

| Operation | Purpose | Example |
| --- | --- | --- |
| DROP | Remove an unnecessary field entirely. | Remove name and national ID from loan matching. |
| GENERALIZE | Replace exact values with coarse categories. | Income 84,000 → configured income band. |
| DERIVE | Compute a less revealing feature locally. | Exact debt/income → DTI band. |
| PSEUDONYMIZE | Use a random, short-lived identifier where correlation is needed. | Random requestId scoped to a single request/session. |
| NOISE (optional) | Add bounded perturbation for an experiment. | Only with documented parameters; no formal DP claim. |



### 7.2 Canonical POST /api/match request

```typescript
{
  "schemaVersion": "1",
  "requestId": "ephemeral-random-id",
  "incomeBand": "BAND_4",
  "dtiBand": "BAND_2",
  "loanAmountBand": "BAND_3",
  "tenureBand": "BAND_2",
  "creditHistoryBand": "NOT_PROVIDED"
}
```

This is the only v1 matching payload schema. The frontend, server, fixtures, examples, tests, and dashboard must use this same contract. Do not include exact tenure, exact income/debt/savings, region, localRiskTier, name, email, phone, national ID, DOB, employer, or health data. Add a field only after documenting why the remote matching algorithm needs it and reviewing its disclosure risk.


### 7.3 Transformation rules by mode

| Mode | Transformation policy |
| --- | --- |
| Strict | Drop nonessential fields; use coarse bands; keep Sensitive and Highly Sensitive raw values local. |
| Balanced | Use approved derived features and bands; no Highly Sensitive raw transmission. |
| Performance | May use remote execution more readily, but only allow-listed minimized data; no Highly Sensitive raw transmission. |



## 8. Outbound privacy gateway
- All network calls containing application data must pass through one gateway module; prohibit direct fetch calls from feature components.
- Validate against a strict Zod allowlist schema before making the request.
- Reject unknown keys, unexpected nested objects, disallowed exact numeric values, and invalid enum/band values.
- Run secondary sensitive-pattern checks as defense in depth; regex scanning is not a guarantee that all PII is detected.
- Log only safe metadata and block reason codes. Never persist the raw request body or rejected raw values.
- The live monitor may display a transient approved payload for the current demo request; do not store it in persistent logs.

## 9. Server API and server-side guard

| Endpoint | Method | Purpose |
| --- | --- | --- |
| /api/match | POST | Validate canonical minimized schema and return mock lender matches. |
| /api/rates | GET | Return public demo rate information; no profile required. |
| /api/guard/test | POST | Isolated adversarial validation endpoint for synthetic test payloads only. |
| /api/health | GET | Health/connectivity check. |


The server guard validates the request schema independently and returns HTTP 422 for unknown or prohibited fields. The server must not persist request bodies. Logs may include request ID, schema version, response status, timing, and error codes.


## 10. Security-test distinction
Normal application flow: an unsafe payload is rejected by the browser outbound gateway before any network request is made. Separate adversarial test: use synthetic fake identifiers and fake financial values to test the server guard directly; the server returns 422. This isolated negative test is not part of the normal user workflow and must not be described as evidence that raw data is routinely sent. Never use real personal information in the adversarial test.


## 11. Response validation and local reconstruction
- Validate server responses against a strict response schema before use.
- Treat returned matches, rates, and conditions as indicative mock data, not final lending decisions.
- Keep exact income, debt, savings, loan amount, and tenure in the browser.
- Calculate exact EMI locally using the selected rate and exact loan inputs.
- Check returned amount/tenure constraints locally and explain when a product does not fit.
- Do not merge arbitrary server-returned fields into the local profile.

## 12. Offline manager
- Cache only the application shell and required static assets with the service worker.
- Detect connectivity using navigator.onLine plus actual request failures or a lightweight health probe; navigator.onLine alone is not reliable.
- Queue only payloads that have already passed transformation and client-side validation.
- Store queue metadata, minimized payload, creation time, expiry, retry count, and cancellation state.
- Default expiry: 15 minutes. Use bounded exponential backoff and avoid duplicate submissions with requestId/idempotency handling.
- Retry on reconnect using a foreground online event and a health check. Background Sync may be added as a progressive enhancement only.
- Never queue raw profile objects or a request that has not passed the outbound guard.

## 13. Local storage and key management
- Keep sensitive working values in memory by default.
- If persistence is needed, use IndexedDB and WebCrypto AES-GCM with a key derived from a user passphrase using a suitable KDF; document iteration parameters.
- Do not hard-code encryption keys in source code or store a plaintext key beside ciphertext.
- Provide clear-profile and wipe-local-data actions.
- Encryption at rest does not protect data while the application is unlocked, nor against XSS or compromised dependencies.

## 14. Audit trail and privacy metrics
The audit trail is an application-level local event history, not a cryptographic proof and not tamper-proof. Record event type, time, computation ID, decision, reason code, transform names, schema version, payload byte count, response status, and retry outcome. Do not store raw values or raw rejected bodies.


| Metric | Formula / rule |
| --- | --- |
| Sensitive fields withheld | Count of sensitive source fields omitted from outbound representation. |
| Sensitive fields transformed | Count of sensitive source fields represented by approved derivatives/bands. |
| Raw sensitive fields sent | Count of prohibited raw sensitive source fields in actual requests; Highly Sensitive must always equal 0. |
| Payload-size reduction | (baseline bytes − actual request bytes) / baseline bytes × 100. |
| Sensitive-field reduction | (baseline sensitive fields − raw sensitive fields sent) / baseline sensitive fields × 100; N/A if denominator is 0. |
| Local computation ratio | local completed computations / all completed computations × 100. |


The baseline profile is serialized locally for measurement only and is never transmitted. Payload reduction is a byte metric, not a privacy guarantee. A field-count metric is not an information-theoretic leakage metric.


## 15. Threat model and limitations

| Threat / assumption | Treatment / limitation |
| --- | --- |
| Curious server or network observer | Only minimized allow-listed payloads are sent over HTTPS. |
| Unexpected field or client bug | Outbound schema guard blocks before network; server guard independently rejects. |
| XSS or compromised dependency | Mitigate with CSP, dependency review, no third-party scripts/CDNs, and output escaping; cannot guarantee protection once code executes in trusted origin. |
| Malicious extension or compromised device | Out of scope for hackathon threat model; may access browser data or traffic. |
| Re-identification from bands/quasi-identifiers | Use coarse bands, minimize combinations, document residual risk; do not claim anonymity. |
| Offline status misdetected | Combine browser signal with fetch failure/health probe. |
| Tampering with local audit events | Audit trail is for transparency/debugging, not non-repudiation. |



## 16. Project structure

```typescript
src/
  app/
    config/loanApp.config.ts
    pages/LoanChecker.tsx
    pages/PrivacyControlCenter.tsx
  privacy-engine/
    classifier/
    registry/
    decision/
    transformer/
    gateway/
    reconstruction/
    audit/
    types/
  compute/local/
  compute/workers/
  offline/queue/
  offline/service-worker/
  api/client.ts
  api/schemas.ts
server/
  routes/
  guards/
  services/
  schemas/
tests/
  unit/
  integration/
  e2e/
  fixtures/
```


## 17. Testing strategy

### 17.1 Unit tests
- Classifier: known fields, spelling variants, nested values, unknown fields, confidence and severity separation.
- Decision engine: every allowedModes combination; local-only with local unavailable; offline; remote unavailable; safe payload absent; Highly Sensitive policy.
- Transformer: deterministic bands, dropped fields, request pseudonymization, no raw Highly Sensitive output.
- Outbound guard: unknown keys, nested PII, exact values where bands are required, invalid enums, malformed payloads.

### 17.2 Integration and end-to-end tests
- Normal request sends exactly the canonical schema and no raw source fields.
- Client guard rejection results in zero network calls.
- Direct synthetic adversarial request to server returns 422 and does not log body content.
- Response schema rejects unexpected server fields.
- Offline local computations work; queued minimized requests expire, cancel, and retry correctly.
- Clear-data action removes stored profile and queued requests.
- Run at least 200 synthetic profiles for result agreement and classifier evaluation; publish dataset assumptions and per-class metrics.

### 17.3 Release-blocking tests

| Test | Expected result |
| --- | --- |
| Highly Sensitive raw value appears in any outbound request | FAIL build / release. |
| Unknown payload field reaches network | FAIL build / release. |
| Local-only computation runs remotely | FAIL build / release. |
| Local-only computation falls back to raw remote data when local unavailable | Must BLOCK; FAIL if transmitted. |
| Offline request queues raw profile | FAIL build / release. |
| Server receives prohibited field | HTTP 422; body not persisted. |



## 18. Performance and operational requirements
- Standard local computations should complete within 300 ms on the demo device.
- Mock remote matching should normally respond within 1.5 seconds under demo conditions.
- The UI must remain responsive while worker computations run.
- Use request timeouts, bounded retries, payload size limits, and clear error states.
- Provide a local mock API mode so the demo remains reproducible if hosted infrastructure fails.

## 19. Implementation sequence
1. Define shared TypeScript types, PrivacyAppConfig, and canonical request/response schemas.
1. Implement classifier, registry, and decision engine with exhaustive unit tests.
1. Implement transformer and outbound gateway; prove blocked requests cause no fetch call.
1. Build local loan calculations and worker integration.
1. Implement mock server, independent server guard, and matching response.
1. Implement response validation and local reconstruction.
1. Build Privacy Control Center, monitor, metrics, and metadata-only audit trail.
1. Add PWA caching, offline queue, expiry, cancellation, and retry.
1. Run release-blocking tests and rehearse the acceptance demo.

## 20. Deployment and fallback
- Serve the frontend and API over HTTPS in hosted mode.
- Use environment variables for API base URL; do not embed secrets in frontend bundles.
- Provide local mock mode with deterministic lender/rate fixtures.
- Do not add third-party analytics or external scripts to the privacy demo.
- Use a restrictive Content Security Policy and secure response headers where hosting permits.

## 21. Definition of done
- All core PRD requirements are implemented or explicitly marked as demo limitations.
- One canonical API schema is used by frontend, backend, tests, and documentation.
- The outbound guard is the only application-data network boundary.
- Highly Sensitive raw values are never transmitted in any privacy mode.
- The decision engine passes its full policy/capability/connectivity matrix.
- Offline local calculations and minimized queue behavior are demonstrated.
- Metrics are correctly labelled and raw values are absent from persistent logs.
- The full demo acceptance sequence can be completed reliably.

## 22. Final technical principle
The decision engine selects where work should run; the transformer creates a minimal representation; the outbound gateway enforces what may leave; the server validates independently; and the browser reconstructs the useful result locally. No single classifier or decision function is treated as the security boundary.
