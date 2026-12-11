# ÇMP Core — System Architecture

## 1. Architectural Pattern: Modular Monolith

ÇMP Core uses a **Modular Monolith** built on React 19, TypeScript, Tailwind CSS v4, Vite 8, and Express 4. This maximizes maintainability, enforces single-source-of-truth domain rules across server and client, and deploys cleanly onto Hostinger Web Business Node.js hosting without requiring microservices or persistent WebSocket servers.

```text
server.ts                           # Hostinger-ready Express + Vite/dist entrypoint (PORT from env)
src/
  domain/
    types.ts                        # Canonical institutional types & Turkish labels
    governance.ts                   # 4-level governance & Ensemble score access rules
    authorization.ts                # Record-level authorization policies (units, meetings, docs, DMs, AI)
    moduleRegistry.ts               # Dynamic Unit Workspace module registry & 5-unit definitions
    tasks.ts                        # Europe/Istanbul overdue, workload radar, reference codes
    domain.test.ts                  # Pure domain logic unit tests
  server/
    database/
      adapter.ts                    # Dialect abstraction (SQLite local + MySQL/MariaDB target contract)
      migrations.ts                 # Versioned idempotent schema migrations (v1..v4)
    storage/
      fileStore.ts                  # Confined disk storage under data/uploads/ with MIME/size validation
    ai/
      orchestrator.ts               # Pluggable AI provider adapter (Gemini 4 Hydrogen) + 10 personas
    middleware/
      auth.ts                       # HttpOnly cookie + in-memory Bearer auth, CSRF origin/header guard
    routes/
      authRoutes.ts                 # Login, Remember Me, Forgot/Reset Password, Bootstrap, Invitations
      organizationRoutes.ts         # Units, Governance, Role-based Overview, Users, Audit, Search
      tasksRoutes.ts                # Permission-scoped Tasks, Checklists, Comments
      secretariatRoutes.ts          # Executive Board Meetings, Resolutions, Approvals, Requests
      connectRoutes.ts              # CMP Connect channels, DMs, threads, reactions, pins, actions
      unitModulesRoutes.ts          # HR, Comms Content Studio, Art Repertoire, Projects, Events, Surveys, Mail
      ensembleRoutes.ts             # Ensemble productions, real score file upload/download, annotations, rehearsals
      sharedRoutes.ts               # Announcements, Calendar, Documents, Badges, Notifications, AI Orchestrator
    db.ts                           # DB initialization & canonical seeding
    routes.ts                       # Modular Express API router composition
    security.ts                     # scrypt, timingSafeEqual, opaque tokens, rate limiting
    security.test.ts                # End-to-end HTTP authorization & isolation integration tests
  app/
    router.ts                       # URL History API routing & deep-link parser
  lib/
    api.ts                          # CSRF-aware HttpOnly cookie API client (zero sessionStorage token)
    realtimeAdapter.ts              # Interchangeable realtime transport (HTTP polling + Ably/Pusher contract)
  components/
    LoginView.tsx                   # Mobile-first editorial institutional login
    OverviewDashboard.tsx           # Role-based home dashboards (GAD, SG, Coordinator, Responsible, Member, Ensemble, Advisory)
    UnitWorkspaceView.tsx           # Dynamic Unit Workspace renderer (dedicated sidebar + widgets + unit modules)
    ConnectWorkspace.tsx            # CMP Connect messaging product (desktop + responsive mobile navigation)
    ProjectsEventsSurveysWorkspace.tsx # Real Projects/Gantt, Events/Run-of-Show, Surveys/Analytics
    MailCenterWorkspace.tsx         # Unit mailboxes, internal assignment, notes, approval-gated sending
    EnsembleWorkspace.tsx           # Ensemble production library with real score upload/download & annotations
    TasksWorkspace.tsx              # Kanban, Table, Timeline, Unit views
    GovernanceWorkspace.tsx         # Dynamic unit registry, office assignments, 13-permission matrix, invitations
    SecretariatWorkspace.tsx        # Executive Board resolutions, meetings, requests
    SharedModulesWorkspace.tsx      # Official Announcements, Calendar, Documents, Recognition, CMP Intelligence, Audit
    CommandPalette.tsx              # Ctrl/Cmd+K permission-filtered global search
```

---

## 2. Key Architectural Decisions

1. **Dynamic Unit Workspace Engine**: Rather than hardcoding five static views, `src/domain/moduleRegistry.ts` registers every unit module with its route segment, icon, permission requirement, and widget binding. Each coordination unit activates its tailored module package and renders a dedicated sidebar and dashboard layout. Newly created units (e.g., *İş Geliştirme ve Stratejik Ortaklıklar*, *BT ve Yazılım*) inherit the exact same engine automatically.
2. **Hostinger-Safe Realtime Strategy**: CMP Connect persists every message, reaction, pin, and read cursor in the relational database and synchronizes via an interchangeable `RealtimeAdapter` (`src/lib/realtimeAdapter.ts`). The default implementation uses controlled visibility-aware HTTP polling (no fragile long-lived WebSocket dependency on shared hosting), while supporting future Ably or Pusher drop-in adapters without changing UI components.
3. **Code Splitting & Bundle Hygiene**: Secondary workspaces are loaded via `React.lazy` + `Suspense`, keeping the initial unauthenticated login screen fast and lightweight.
