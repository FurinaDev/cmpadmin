# ÇMP Core — Existing Codebase Audit

**Audit Date:** 2026-11-28  
**Audited Revision:** Pre-expansion baseline (`server.ts`, `src/server/*`, `src/domain/*`, `src/components/*`, `src/App.tsx`, `src/lib/api.ts`)  
**Scope:** Full line-by-line inspection of all backend routes, SQLite schema, domain logic, frontend components, security posture, and hosting configuration.

---

## 1. Current Architecture Summary

ÇMP Core is currently a React 19 + Vite 8 + TypeScript + Tailwind CSS v4 + Express 4 + `better-sqlite3` modular monolith running on port 3000.

### Implemented Modules (Verified Against Code)
- **Authentication & Bootstrap (`src/server/routes.ts:240-433`, `src/components/LoginView.tsx`)**: One-time General Artistic Director bootstrap when `users` count is 0, opaque session tokens stored hashed (`SHA-256`) in `user_sessions`, `scrypt` password hashing with per-user 16-byte salt, single-use invitation links (`?invite=<token>`), and rate limiting (`authRateLimit`).
- **4-Level Institutional Governance (`src/domain/governance.ts`, `src/server/db.ts:70-105`)**: Database-enforced `active_unit_coordinators` (`PRIMARY KEY unit_id`, `UNIQUE user_id`), `active_unit_responsibles` (`PRIMARY KEY unit_id`, multi-unit allowed), `unit_office_assignment_history`, 13 delegated permissions, and 5 active + 2 inactive future units.
- **Task Management (`src/components/TasksWorkspace.tsx`, `src/server/routes.ts:923-1217`)**: Kanban (drag-and-drop), table, timeline, and unit-grouped views; checklists and comments; `Europe/Istanbul` overdue checks; workload radar metrics.
- **Secretariat & Executive Board (`src/components/SecretariatWorkspace.tsx`)**: Meetings with agenda-to-task conversion, immutable-history board resolutions (`YK-YYYY-NNN`), executive requests, and GAD approval queue.
- **Ensemble Consensus (Basic) (`src/components/EnsembleWorkspace.tsx`)**: Production timeline, score metadata table with `canAccessScoreAsset` filtering on `GET /ensemble/workspace`, Braille status, rehearsal availability poll.
- **Shared Modules (`src/components/SharedModulesWorkspace.tsx`)**: Announcements, calendar, document metadata registry, 12 non-competitive badges, audit log viewer, and single-endpoint Gemini draft assistant (`/api/ai/assist`).

### Partial Implementations
- **Workspace Switcher (`src/App.tsx:282-308`)**: Only sets `workspaceUnitId` to filter tasks and swap the `OverviewDashboard` heading; does NOT provide per-unit sidebars, module registries, or specialized unit dashboards.
- **Ensemble Score Library (`src/server/db.ts:267-284`)**: Metadata-only records without real file upload/storage/download authorization or score annotations.
- **Projects & Events (`src/server/db.ts:117-118`)**: Stored only as plain-text `project_name` and `event_name` columns on `tasks` instead of first-class relational entities.
- **CMP Intelligence (`src/server/routes.ts:2018-2100`)**: Single hardcoded Gemini call with no provider abstraction, only 6 personas, and passing `temperature: 0.3` to `gemini-4-hydrogen`.

### Missing Capabilities
- Distinct dashboards, sidebars, and module packages for each of the 5 coordination units.
- **CMP Connect** internal messaging system (organization channels, unit channels, project/event/ensemble channels, 1:1 & group DMs, threads, reactions, pins, attachments, message-to-task/calendar/agenda actions).
- Independent **Projects** (Gantt/milestones/funding/budget/evidence), **Events** (Run of Show, technical rider, accessibility checklist), and **Surveys** (builder, anonymous/identified responses, CSV export) modules.
- **Mail Center** for unit mailboxes (`sekreterya@`, `iletisim@`, `ik@`, `sanat@`, `etkinlik@`, `proje@cagdasmuzik.com`) with internal assignment, notes, email-to-task, and external send approval.
- URL-based routing and code-split lazy loading (`App.tsx` relies purely on local `activeTab` state).
- Login features: Remember Me, Forgot Password, mobile-first above-the-fold layout.
- Backend HTTP integration & authorization test suite (only 14 pure unit tests exist in `src/domain/domain.test.ts`).

