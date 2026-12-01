PRODUCT REQUIREMENTS
DOCUMENT

DataShadow Web — Your data stays in your browser. The server only sees its shadow.


Version 1.1  |  1 December 2026


## Document control

| Item | Value |
| --- | --- |
| Project | DataShadow Web |
| Challenge ID | 03SNH-WD-03 / SNH-WD-03 |
| Document | Product Requirements Document (PRD) |
| Version | 1.1 — corrected and consolidated |
| Status | Hackathon implementation baseline |
| Primary demo | Loan Eligibility and Financial Health Checker using synthetic data |



## 1. Product overview
DataShadow Web is a reusable, browser-first privacy engine. It classifies data, decides where each computation should run, transforms data before any remote request, and blocks unsafe outbound payloads. The browser keeps the original profile and performs personal calculations locally whenever practical. A server receives only an explicitly allowed, minimized representation needed for a remote task. The browser then combines the server response with local information to present a useful result.

Tagline: “Your data stays in your browser. The server only sees its shadow.”


## 2. Problem and opportunity
Traditional web applications often send complete forms to a central server even when the server needs only a few derived features. This increases exposure, creates avoidable data-handling obligations, and makes applications less useful during poor connectivity. DataShadow challenges that default: collect less, compute locally where possible, and transmit only what a specific remote operation needs.


## 3. Goals and non-goals

### 3.1 Goals
- Identify and classify fields as Public, Low, Sensitive, or Highly Sensitive.
- Make an explainable local, remote, queued, or blocked decision for every registered computation.
- Keep Highly Sensitive raw values on the device in every privacy mode.
- Transform data using an allow-listed schema before transmission.
- Continue supported local functionality while offline and safely queue eligible minimized requests.
- Show the exact application payload, decisions, local computations, and privacy metrics in a Privacy Control Center.
- Demonstrate that useful server-side matching can work without receiving the original financial profile.
- Keep the privacy engine reusable through application configuration rather than hard-coding loan logic into the engine.

### 3.2 Non-goals
- Real lending, credit underwriting, financial advice, or production eligibility decisions.
- A legal compliance certification or a claim of complete anonymity.
- Full homomorphic encryption, secure multi-party computation, or production differential privacy.
- Protection against a compromised operating system, malicious browser extension, or active XSS while the app is unlocked.
- Native mobile applications or a general-purpose browser-wide network monitor.

## 4. Users and primary use case

| User | Need |
| --- | --- |
| Privacy-conscious applicant | Understand what stays local and what leaves the browser. |
| Low-connectivity user | Use local calculations and resume eligible remote work after reconnecting. |
| Application owner / compliance reviewer | Inspect field policies, decisions, payloads, and audit events. |
| Hackathon judge | See measurable proof that raw sensitive values are not sent in the normal workflow. |



## 5. Product principles
1. Local-first: if a computation can safely and reasonably run locally, prefer local execution.
1. Minimize at collection: do not request personal fields that the selected workflow does not need.
1. Deny by default: unknown fields and unclassified inputs are treated as Sensitive and are not eligible for raw transmission.
1. Non-bypassable outbound guard: all remote requests pass through one allow-listed gateway.
1. No unsafe fallback: if a safe remote representation cannot be produced, block the request rather than send raw data.
1. Explainability: every execution decision includes a human-readable reason.

## 6. Scope and user experience

### 6.1 Loan checker inputs
The actual loan-checker workflow collects only financial values required by its demonstration calculations: monthly income, monthly debt payments, savings, requested loan amount, and loan tenure. A synthetic profile can be loaded for demonstrations. Name, national ID, date of birth, email, phone, employer, exact address, and health information are not collected by the normal loan workflow because they are not required for the demo calculations. Separate synthetic classifier test records may demonstrate how such fields are detected.


### 6.2 Main screens
- Loan Checker: enter synthetic or user-provided financial inputs and view local financial calculations.
- Privacy Control Center: view field classifications, execution decisions, and privacy mode.
- Live Transmission Monitor: inspect the actual application request body before/after transformation and the response.
- Audit Trail: see timestamped decisions, transformations, blocks, retries, and remote calls without storing raw values.
- Privacy Impact Summary: show fields withheld/transformed, payload bytes, local/remote computation counts, and baseline comparison.
- Offline state: show which local features remain available and which remote tasks are queued or unavailable.

## 7. Functional requirements

