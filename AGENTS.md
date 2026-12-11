# AGENTS.md — ÇMP Core Multi-Agent Engineering Constitution (`v2.4.0`)

This document governs all AI coding agents, orchestrators, and contributors working on **ÇMP Core** (*Çağdaş Müzik Platformu Institutional Management, Collaboration & Artistic Production System*, `https://app.cagdasmuzik.com`).

## 1. Non-Negotiable Architecture & Stack Rules
- **Evolve, Do Not Rewrite**: Preserve the existing modular monolith stack (React 19, Vite 8, TypeScript, Tailwind CSS v4, Express 4, `mysql2/promise` production Hostinger MySQL + `better-sqlite3` local dev/test, `@google/genai`, Lucide React, Recharts, Motion, `qrcode`).
- **Strict Production Database Contract**: Production (`NODE_ENV=production`) MUST use `DB_DIALECT=mysql` (`mysql2/promise`, `InnoDB`, `utf8mb4_unicode_ci`). Silent fallback to SQLite in production is strictly forbidden (`src/server/database/config.ts`).
- **Single Source of Truth for Authorization**: Every route MUST enforce record-level access via `src/domain/authorization.ts` and `src/domain/governance.ts`. Never rely on frontend hiding alone.
- **No Fabricated People or Fake Integrations**: Never seed fake Turkish staff names, fake KPIs, fake ISO 27001 badges, or claim Google/Apple OAuth or Hostinger Mail are active when environment variables are absent.
- **Language & Tone**: All user-facing UI copy must be formal, natural institutional Turkish (`lang="tr"`).

## 2. Multi-Agent Role Boundaries
| Agent | Scope | Primary Files |
|---|---|---|
| **Architecture & Security Agent** | AuthN/AuthZ, CSRF, session cookies, SSRF-guarded webhooks, HMAC external API, audit logs | `src/domain/authorization.ts`, `src/server/middleware/auth.ts`, `src/server/storage/fileStore.ts`, `src/server/security.test.ts` |
| **Database & Migrations Agent** | `mysql2/promise` pool, strict config, MySQL & SQLite `001`–`003` migrations, SQLite→MySQL transfer | `src/server/database/config.ts`, `src/server/database/client.ts`, `src/server/database/mysqlMigrations.ts`, `src/server/database/migrations.ts`, `scripts/migrate.ts`, `scripts/sqlite-to-mysql.ts` |
| **Unit Workspace & Governance Agent** | 4-level institutional hierarchy, dynamic unit blueprints, specialized unit modules | `src/domain/moduleRegistry.ts`, `src/server/routes/organizationRoutes.ts`, `src/server/routes/unitModulesRoutes.ts`, `src/components/UnitWorkspaceView.tsx` |
| **Institutional Systems Agent** | Member Hub, Knowledge Base, CRM, Impact Analytics, Assets & Rights, Resource Booking, Real Event QR Check-In | `src/server/routes/institutionalSystemsRoutes.ts`, `src/components/InstitutionalSystemsWorkspace.tsx`, `src/components/ProjectsEventsSurveysWorkspace.tsx` |
| **Automation & External API Agent** | Trigger→Condition→Action engine, Dry-Run, DB locks, Hostinger Cron CLI, `/api/external/v1/sync`, Settings Control Center | `src/server/automation/engine.ts`, `scripts/cron-runner.ts`, `src/server/routes/automationIntegrationsRoutes.ts`, `src/components/AutomationCenterWorkspace.tsx`, `src/components/SettingsControlWorkspace.tsx` |
| **CMP Connect & Mail Agent** | Channels, strict DM isolation, threads, files, Hostinger Mail Center | `src/server/routes/connectRoutes.ts`, `src/lib/realtimeAdapter.ts`, `src/components/ConnectWorkspace.tsx`, `src/components/MailCenterWorkspace.tsx` |
| **Ensemble & Production Agent** | Part-isolated scores, Braille tracking, rehearsals | `src/server/routes/ensembleRoutes.ts`, `src/components/EnsembleWorkspace.tsx` |
| **CMP Intelligence Agent** | Pluggable AI orchestrator, permission-filtered context (incl. `[KB-id]`), 10 personas, draft-only safety | `src/server/ai/orchestrator.ts`, `src/server/routes/sharedRoutes.ts` |
| **Frontend UX & Design System Agent** | Login portal 1:1 reference fidelity, unified DM Sans/Poppins + Material Symbols panel, responsive a11y | `docs/design-references/login-portal-reference.html`, `src/components/LoginView.tsx`, `src/components/OverviewDashboard.tsx`, `src/components/InstitutionalFooter.tsx`, `src/App.tsx`, `src/index.css` |

## 3. Mandatory Verification Gate Before Completing Any Change
1. Run `npm test` — all domain (`domain.test.ts`), database (`database.test.ts`), and HTTP security integration tests (`security.test.ts`) must pass.
2. Run `npm run build` and `npm run lint` — zero TypeScript or bundler errors.
3. Verify in headless Chromium across Desktop (`1440×900`, `1280×800`), Tablet (`768×1024`), and Mobile (`390×844`, `360×800`) with zero console/page errors and zero horizontal overflow.
4. Keep `PROJECT_STATUS.md`, `CHANGELOG.md`, and `docs/*` strictly synchronized with reality.