---

## 2. Prioritized Findings (P0 – P3)

### P0 — Critical Security & Data-Integrity Defects

| ID | Location | Finding | Impact | Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **P0-01** | `src/server/routes.ts:1220-1249` | `GET /api/meetings` returns all `executive_board` and private `unit` meetings to every authenticated user. | Confidentiality breach of Executive Board minutes and unit meetings. | Enforce record-level read/write policy per `meeting_type` and `unit_id`. |
| **P0-02** | `src/server/routes.ts:1306-1336` | `GET /api/resolutions` returns all Executive Board decisions without checking `canAccessExecutiveBoard` or authorized role. | Regular members, ensemble-only users, and external collaborators can read confidential board resolutions. | Restrict `/api/resolutions` to GAD, SG, and authorized Advisory Board / responsible unit scope. |
| **P0-03** | `src/server/routes.ts:1472-1499` | `GET /api/approvals` exposes all strategic budget & program approval items to all authenticated users. | Unauthorized exposure of budgets and executive review notes. | Scope approvals to GAD/SG, requesting user, or unit coordinator of the target unit. |
| **P0-04** | `src/server/routes.ts:1533-1589` | `GET /api/announcements` ignores `audience_type` & `unit_id`; `POST /api/announcements` allows ANY user to publish pinned organization-wide notices. | Restricted notices leak; unauthorized users can spoof official institutional announcements. | Filter reads by audience/membership; gate publishing to GAD/SG, Unit Coordinators, or delegated `publish_announcements`. |
| **P0-05** | `src/server/routes.ts:1603-1631` | `GET /api/calendar` only hides `executive` scope; leaks `unit`, `ensemble`, and `personal` entries across boundaries. | Cross-unit and personal schedule leakage. | Filter calendar rows by `scope`, `unit_id` membership, ensemble assignment, and `creator_id`. |
| **P0-06** | `src/server/routes.ts:1660-1712` | `GET /api/documents` only hides `executive`; leaks `unit` and `ensemble` documents (including confidential HR/budget files). `POST /api/documents` lacks access-level authorization. | Cross-unit confidential document exposure and unauthorized uploads. | Enforce `canAccessDocument` on read/download and `canUploadDocument` on write. |
| **P0-07** | `src/server/routes.ts:923-1217` | Task read/write/comment/checklist endpoints do not verify unit membership or role boundaries. | `ensemble_only` or unrelated members can view/mutate tasks in confidential units (HR, Projects). | Enforce `canAccessTask` and `canMutateTask` on all task routes. |
| **P0-08** | `src/server/routes.ts:1780-1953` | `GET /api/ensemble/workspace` leaks all productions, rehearsals, and `allAssignments` to unassigned users; `POST /ensemble/scores` and `PATCH /ensemble/scores/:id/status` have ZERO authorization checks! | Any authenticated user can view ensemble rosters, upload scores, or approve/supersede official parts. | Gate workspace by production assignment/GAD/Artistic Coord; restrict score mutations strictly to authorized ensemble/artistic roles. |
| **P0-09** | `src/server/routes.ts:1971-1999` | `GET /api/search` returns unfiltered `tasks`, `announcements`, and `unit` `documents`. | Restricted titles and metadata leak via search API. | Apply identical record-level authorization filters inside `/api/search`. |
| **P0-10** | `src/server/routes.ts:2018-2100` | `POST /api/ai/assist` feeds all open tasks across all units into the LLM prompt regardless of caller permissions, and passes unsupported `temperature` to `gemini-4-hydrogen`. | Cross-unit data exfiltration via AI assistant; API incompatibility with Gemini 4 series. | Filter all AI context through caller's authorization policy; remove `temperature`; build modular Orchestrator. |
| **P0-11** | `src/server/routes.ts:520-523, 439-517` | `GET /api/users` returns full directory with emails/skills to all users; `GET /api/dashboard/overview` exposes executive KPIs, audit logs, and resolutions to non-executives. | PII & executive telemetry leakage. | Scope user directory fields and overview payload by role & unit memberships. |
| **P0-12** | `src/lib/api.ts:1-30`, `src/server/routes.ts:86-92` | Session token persisted in `window.sessionStorage` (accessible to JS/XSS); cookie mutations lack CSRF origin/header verification. | Token theft on XSS; CSRF exposure on cookie-authenticated mutations. | Remove `sessionStorage` persistence; harden `HttpOnly` cookies (iframe-safe `SameSite=None; Secure; Partitioned` on HTTPS, `SameSite=Lax` on local HTTP) + require CSRF header/origin check on mutations. |
| **P0-13** | `server.ts:14` | Hardcoded `PORT = 3000` ignores `process.env.PORT`. | Fails on Hostinger / Cloud Run environments assigning dynamic ports. | Use `Number(process.env.PORT) || 3000`. |

