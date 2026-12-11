# CLAUDE.md — Claude / Agentic Engineering Notes (`v2.4.0`)

ÇMP Core (`https://app.cagdasmuzik.com`) follows the multi-agent engineering constitution in `AGENTS.md`.

## Key Engineering Rules
1. **Evolve the Modular Monolith**: Do not rewrite the React 19 + Express 4 + TypeScript stack.
2. **Database Parity**: Keep SQLite (`src/server/database/migrations.ts`) and Hostinger MySQL (`src/server/database/mysqlMigrations.ts`) schemas strictly synchronized across versions `001`–`003`.
3. **Zero Fabricated Data**: Seed only canonical organizational units, badges, Connect channels, automation rules, and governance/accessibility guides. Never seed fake staff, events, finances, or mail.
4. **Honest Integrations**: Surface unconfigured Google/Apple OAuth, Hostinger Mail, Gemini API, and `CRON_SECRET` states transparently.
5. **Verification Gate**: Always pass `npm test`, `npm run build`, `npm run lint`, and headless Chromium multi-viewport verification before concluding a change.
