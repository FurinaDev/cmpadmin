# AGENTS.md — CMP OS (ÇMP Core) Multi-Agent Engineering Constitution (`v4.0.0`)

This document governs all AI coding agents, orchestrators, and contributors working on **CMP OS / ÇMP Core** (*Çağdaş Müzik Platformu Institutional & Venture Operating System*, `https://app.cagdasmuzik.com`).

## 1. Non-Negotiable Architecture & Stack Rules
- **Evolve, Do Not Rewrite**: Preserve the existing modular monolith stack (React 19, Vite 8, TypeScript, Tailwind CSS v4, Express 4, `mysql2/promise` production Hostinger MySQL + `better-sqlite3` local dev/test, `@google/genai`, Lucide React, Recharts, Motion, `qrcode`).
- **Strict Production Database Contract**: Production (`NODE_ENV=production`) MUST use `DB_DIALECT=mysql` (`mysql2/promise`, `InnoDB`, `utf8mb4_unicode_ci`). Silent fallback to SQLite in production is strictly forbidden (`src/server/database/config.ts`). Never apply migrations to production databases without backup and explicit approval.
- **Single Source of Truth for Authorization**: Every route MUST enforce record-level access via `src/domain/authorization.ts`, `src/domain/governance.ts`, and `src/domain/boardVoting.ts`. Never rely on frontend hiding alone.
- **Organizational & Multi-Entity Governance Invariants**:
  - **Multi-Entity Boundary Isolation**: Shared user identity (`entity_memberships`), strictly isolated operational/financial records across CMP, Parantez Derneği (`pre_incorporation`), and Ventures (SanatSahnede, OyuneKipman.com, dynamic ventures).
  - **Cross-Counsel Legal Isolation**: `parantez_legal` and `cmp_legal` workspaces must strictly isolate legal counsel access (`403`) with full `audit_logs`.
  - **Advisory Board Isolation**: `advisory_board` must never access internal unit operations, Executive Board workspaces, Unified Approvals, Finance, HR Capacity/Risk, Impact Reports, Artistic Pipeline, Parantez, Ventures, or Legal workspaces (`403`).
  - **GAD Visibility ≠ Default Approval / Veto**: General Artistic Director has broad institutional visibility without automatic veto or default override on unit/communications approvals.
  - **Non-Coordinator Executive Board Members & Configurable Voting**: Appointed EB members retain full authorized EB access; never hardcode quorum/majority/tie-break rules (`409` if unconfigured).
- **No Fabricated People, Fake Metrics, Volunteer Rankings, or Fake Integrations**: Never seed fake Turkish staff names, fake KPIs, fake `0%` capacity (return `null` / `"Veri yetersiz"` when capacity is 0), volunteer performance rankings, fake ISO badges, or claim Google OAuth, Hostinger Mail, Hostinger Cron, Canva/Meta/Mobilet, or live MySQL verification succeeded when environment credentials are absent.
- **Language & Tone**: All user-facing UI copy must be formal, natural institutional Turkish (`lang="tr"`).

## 2. Multi-Agent Role Boundaries
| Agent | Scope | Primary Files |
|---|---|---|
| **Architecture & Security Agent** | AuthN/AuthZ, multi-entity & legal RBAC, CSRF, session cookies, AES-256-GCM mailbox secrets, env audit, audit logs | `src/domain/authorization.ts`, `src/server/config/envAudit.ts`, `src/server/middleware/auth.ts`, `src/server/security.test.ts` |
| **Database & Migrations Agent** | `mysql2/promise` pool, strict config, MySQL & SQLite `001`–`014` migrations, backup/restore drill, SQLite→MySQL transfer | `src/server/database/config.ts`, `src/server/database/client.ts`, `src/server/database/mysqlMigrations.ts`, `src/server/database/migrations.ts`, `scripts/migrate.ts`, `scripts/db-backup.ts`, `scripts/verify-mysql-prod.ts` |
| **Multi-Entity, Ventures, Legal & SG Desk Agent** | Parantez Derneği, Ventures + 9-block BMC, scoped Legal Counsel, Quick Capture, SG Command Desk, Unit Capacity & Operational Risk, Technical Rider, Delegated Mailboxes | `src/domain/capacityRisk.ts`, `src/domain/quickCapture.ts`, `src/server/routes/v4EcosystemRoutes.ts`, `src/components/ParantezWorkspace.tsx`, `src/components/VenturesWorkspace.tsx`, `src/components/LegalCounselWorkspace.tsx`, `src/components/SgCommandDeskWorkspace.tsx`, `src/components/QuickCaptureBar.tsx`, `src/components/UnitCapacityRiskPanel.tsx`, `src/components/DelegatedMailboxPanel.tsx`, `src/components/VisualOrgMap.tsx` |
| **Executive Board & Approvals Agent** | EB agendas, minutes, configurable voting policy, `tasks.resolution_id`, non-destructive Unified Approval Center | `src/domain/boardVoting.ts`, `src/server/routes/boardVotingRoutes.ts`, `src/server/routes/secretariatRoutes.ts`, `src/server/routes/unifiedApprovalsRoutes.ts` |
| **Unit, Expansion & Calendar Agent** | 4-level hierarchy, shared & unit calendars, universal search, institutional memory, finance/budget, HR capacity, impact reports, artistic pipeline | `src/domain/moduleRegistry.ts`, `src/server/routes/stage10ExpansionRoutes.ts`, `src/server/routes/sharedRoutes.ts`, `src/server/routes/organizationRoutes.ts` |
| **Automation & Integrations Agent** | 10 canonical rules, deduped notifications & quiet hours (`Europe/Istanbul`), Cron health, Google OAuth & bidirectional sync, External Integrations Registry | `src/domain/notificationPolicy.ts`, `src/server/automation/engine.ts`, `src/server/integrations/googleOAuth.ts`, `src/server/integrations/googleWorkspace.ts`, `scripts/cron-runner.ts` |
| **CMP Intelligence Agent** | Pluggable AI orchestrator, live RBAC quick-brief, Quick Capture parser, clickable citations (`[KB-id]`), draft-only safety | `src/server/ai/orchestrator.ts`, `src/server/routes/sharedRoutes.ts`, `src/server/routes/v4EcosystemRoutes.ts` |

## 3. Mandatory Verification Gate Before Completing Any Change
1. Run `npm test` — all domain (`domain.test.ts`, `v4-domain.test.ts`), database & MySQL parity (`database.test.ts`, `mysql-compat.test.ts`), HTTP security/RBAC (`security.test.ts`), Stage 9E–12 E2E (`e2e-workflows.test.ts`), and `v4.0.0` ecosystem (`v4-ecosystem.test.ts`) tests must pass (track optional live MySQL test honestly when `TEST_MYSQL_URL` is absent).
2. Run `npm run build` and `npm run lint` — zero TypeScript or bundler errors.
3. Verify in headless Chromium across Desktop (`1440×900`) and Mobile (`390×844`) across affected roles with zero console/page errors and zero horizontal overflow.
4. Keep `README.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`, `AGENTS.md`, and `GEMINI.md` strictly synchronized with verified reality.