| ID | Requirement |
| --- | --- |
| FR-01 — Input minimization | The normal loan flow shall request only the financial inputs needed by its registered calculations. Optional synthetic fixtures may include PII for classifier tests. |
| FR-02 — Classification | The classifier shall label each field Public, Low, Sensitive, or Highly Sensitive using field-name rules, patterns, and configurable heuristics. It shall return severity, confidence, and matched-rule reasons separately. Unknown fields default to Sensitive. |
| FR-03 — Manual policy override | Authorized demo configuration may override a field classification. Overrides must be visible in the UI and audit trail; an override cannot permit Highly Sensitive raw values to leave the browser. |
| FR-04 — Computation registry | Every computation shall be registered with required inputs, allowed execution modes, local capability requirements, estimated cost, personal-data requirement, and remote endpoint/schema where applicable. |
| FR-05 — Execution decision | The decision engine shall return LOCAL, REMOTE, QUEUED, or BLOCKED and a reason. It shall check privacy policy, allowed modes, capability, connectivity, and safe-payload availability before execution. |
| FR-06 — Local computation | DTI, savings runway, indicative local risk tier, and exact EMI shall be calculated locally. Exact source values remain in browser memory or protected local storage. |
| FR-07 — Remote computation | Lender/product matching and public rate lookup may run remotely only with the minimum approved derived representation. The server shall not receive the original profile. |
| FR-08 — Transformation | The transformer shall support drop, generalize/bucket, derive, and session-scoped pseudonymization. Optional noise may be used only as an explicitly configured experimental transform. |
| FR-09 — Highly Sensitive invariant | Highly Sensitive raw values shall never be transmitted in Strict, Balanced, or Performance mode. This invariant is enforced by the outbound guard and cannot be relaxed by privacy mode. |
| FR-10 — Outbound guard | Every remote request shall be validated against a strict allow-listed schema. Unknown fields, disallowed exact values, and detected sensitive patterns shall be blocked before network transmission. |
| FR-11 — Server guard | The server shall independently validate request shape and reject unknown or prohibited fields with HTTP 422. It shall not persist request bodies. |
| FR-12 — Local reconstruction | The browser shall combine the remote response with locally held values to calculate exact EMI and verify conditions. Server matching is indicative, not a final eligibility decision. |
| FR-13 — Offline support | Supported local computations shall remain available offline. Eligible minimized remote requests may be queued with expiry, cancellation, and retry on reconnect. |
| FR-14 — Privacy modes | Strict, Balanced, and Performance modes may vary permitted transformations and remote execution preferences, but none may transmit Highly Sensitive raw values. |
| FR-15 — Data controls | Users shall be able to clear the current profile, clear the local queue, and wipe locally stored application data. |
| FR-16 — Auditability | The UI shall record decisions, transformations, payload metadata, remote outcomes, and blocks. Raw sensitive values shall not be written to persistent audit logs. |



## 8. Privacy modes

| Mode | Policy | Remote behavior |
| --- | --- | --- |
| Strict | Sensitive and Highly Sensitive raw values stay local. Prefer coarse bands and minimal derived features. | Remote only when an approved minimized representation is sufficient; otherwise block. |
| Balanced | Same absolute protection for Highly Sensitive raw values. Sensitive fields may be transformed using approved bands/derivations. | Remote matching can use the canonical minimized schema. |
| Performance | May prefer remote execution for safe, non-sensitive or already-minimized work. It does not relax the Highly Sensitive invariant. | Only allow-listed transformed data can be sent. No raw Highly Sensitive value is ever sent. |


Privacy mode changes policy preferences, not the outbound security boundary. The outbound guard and server schema remain mandatory in all modes.


## 9. Canonical remote payload
The first release uses one canonical POST /api/match schema across the UI, API, worked examples, tests, and documentation. Only fields demonstrably needed for matching are included. Exact income, exact debt, exact savings, identity fields, and exact loan amount are excluded.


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

The example is illustrative. Band boundaries must be documented in application configuration and tested. Do not add region, exact tenure, local risk tier, or other quasi-identifiers unless the matching logic demonstrates a real need. requestId is short-lived, random, and not reused as a cross-session identifier. The browser retains exact values and computes exact results locally.


## 10. Offline behavior
- The PWA shell and local calculation module are cached for offline use.
- Local calculations run without a network connection.
- A remote task may be queued only after a safe minimized payload has passed the client guard.
- Queue entries expire after 15 minutes by default and can be cancelled by the user.
- On reconnect, retry through a foreground connectivity check and the browser online event; Background Sync is an optional enhancement, not a dependency.
- If connectivity is unavailable or a safe payload cannot be created, show a clear queued/blocked state instead of silently falling back to raw transmission.

