# ÇMP Core — Security & Authorization Audit

**Classification:** Priority Zero (P0) Security Baseline  
**Enforcement Principle:** Every read, write, download, search, and AI retrieval operation is authorized server-side against verified database memberships and effective permissions.

---

## 1. Threat Model & Trust Boundaries

1. **Untrusted Entry Points**: All `/api/*` REST endpoints, query strings, file uploads (base64/binary payloads), URL parameters, invitation tokens, password reset tokens, and external email/document text passed to CMP Intelligence.
2. **Session & CSRF Boundary**:
   - Sessions use 32-byte cryptographically random opaque tokens stored only as `SHA-256` hashes in `user_sessions`.
   - Browser clients authenticate via `HttpOnly` cookies (never persisted in `localStorage` or `sessionStorage`). In HTTPS/cross-site iframe environments cookies use `SameSite=None; Secure; Partitioned`; on plain HTTP localhost they use `SameSite=Lax`.
   - All cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) require either a valid `X-Requested-With: XMLHttpRequest` custom header or a verified same-origin `Origin` header matching `X-Forwarded-Host` / `Host`.
3. **File Storage Confinement**:
   - Uploaded score parts, documents, and chat attachments are stored outside `public/` under `data/uploads/` with randomized UUID storage keys.
   - File resolution enforces `path.resolve` + strict `baseDir + path.sep` prefix verification to eliminate path traversal.
   - Files are NEVER served via `express.static`; every download passes through an authenticated, record-authorized route.
4. **Untrusted Content & Prompt Injection Defense**:
   - Emails, uploaded documents, and chat messages supplied as context to CMP Intelligence are enclosed in explicit untrusted-data delimiters; the orchestrator enforces draft-only output and forbids automated external sends or state mutations without human approval.

---

## 2. Endpoint-by-Endpoint Authorization Matrix (Post-Hardening)

| Endpoint Group | Allowed Actors & Record-Level Isolation |
| :--- | :--- |
| `GET /api/dashboard/overview` | Role-scoped payload: GAD & SG receive full cross-unit overview, resolutions, and audit summary. Unit members/coordinators receive only units they belong to, their accessible tasks, and audience-filtered announcements. `ensemble_only` receives ensemble summary only (no executive audit/resolutions). |
| `GET /api/users` | GAD, SG, HR unit members, and Unit Coordinators receive operational roster. `ensemble_only` and `external_collaborator` receive minimal display roster (`id`, `fullName`, `title`, `globalRole`—emails redacted except own). |
| `GET /api/tasks`, `GET/PATCH/DELETE /api/tasks/:id` | GAD & SG: all tasks. Unit Coordinator/Responsible/Member: tasks in their units, cross-unit tasks they are assigned/created, or general organization tasks (`unit_id IS NULL` for non-ensemble staff). `ensemble_only`: only tasks directly assigned to or created by them. |
| `GET/POST/PATCH /api/meetings` | `executive_board`: strictly GAD, SG, and Advisory Board (read-only unless GAD/SG). `unit`: members of `unit_id` + GAD/SG. `ensemble`: assigned ensemble members + Artistic Coord + GAD/SG. |
| `GET/POST/PATCH /api/resolutions` | Read: GAD, SG, Advisory Board, and Unit Coordinators ONLY for resolutions assigned to their unit. Write: strictly GAD & SG. Immutable text preserved in `revision_history_json`. |
| `GET/POST/PATCH /api/approvals` | Read: GAD/SG (all), Unit Coordinator (own unit), Requester (own requests). Decision (`PATCH`): strictly GAD. |
| `GET/POST /api/announcements` | Read: filtered by `audience_type` (`organization` excludes `external_collaborator` unless explicitly open; `executive_board` strictly GAD/SG; `unit` strictly unit members + GAD/SG; `ensemble` strictly ensemble members + Artistic/GAD/SG). Publish: GAD/SG, Unit Coordinator for own unit, or Responsible with `publish_announcements`. |
| `GET/POST /api/calendar` | Filtered by `scope`: `executive` (GAD/SG), `unit` (unit members + GAD/SG), `ensemble` (ensemble members + Artistic/GAD/SG), `personal` (creator only), `organization` (all active internal staff). |
| `GET/POST /api/documents`, `GET /api/documents/:id/download` | Filtered by `access_level`: `executive` (GAD/SG), `hr_confidential` (GAD/SG/HR Coordinator & authorized HR members), `unit` (unit members + GAD/SG), `ensemble` (ensemble members + Artistic/GAD/SG), `organization` (internal staff). |
| `GET /api/ensemble/workspace`, `POST/PATCH /api/ensemble/scores`, `GET /api/ensemble/scores/:id/download` | Workspace scoped to productions the caller is assigned to (or GAD / Artistic Coordinator / SG overview). `assignments` never leak to unassigned users. Score files and metadata enforce `canAccessScoreAsset`: Performers can download ONLY their assigned instrument part, program notes, and audio refs—NEVER another instrument's part or `full_score`. Score approval/status mutations restricted to GAD, Artistic Coordinator, Conductor, or Librarian. |
| `GET/POST /api/connect/*` | Organization channels restricted to internal staff (excludes `external_collaborator` & `ensemble_only` unless explicitly added). Unit channels strictly restricted to unit members + GAD/SG (audited). Project/Event/Ensemble channels restricted to authorized members. Direct & Group messages strictly restricted to `conversation_participants` (administrative roles do NOT silently bypass participant isolation). |
| `GET/POST/PATCH /api/hr/*` | Confidential applicant records and evaluations strictly restricted to GAD, SG, and active HR Coordination Unit (`insan-kaynaklari`) members. |
| `GET/POST /api/mail/*` | Unit mailboxes strictly restricted to members of the owning unit (and GAD/SG for `sekreterya@`). Outgoing external send requires explicit coordinator/executive approval. |
| `GET /api/search` | Applies the exact same per-domain authorization predicates across tasks, units, resolutions, documents, announcements, projects, events, and CMP Connect messages. |
| `GET /api/timeline` | Requires internal user (`external_collaborator` receives `403`). Aggregates projects, tasks, events, and artistic open calls filtered by `canAccessUnitWorkspace` and `canAccessTask`. Never includes `hr_applications` applicant PII (only aggregate stage counts for `canAccessHrRecords` callers). |
| `PATCH /api/users/:id`, `PATCH /api/users/:id/status`, `POST /api/users/:id/force-password-reset`, `POST /api/users/:id/revoke-sessions` | Enforces `canManageTargetUser`: restricted to GAD, SG, active HR Coordinator, and active HR Responsible. Non-GAD actors are blocked (`403`) from modifying GAD or SG accounts; self-freeze/self-archive is denied (`403`). `freeze`/`archive`/`revoke-sessions` purge `user_sessions`; `archive` also terminates coordinator/responsible offices, memberships, and channel memberships atomically and writes `audit_logs`. |
| `POST /api/ai/assist` | Context retrieval runs exclusively through the caller's authorized read queries. Never retrieves HR confidential records, private DMs, or unassigned score parts for unauthorized callers. |

---

## 3. Automated Security Verification

All P0 rules above are verified via automated HTTP integration tests in `src/server/security.test.ts`, executed via `npm test`.
