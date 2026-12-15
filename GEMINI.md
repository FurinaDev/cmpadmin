# GEMINI.md — Project Guidance for Gemini Agents (`v4.1.0`)

Refer to `AGENTS.md`, `PROJECT_STATUS.md`, `docs/ARCHITECTURE_V4_AUDIT.md`, `docs/HOSTINGER_DEPLOYMENT.md`, `docs/DATABASE_MIGRATION.md`, and `docs/SECURITY_AUDIT.md` before modifying code.

## Gemini Integration & Safety Contract
- The CMP Intelligence Orchestrator (`src/server/ai/orchestrator.ts`), Quick Capture analyzer (`src/server/routes/v4EcosystemRoutes.ts`), and non-blocking Instant Quick Capture & SG Operational Reports (`src/server/routes/v41OperationsRoutes.ts`) use `@google/genai` with `gemini-4-hydrogen` and the required `'User-Agent': 'aistudio-build'` header.
- Never pass deprecated `temperature`, `topP`, or `topK` sampling parameters to Gemini 4 models.
- Never expose `GEMINI_API_KEY`, OAuth secrets, or mailbox passwords to the browser or build UI forms for entering AI API keys.
- All AI context retrieval must filter records through `src/domain/authorization.ts` for the requesting user's `AuthzContext` (including scoped Knowledge Base articles cited as `[KB-id]`), attach clickable source links, and enforce **draft-only / user-confirmed** output (never auto-sending emails, publishing announcements, or mutating governance state without explicit user confirmation).

## Database, Governance & Verification Checklist
- Respect strict MySQL production resolution (`src/server/database/config.ts`); never fall back to SQLite when `NODE_ENV=production`.
- Maintain 1:1 SQLite/MySQL migration parity (`001`–`015`) and never claim live MySQL validation succeeded unless `TEST_MYSQL_URL` was actually tested.
- Preserve strict RBAC invariants: Multi-Entity isolation (Parantez, Ventures — explicit revocable SG grants only, `founder` role guard `403`), entity-first Legal landing (`/legal`, never Artist Portal) & cross-counsel Legal isolation (`parantez_legal` vs `cmp_legal`, `403`), action-based unit RBAC (`canPerformUnitAction`), Advisory Board isolation (`403`), Founder-only mailbox delegation, GAD visibility ≠ default approval/veto, configurable voting policy (`409` if unconfigured), and honest `null` (`"Veri yetersiz"`) capacity when member weekly hours are unset.
- Run `npm test` (`112` passing + `1` optional live MySQL test when `TEST_MYSQL_URL` is absent), `npm run build`, and `npm run lint`.
- Confirm clean start without fabricated staff data, fake KPIs, fake activity percentages, fake capacity percentages, volunteer rankings, fake ISO badges, or leaked secrets.
