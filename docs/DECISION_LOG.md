# ÇMP Core — Architecture & Engineering Decision Log

| Date | ID | Decision | Rationale |
| :--- | :--- | :--- | :--- |
| 2026-11-28 | ADR-001 | Preserve React 19 + Vite 8 + Express 4 + TypeScript modular monolith | Avoids unnecessary framework rewrite; shares strict TypeScript domain policies between server and UI; deploys cleanly to Hostinger Business. |
| 2026-11-28 | ADR-002 | Versioned migrations + Dialect Abstraction for SQLite → MariaDB/MySQL | Keeps zero-setup local dev (`better-sqlite3` WAL + FK) while isolating dialect syntax for Hostinger MariaDB production cutover. |
| 2026-11-28 | ADR-003 | HttpOnly Cookie + CSRF Origin/Header Guard (Remove `sessionStorage` token) | Eliminates XSS token theft while remaining compatible with cross-site preview iframes (`SameSite=None; Secure; Partitioned` over HTTPS) and local HTTP (`SameSite=Lax`). |
| 2026-11-28 | ADR-004 | Centralized Server-Side Record Authorization (`src/domain/authorization.ts`) | Fixes all P0 data leakage risks across meetings, resolutions, documents, tasks, ensemble parts, DMs, search, and AI context retrieval. |
| 2026-11-28 | ADR-005 | Dynamic Unit Module Registry (`src/domain/moduleRegistry.ts`) | Powers 5 distinct unit workspaces + future units from one declarative permission-aware registry instead of hardcoded duplicated views. |
| 2026-11-28 | ADR-006 | CMP Connect over DB-Persisted Controlled Polling + `RealtimeAdapter` | Guarantees 100% reliability on Hostinger without persistent WebSocket infrastructure while allowing clean future Ably/Pusher drop-in. |
| 2026-11-28 | ADR-007 | Authenticated Disk Storage under `data/uploads/` | Enables genuine Ensemble score & document file uploads/downloads with strict path confinement and per-instrument authorization. |
| 2026-11-28 | ADR-008 | Pluggable CMP Intelligence Orchestrator (`gemini-4-hydrogen` default) | Separates provider transport from institutional personas; enforces permission-filtered retrieval, untrusted input framing, and draft-only outputs. |
