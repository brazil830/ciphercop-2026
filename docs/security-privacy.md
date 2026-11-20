# Security, Privacy and Human Oversight

## 1. Security objectives

Protect incident data, footage, user accounts, operational actions and audit records. Enforce safeguards in backend services; frontend-only restrictions are insufficient.

## 2. Role-based access control

| Action | Operator | Field officer | Supervisor | Admin |
|---|---:|---:|---:|---:|
| View control-room incidents | Yes | Assigned/relevant only | Yes | Configurable |
| Create incident from report | Yes | Submit report only | Yes | Configurable |
| Correct incident location | Yes, audited | No | Yes | Configurable |
| Initiate simulated dispatch | Yes | No | Yes | Configurable |
| View assigned report | Yes | Yes | Yes | Configurable |
| Decide sensitive approval | No | No | Yes | No by default |
| Review audit log | Limited | No | Yes | Yes |
| Manage users/configuration | No | No | No | Yes |

The precise access policy must be confirmed by the deploying organisation. Apply least privilege and deny by default.

## 3. Human control

- A human operator reviews incident details and initiates dispatch.
- The system provides suggestions, not enforcement decisions.
- A model result must never automatically identify a suspect, declare guilt or trigger enforcement.
- Operators must be able to see source, timestamp, uncertainty and processing status.
- Failed or ambiguous inputs must not be silently converted into confident outputs.

## 4. Facial-recognition boundary (P2 only)

The PRD restricts face recognition to crime scenes, against an authorised watchlist, after supervisor approval.

Mandatory technical controls if the feature is ever enabled:
1. Feature flag disabled by default.
2. Backend verifies incident scenario is exactly `crime_scene`.
3. Backend verifies an approved, unexpired supervisor approval for the specific action.
4. Backend verifies user permission and authorised watchlist scope.
5. No face-identification pipeline is called for crowd or protest footage.
6. No face matching is used to identify people in public tips or general CCTV feeds.
7. Results are presented only as potential leads for human verification.
8. Every request, approval, execution and result access is audited.
9. Biometric inputs and outputs receive separate restricted storage and retention controls.
10. Provide a kill switch and test that disables the capability.

Do not build face recognition into the P0/P1 path. Do not use scraped or unauthorised watchlist data. Do not treat a similarity score as proof of identity.

## 5. Authentication and application security

- Use a trusted authentication mechanism.
- Enforce authorisation on every protected API and WebSocket subscription.
- Validate all input fields and uploaded file types/sizes.
- Store secrets in environment/secret management, never source control.
- Use TLS in deployed environments.
- Restrict CORS to the dashboard origin.
- Apply rate limits to authentication, ingestion and expensive analysis endpoints.
- Prevent path traversal and arbitrary file access.
- Validate RTSP/RTMP source configuration to reduce SSRF risk; allow only configured sources.
- Keep model and media processing isolated from API request handling.
- Use parameterised SQL and migration-managed schema changes.
- Do not log passwords, tokens, stream credentials, raw biometric templates or unnecessary personal data.

## 6. Media and personal-data handling

- Store media outside public web roots.
- Use access-controlled references rather than public URLs.
- Limit who can view or export footage.
- Avoid retaining full-resolution footage longer than an approved policy requires.
- Use derived observations where they meet the product need instead of copying footage into reports.
- Encrypt storage and transport in deployed environments.
- Record access to sensitive media.
- Define deletion and backup expiry behaviour before real deployment.

The PRD explicitly leaves footage and match-data retention undecided. This document does not assign a retention period.

## 7. Audit requirements

Audit at minimum:
- incident creation and classification changes;
- location correction;
- dispatch request, start, completion, failure and cancellation;
- report creation and sharing;
- approval request and decision;
- any P2 face-match request, execution and result access;
- denied access to sensitive operations.

Each record should contain actor, action, target, result, timestamp and correlation ID. Store minimal metadata. Restrict updates/deletes and consider tamper-evident export.

## 8. Operational safety

- Demo dispatch is simulation-only unless an approved physical drone integration is explicitly configured.
- A real drone requires separate aviation, site, safety, operator and organisational approvals.
- Do not present simulated telemetry as real aircraft telemetry.
- Do not use this application as the sole basis for emergency response.
- Provide a visible stop/cancel mechanism for the simulation.
- If the system loses database connectivity, fail closed for dispatch and approval actions.

## 9. Privacy and legal review

The source PRD raises concerns about facial-recognition accuracy and the Indian legal context. Before processing real footage or biometric information, the responsible organisation must obtain appropriate legal, privacy, security and operational review. This document is not a determination that a particular deployment or use is lawful.

## 10. Security acceptance checklist

- [ ] Unauthenticated API calls are rejected.
- [ ] Field officers cannot initiate dispatch.
- [ ] Operators cannot approve their own restricted face-match request.
- [ ] Crowd/protest scenario cannot invoke face matching, even by direct API call.
- [ ] Face matching remains disabled by default.
- [ ] Invalid or ambiguous location blocks dispatch.
- [ ] Media URLs and credentials are not exposed to the browser.
- [ ] Audit records are written for successful and denied sensitive actions.
- [ ] WebSocket subscriptions enforce the same access policy as REST.
- [ ] Secrets and sensitive media are absent from application logs.
