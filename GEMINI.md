# GEMINI.md — Project Guidance for Gemini Agents (`v2.4.0`)

Refer to `AGENTS.md`, `docs/HOSTINGER_DEPLOYMENT.md`, `docs/DATABASE_MIGRATION.md`, and `docs/SECURITY_AUDIT.md` before modifying code.

## Gemini Integration & Safety Contract
- The CMP Intelligence Orchestrator (`src/server/ai/orchestrator.ts`) uses `@google/genai` with `gemini-4-hydrogen` and the required `'User-Agent': 'aistudio-build'` header.
- Never pass deprecated `temperature`, `topP`, or `topK` sampling parameters to Gemini 4 models.
- Never expose `GEMINI_API_KEY` to the browser or build UI forms for entering API keys.
- All AI context retrieval must filter records through `src/domain/authorization.ts` for the requesting user's `AuthzContext` (including scoped Knowledge Base articles cited as `[KB-id]`), attach structured source citations, and enforce **draft-only** output (never auto-sending emails, publishing announcements, or mutating governance state).

## Database & Verification Checklist
- Respect strict MySQL production resolution (`src/server/database/config.ts`); never fall back to SQLite when `NODE_ENV=production`.
- Run `npm test` (38 tests: `domain.test.ts` + `database.test.ts` + `security.test.ts`).
- Run `npm run build` and `npm run lint`.
- Confirm clean start without fabricated staff data, fake KPIs, fake ISO badges, or leaked secrets.