### P1 — Core Architectural & Functional Deficiencies
- **P1-01**: Monolithic `src/server/routes.ts` (2,104 lines) and `src/server/db.ts` (924 lines) with SQLite-specific DDL and no versioned migration table or MariaDB/MySQL adapter abstraction.
- **P1-02**: Absence of real **Unit Workspace Architecture** (dynamic module registry, distinct sidebars, specialized dashboards for all 5 units).
- **P1-03**: Absence of **CMP Connect** internal messaging architecture (channels, DMs, threads, attachments, message-to-task conversion, Hostinger-compatible polling + realtime adapter).
- **P1-04**: Absence of genuine file upload/download for Ensemble Consensus scores and institutional documents.
- **P1-05**: Missing independent **Projects**, **Events**, **Surveys**, and **Mail Center** relational modules.
- **P1-06**: No backend HTTP integration/authorization test suite.

### P2 — Important UX & Product Deficiencies
- **P2-01**: `LoginView.tsx` places the large visual artwork column above the authentication form on mobile viewports, pushing the sign-in controls below the fold.
- **P2-02**: Missing `Remember Me` and `Forgot Password` flows on the login screen.
- **P2-03**: No URL-based routing (`history.pushState` / deep links) and no `React.lazy` code splitting for large workspaces.
- **P2-04**: Single generic `OverviewDashboard` does not tailor widgets for Unit Coordinator, Unit Responsible (delegated permissions), Unit Member, Ensemble Member, or Advisory Board Member.

### P3 — Advanced Enhancements
- **P3-01**: Pluggable multi-provider AI architecture (Gemini, Anthropic, OpenAI adapters) with 10 institutional personas and explicit source citations.
- **P3-02**: Hostinger Mail API / IMAP-SMTP integration adapter and future Google Workspace OAuth/Calendar/Drive/Chat/Meet readiness layer.
- **P3-03**: Realtime transport adapter (HTTP polling baseline, Ably/Pusher drop-in ready).

---

## 3. Recommended Refactoring Sequence
1. **Immediate (Phase 1)**: Fix all 13 P0 security, authorization, CSRF/session, and `PORT` findings; introduce versioned migrations and modular route/policy architecture; prove enforcement with automated HTTP integration tests (`src/server/security.test.ts`).
2. **Next (Phases 2–3)**: Redesign mobile-first LoginView, introduce URL routing + lazy loading, implement Dynamic Unit Module Registry, 5 specialized Unit Workspaces, and Role-Based Dashboards.
3. **Next (Phases 4–6)**: Ship CMP Connect (channels, DMs, reactions, pins, threads, attachments, contextual actions), Ensemble file uploads/downloads/annotations, and real Projects/Events/Surveys modules.
4. **Final (Phases 7–9)**: Mail Center, CMP Intelligence multi-agent Orchestrator, complete documentation suite, and desktop/tablet/mobile browser verification.