## 11. Metrics and success criteria

| Metric | Definition / target |
| --- | --- |
| Raw Highly Sensitive fields transmitted | 0 in every privacy mode; any occurrence is a release-blocking defect. |
| Sensitive fields withheld | Count of source sensitive fields omitted entirely from remote payload. |
| Sensitive fields transformed | Count of source sensitive fields represented only by approved derived/bucketed values. |
| Raw sensitive fields transmitted | Count must be 0 for fields prohibited by the selected policy; Highly Sensitive always 0. |
| Payload-size reduction | (baseline serialized profile bytes − actual request bytes) / baseline serialized profile bytes × 100. |
| Sensitive-field reduction | (baseline sensitive source fields − raw sensitive fields sent) / baseline sensitive source fields × 100. Show N/A when denominator is zero. |
| Local computation ratio | local computations / total completed computations × 100. |
| Result agreement | At least 95% agreement with the deterministic demo baseline across the defined synthetic test set. |
| Classifier test accuracy | At least 90% on the labelled synthetic classifier test set; report per-class results as well. |
| Offline local functionality | 100% of registered offline-capable local computations work without network access. |
| Local calculation latency | Target under 300 ms for standard demo profiles. |
| Remote response latency | Target under 1.5 seconds for the mock service under demo conditions. |


Payload-size reduction measures bytes, not information leakage. Field counts are not a measure of information content: a single derived feature can still reveal information. The dashboard must label these metrics accurately and avoid presenting an arbitrary privacy percentage.


## 12. Demo acceptance criteria
1. Enter a synthetic financial profile and show DTI and EMI calculated locally.
1. Show field classification and explain why each computation is local or remote.
1. Inspect the actual POST /api/match request and verify that it contains only the canonical minimized schema.
1. Verify that exact income, debt, savings, identity data, and Highly Sensitive raw values are absent from the request.
1. Attempt a synthetic unsafe payload through the client gateway and show that it is blocked before transmission.
1. Send a separate synthetic adversarial request directly to the server endpoint and show that the server guard returns 422.
1. Disconnect the network and show local calculations still work; show eligible remote work queued or unavailable.
1. Reconnect and demonstrate expiry-aware retry of a minimized request.
1. Show audit events and privacy metrics without exposing raw values in persistent logs.

## 13. Security and trust assumptions
- The browser/device is trusted for the demo while the application is operating normally; the server and network are treated as potentially curious.
- WebCrypto AES-GCM may protect stored data at rest. It does not protect data while the app is unlocked or executing.
- XSS, malicious dependencies, compromised browser extensions, and device compromise can expose in-memory data; use CSP, dependency hygiene, no third-party analytics/CDNs, and HTTPS.
- The network inspector displays this application's outgoing requests, not all browser or extension traffic.
- Pseudonymization and coarse bands reduce exposure but do not guarantee anonymity or prevent all re-identification.

## 14. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Over-collection undermines privacy story | Keep identity/contact fields out of the normal loan flow; use synthetic classifier fixtures. |
| Policy bug routes unsafe work remotely | Unit-test the decision matrix and enforce the outbound allowlist independently. |
| Schema drift between UI and server | Maintain one canonical schema/type and contract tests. |
| Quasi-identifiers enable inference | Use coarse configurable bands and review combined feature risk. |
| Offline queue leaks data or retries stale requests | Queue only guarded minimized payloads; add expiry, cancellation, and retry limits. |
| Demo overclaims privacy | State browser trust assumptions and metric limitations clearly. |



## 15. Delivery plan (48-hour hackathon)
1. Build the financial form, local calculations, classifier, and computation registry.
1. Implement decision engine, transformer, canonical schema, outbound guard, and mock server guard.
1. Connect remote matching and local reconstruction; add the Privacy Control Center.
1. Add PWA/offline queue, audit trail, tests, and demo fixtures.
1. Run negative tests, record the demo flow, and polish explanations and metrics.

## 16. Future scope
- Reusable SDK and configuration templates for healthcare, education, and other domains.
- Federated learning, secure multi-party computation, or homomorphic encryption where justified.
- Formal differential privacy only with a defined query, sensitivity, epsilon budget, and repeated-release accounting.
- More advanced proofs of policy enforcement and signed audit events.

## 17. Final product statement
DataShadow Web demonstrates that a web application can deliver useful remote functionality without sending the user's original sensitive profile. The browser keeps control of personal data, and the server receives only the smallest approved representation required for its task.
