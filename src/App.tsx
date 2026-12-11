import { Component, lazy, Suspense, useEffect, useState, useCallback, useRef, type ReactNode } from 'react';
import { apiRequest, invalidateApiCache, setStoredToken, formatIstanbulDate } from './lib/api.ts';
import {
  GLOBAL_ROLE_LABELS,
  type DashboardPersona,
  type UnitRecord,
  type UserSummary,
} from './domain/types.ts';
import { resolveUnitBlueprint, type UnitModuleId } from './domain/moduleRegistry.ts';
import {
  buildRoutePath,
  parseRoute,
  SECTION_LABELS,
  type AppSection,
  type ParsedRoute,
} from './app/router.ts';
import { LoginView } from './components/LoginView.tsx';
import { OverviewDashboard } from './components/OverviewDashboard.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { InstitutionalFooter } from './components/InstitutionalFooter.tsx';
import { CmpBrandLogo } from './components/CmpBrandLogo.tsx';
import { NotificationItem, ProfileCard } from './components/ui/CmpUi.tsx';
import type { EnterpriseSection } from './components/EnterpriseModulesWorkspace.tsx';

// Route-level code splitting & hover prefetch registry for instant workspace switching
const loadTasksWorkspace = () => import('./components/TasksWorkspace.tsx');
const loadGovernanceWorkspace = () => import('./components/GovernanceWorkspace.tsx');
const loadSecretariatWorkspace = () => import('./components/SecretariatWorkspace.tsx');
const loadEnsembleWorkspace = () => import('./components/EnsembleWorkspace.tsx');
const loadSharedModulesWorkspace = () => import('./components/SharedModulesWorkspace.tsx');
const loadUnitWorkspaceView = () => import('./components/UnitWorkspaceView.tsx');
const loadConnectWorkspace = () => import('./components/ConnectWorkspace.tsx');
const loadProjectsEventsSurveysWorkspace = () => import('./components/ProjectsEventsSurveysWorkspace.tsx');
const loadMailCenterWorkspace = () => import('./components/MailCenterWorkspace.tsx');
const loadInstitutionalSystemsWorkspace = () => import('./components/InstitutionalSystemsWorkspace.tsx');
const loadAutomationCenterWorkspace = () => import('./components/AutomationCenterWorkspace.tsx');
const loadSettingsControlWorkspace = () => import('./components/SettingsControlWorkspace.tsx');
const loadCalendarWorkspace = () => import('./components/CalendarWorkspace.tsx');
const loadDiagramsWorkspace = () => import('./components/DiagramsWorkspace.tsx');
const loadFundingOpportunitiesWorkspace = () => import('./components/FundingOpportunitiesWorkspace.tsx');
const loadArtistPortalWorkspace = () => import('./components/ArtistPortalWorkspace.tsx');
const loadAccessibilityCenterWorkspace = () => import('./components/AccessibilityCenterWorkspace.tsx');
const loadKnowledgeGraphWorkspace = () => import('./components/KnowledgeGraphWorkspace.tsx');
const loadEnterpriseModulesWorkspace = () => import('./components/EnterpriseModulesWorkspace.tsx');
const loadTimelineWorkspace = () => import('./components/TimelineWorkspace.tsx');

const prefetchedLoaders = new WeakSet<() => Promise<unknown>>();
function prefetchLoader(loader?: () => Promise<unknown>) {
  if (!loader || prefetchedLoaders.has(loader)) return;
  prefetchedLoaders.add(loader);
  void loader().catch(() => {});
}

function prefetchSection(section: AppSection) {
  switch (section) {
    case 'tasks': prefetchLoader(loadTasksWorkspace); break;
    case 'timeline': prefetchLoader(loadTimelineWorkspace); break;
    case 'governance': prefetchLoader(loadGovernanceWorkspace); break;
    case 'secretariat': prefetchLoader(loadSecretariatWorkspace); break;
    case 'ensemble': prefetchLoader(loadEnsembleWorkspace); break;
    case 'unit': prefetchLoader(loadUnitWorkspaceView); break;
    case 'connect': prefetchLoader(loadConnectWorkspace); break;
    case 'projects':
    case 'events':
    case 'surveys': prefetchLoader(loadProjectsEventsSurveysWorkspace); break;
    case 'mail': prefetchLoader(loadMailCenterWorkspace); break;
    case 'members':
    case 'knowledge':
    case 'relations':
    case 'analytics':
    case 'assets':
    case 'resources': prefetchLoader(loadInstitutionalSystemsWorkspace); break;
    case 'automation': prefetchLoader(loadAutomationCenterWorkspace); break;
    case 'settings': prefetchLoader(loadSettingsControlWorkspace); break;
    case 'calendar': prefetchLoader(loadCalendarWorkspace); break;
    case 'diagrams': prefetchLoader(loadDiagramsWorkspace); break;
    case 'funding': prefetchLoader(loadFundingOpportunitiesWorkspace); break;
    case 'artist_portal': prefetchLoader(loadArtistPortalWorkspace); break;
    case 'accessibility': prefetchLoader(loadAccessibilityCenterWorkspace); break;
    case 'knowledge_graph': prefetchLoader(loadKnowledgeGraphWorkspace); break;
    case 'announcements':
    case 'documents':
    case 'recognition':
    case 'intelligence':
    case 'audit': prefetchLoader(loadSharedModulesWorkspace); break;
    case 'contracts':
    case 'budget':
    case 'open_calls':
    case 'production_lifecycle':
    case 'media_archive':
    case 'volunteers':
    case 'strategy':
    case 'risks':
    case 'helpdesk':
    case 'templates': prefetchLoader(loadEnterpriseModulesWorkspace); break;
    default: break;
  }
}

const TasksWorkspace = lazy(() => loadTasksWorkspace().then((m) => ({ default: m.TasksWorkspace })));
const GovernanceWorkspace = lazy(() => loadGovernanceWorkspace().then((m) => ({ default: m.GovernanceWorkspace })));
const SecretariatWorkspace = lazy(() => loadSecretariatWorkspace().then((m) => ({ default: m.SecretariatWorkspace })));
const EnsembleWorkspace = lazy(() => loadEnsembleWorkspace().then((m) => ({ default: m.EnsembleWorkspace })));
const SharedModulesWorkspace = lazy(() => loadSharedModulesWorkspace().then((m) => ({ default: m.SharedModulesWorkspace })));
const UnitWorkspaceView = lazy(() => loadUnitWorkspaceView().then((m) => ({ default: m.UnitWorkspaceView })));
const ConnectWorkspace = lazy(() => loadConnectWorkspace().then((m) => ({ default: m.ConnectWorkspace })));
const ProjectsEventsSurveysWorkspace = lazy(() =>
  loadProjectsEventsSurveysWorkspace().then((m) => ({ default: m.ProjectsEventsSurveysWorkspace })),
);
const MailCenterWorkspace = lazy(() => loadMailCenterWorkspace().then((m) => ({ default: m.MailCenterWorkspace })));
const InstitutionalSystemsWorkspace = lazy(() =>
  loadInstitutionalSystemsWorkspace().then((m) => ({ default: m.InstitutionalSystemsWorkspace })),
);
const AutomationCenterWorkspace = lazy(() =>
  loadAutomationCenterWorkspace().then((m) => ({ default: m.AutomationCenterWorkspace })),
);
const SettingsControlWorkspace = lazy(() =>
  loadSettingsControlWorkspace().then((m) => ({ default: m.SettingsControlWorkspace })),
);
const CalendarWorkspace = lazy(() => loadCalendarWorkspace().then((m) => ({ default: m.CalendarWorkspace })));
const DiagramsWorkspace = lazy(() => loadDiagramsWorkspace().then((m) => ({ default: m.DiagramsWorkspace })));
const FundingOpportunitiesWorkspace = lazy(() =>
  loadFundingOpportunitiesWorkspace().then((m) => ({ default: m.FundingOpportunitiesWorkspace })),
);
const ArtistPortalWorkspace = lazy(() =>
  loadArtistPortalWorkspace().then((m) => ({ default: m.ArtistPortalWorkspace })),
);
const AccessibilityCenterWorkspace = lazy(() =>
  loadAccessibilityCenterWorkspace().then((m) => ({ default: m.AccessibilityCenterWorkspace })),
);
const KnowledgeGraphWorkspace = lazy(() =>
  loadKnowledgeGraphWorkspace().then((m) => ({ default: m.KnowledgeGraphWorkspace })),
);
const EnterpriseModulesWorkspace = lazy(() =>
  loadEnterpriseModulesWorkspace().then((m) => ({ default: m.EnterpriseModulesWorkspace })),
);
const TimelineWorkspace = lazy(() =>
  loadTimelineWorkspace().then((m) => ({ default: m.TimelineWorkspace })),
);

class WorkspaceErrorBoundary extends Component<
  { resetKey: string; onGoDashboard: () => void; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#161B22] p-8 text-center space-y-3 cmp-enter"
        >
          <span className="material-symbols-outlined text-[36px] text-rose-600 dark:text-rose-400">
            error_outline
          </span>
          <h2 className="text-lg font-bold text-[#1A1C1C] dark:text-white">
            Bu görünüm yüklenirken beklenmeyen bir hata oluştu
          </h2>
          <p className="text-xs text-[#434655] dark:text-slate-400 max-w-md mx-auto">
            {this.state.error.message || 'Lütfen sayfayı yenileyin veya Genel Durum ekranına dönün.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="h-9 px-4 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
            >
              Yeniden Dene
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ error: null });
                this.props.onGoDashboard();
              }}
              className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold cursor-pointer"
            >
              Genel Duruma Dön
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type UnitWithAccess = UnitRecord & {
  hasAccess?: boolean;
  blueprint?: ReturnType<typeof resolveUnitBlueprint>;
};

interface AuthContextState {
  user: UserSummary;
  dashboardPersona: DashboardPersona;
  isExecutive?: boolean;
  canManageUsers?: boolean;
  canManageOrgDiagrams?: boolean;
  isExternalArtist?: boolean;
  canManageArtistPortal?: boolean;
  coordinatorUnits: (number | { unitId: number; unitName?: string; unitSlug?: string })[];
  responsibleOffices: { unitId: number; unitName?: string; unitSlug?: string; delegatedPermissions: string[] }[];
  memberUnits: (number | { unitId: number; unitName?: string; unitSlug?: string })[];
  ensembleAssignments: any[];
  unreadNotifications: number;
}

const ENTERPRISE_SECTIONS = new Set<AppSection>([
  'contracts',
  'budget',
  'open_calls',
  'production_lifecycle',
  'media_archive',
  'volunteers',
  'strategy',
  'risks',
  'helpdesk',
  'templates',
]);

function WorkspaceSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-24 rounded-2xl bg-[#E8E8E8]/80 dark:bg-slate-800/60" />
      <div className="h-72 rounded-2xl bg-[#E8E8E8]/80 dark:bg-slate-800/60" />
    </div>
  );
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const saved = window.localStorage.getItem('cmp_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('cmp_reduced_motion') === 'true';
    } catch {
      return false;
    }
  });

  const [booting, setBooting] = useState(true);
  const [systemStatus, setSystemStatus] = useState({
    needsBootstrap: false,
    googleOAuthConfigured: false,
    appleOAuthConfigured: false,
    googleWorkspaceConfigured: false,
    hostingerMailConfigured: false,
    aiConfigured: false,
    version: '2.7.0',
  });

  const [authContext, setAuthContext] = useState<AuthContextState | null>(null);
  const [units, setUnits] = useState<UnitWithAccess[]>([]);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [favorites, setFavorites] = useState<{ id: number; entityType: string; entityId: number; title: string; path: string }[]>([]);

  const [route, setRoute] = useState<ParsedRoute>(() =>
    typeof window !== 'undefined'
      ? parseRoute(window.location.pathname)
      : { section: 'overview', unitSlug: null, unitModule: 'overview', memberId: null },
  );

  const [taskUnitPreset, setTaskUnitPreset] = useState<number | null>(null);
  const [openTaskId, setOpenTaskId] = useState<number | null>(null);
  const [governanceUnitPreset, setGovernanceUnitPreset] = useState<number | null>(null);
  const [newTaskSignal, setNewTaskSignal] = useState(0);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  const [openSidebarGroups, setOpenSidebarGroups] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') {
      return { 'Ana Menü': true, 'Diğer Araçlar': false, units: true, favorites: true };
    }
    try {
      const saved = window.localStorage.getItem('cmp_sidebar_groups_v27');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage errors
    }
    return { 'Ana Menü': true, 'Diğer Araçlar': false, units: true, favorites: true };
  });

  // Forced password update modal state when mustResetPassword === true
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNext, setPwNext] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('cmp_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.classList.toggle('cmp-reduced-motion', reducedMotion);
    try {
      window.localStorage.setItem('cmp_reduced_motion', String(reducedMotion));
    } catch {
      // ignore
    }
  }, [reducedMotion]);

  useEffect(() => {
    try {
      window.localStorage.setItem('cmp_sidebar_groups_v27', JSON.stringify(openSidebarGroups));
    } catch {
      // ignore
    }
  }, [openSidebarGroups]);

  // Notification dropdown: click-outside & Escape handler
  useEffect(() => {
    if (!notifOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToPath = useCallback((path: string, extra?: { taskId?: number; unitId?: number }) => {
    const next = parseRoute(path);
    setRoute(next);
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    if (next.section === 'tasks') {
      setTaskUnitPreset(extra?.unitId ?? null);
      setOpenTaskId(extra?.taskId ?? null);
    }
    if (next.section === 'governance' && extra?.unitId) {
      setGovernanceUnitPreset(extra.unitId);
    }
    setMobileMenuOpen(false);
  }, []);

  const navigateToSection = useCallback(
    (
      section: AppSection,
      extra?: { unitSlug?: string; unitModule?: UnitModuleId; taskId?: number; unitId?: number; memberId?: number | null },
    ) => {
      const path = buildRoutePath({
        section,
        unitSlug: extra?.unitSlug ?? null,
        unitModule: extra?.unitModule ?? 'overview',
        memberId: extra?.memberId ?? null,
      });
      navigateToPath(path, { taskId: extra?.taskId, unitId: extra?.unitId });
    },
    [navigateToPath],
  );

  const handleNavigateEntity = useCallback(
    (entityType: string, entityId: number) => {
      switch (entityType) {
        case 'task':
          navigateToPath('/tasks', { taskId: entityId });
          break;
        case 'member':
          navigateToPath(`/members/${entityId}`);
          break;
        case 'project':
          navigateToPath('/projects');
          break;
        case 'event':
          navigateToPath('/events');
          break;
        case 'document':
          navigateToPath('/documents');
          break;
        case 'funding':
          navigateToPath('/funding');
          break;
        case 'contract':
          navigateToPath('/contracts');
          break;
        case 'production':
          navigateToPath('/production-lifecycle');
          break;
        case 'kb':
          navigateToPath('/knowledge');
          break;
        case 'accessibility':
          navigateToPath('/accessibility');
          break;
        case 'artist_work':
          navigateToPath('/artist-portal');
          break;
        case 'unit': {
          const found = units.find((u) => u.id === entityId);
          navigateToPath(found ? `/units/${found.slug}` : '/governance');
          break;
        }
        default:
          navigateToPath('/knowledge-graph');
      }
    },
    [navigateToPath, units],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (authContext && !authContext.isExternalArtist) setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authContext]);

  const refreshCoreData = useCallback(async (isArtistOnly = false) => {
    if (isArtistOnly) {
      setUnits([]);
      setUsers([]);
      setNotifications([]);
      setFavorites([]);
      return;
    }
    const [uRes, usrRes, notifRes, favRes] = await Promise.all([
      apiRequest<{ units: UnitWithAccess[] } | UnitWithAccess[]>('/units').catch(() => ({ units: [] })),
      apiRequest<{ users: UserSummary[] } | UserSummary[]>('/users').catch(() => ({ users: [] })),
      apiRequest<{ notifications: any[] } | any[]>('/notifications').catch(() => ({ notifications: [] })),
      apiRequest<{ favorites: any[] }>('/favorites').catch(() => ({ favorites: [] })),
    ]);
    setUnits(Array.isArray(uRes) ? uRes : uRes.units ?? []);
    setUsers(Array.isArray(usrRes) ? usrRes : usrRes.users ?? []);
    setNotifications(Array.isArray(notifRes) ? notifRes : notifRes.notifications ?? []);
    setFavorites(Array.isArray(favRes?.favorites) ? favRes.favorites : []);
  }, []);

  useEffect(() => {
    async function init() {
      try {
        const status = await apiRequest<any>('/auth/status');
        setSystemStatus({
          needsBootstrap: status.initialized === false || Boolean(status.needsBootstrap),
          googleOAuthConfigured: Boolean(status.googleOAuthConfigured),
          appleOAuthConfigured: Boolean(status.appleOAuthConfigured),
          googleWorkspaceConfigured: Boolean(status.googleOAuthConfigured || status.googleWorkspaceConfigured),
          hostingerMailConfigured: Boolean(status.mailConfigured || status.hostingerMailConfigured),
          aiConfigured: Boolean(status.ai?.configured || status.aiConfigured),
          version: status.version || '2.7.0',
        });
        if (status.authenticated) {
          try {
            const me = await apiRequest<AuthContextState>('/auth/me');
            setAuthContext(me);
            await refreshCoreData(Boolean(me.isExternalArtist || me.user.globalRole === 'external_collaborator'));
          } catch {
            setAuthContext(null);
          }
        } else {
          setAuthContext(null);
        }
      } finally {
        setBooting(false);
      }
    }
    void init();
  }, [refreshCoreData]);

  async function handleAuthenticated() {
    const me = await apiRequest<AuthContextState>('/auth/me');
    const artistOnly = Boolean(me.isExternalArtist || me.user.globalRole === 'external_collaborator');
    setAuthContext(me);
    setSystemStatus((prev) => ({ ...prev, needsBootstrap: false }));
    await refreshCoreData(artistOnly);

    if (artistOnly) {
      navigateToPath('/artist-portal');
    } else if (me.user.globalRole === 'ensemble_only') {
      navigateToPath('/ensemble');
    } else {
      navigateToPath('/dashboard');
    }
  }

  async function handleLogout() {
    await apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setStoredToken(null);
    invalidateApiCache();
    setAuthContext(null);
    setNotifOpen(false);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
  }

  async function handleMarkNotificationsRead() {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setAuthContext((prev) => (prev ? { ...prev, unreadNotifications: 0 } : null));
  }

  function handleQuickCreateTask() {
    navigateToSection('tasks');
    setNewTaskSignal((n) => n + 1);
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F9F9F9] dark:bg-[#0D1117]">
        <div className="flex items-center gap-3 text-sm text-[#434655] dark:text-slate-300 cmp-enter">
          <CmpBrandLogo variant="icon" className="w-10 h-10" />
          <span className="font-semibold">ÇMP Core yükleniyor...</span>
        </div>
      </div>
    );
  }

  if (!authContext) {
    return (
      <LoginView
        authStatus={{
          initialized: !systemStatus.needsBootstrap,
          googleOAuthConfigured: systemStatus.googleOAuthConfigured,
          appleOAuthConfigured: systemStatus.appleOAuthConfigured,
          version: systemStatus.version,
        }}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const user = authContext.user;
  const isExternalArtist = Boolean(authContext.isExternalArtist || user.globalRole === 'external_collaborator');
  const userInitials = user.fullName
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  // STRICT ISOLATION SHELL FOR EXTERNAL ARTISTS / COMPOSERS
  if (isExternalArtist) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F9F9F9] dark:bg-[#0D1117] text-[#1A1C1C] dark:text-[#F1F5F9]">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-8 border-b border-[#E8E8E8] dark:border-slate-800 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <CmpBrandLogo variant="icon" className="h-9 w-9" />
            <div className="min-w-0">
              <p className="font-bold text-sm text-[#1A1C1C] dark:text-white leading-tight truncate">
                ÇMP Sanatçı & Besteci Portalı
              </p>
              <p className="text-[11px] text-[#434655] dark:text-slate-400 truncate">
                Çağdaş Müzik Platformu · İzole Dış Sanatçı Çalışma Alanı
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F3F3F3] dark:bg-slate-800">
              <span className="h-6 w-6 rounded-md bg-[#004AC6]/15 text-[#004AC6] dark:text-blue-300 text-[11px] font-bold flex items-center justify-center">
                {userInitials}
              </span>
              <span className="text-xs font-semibold text-[#1A1C1C] dark:text-white">{user.fullName}</span>
            </div>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="h-9 w-9 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              aria-label={darkMode ? 'Açık tema' : 'Koyu tema'}
            >
              <span className="material-symbols-outlined text-[19px]">
                {darkMode ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs font-semibold text-[#434655] dark:text-slate-200 hover:text-rose-600 hover:border-rose-200 flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[17px]">logout</span>
              <span>Çıkış</span>
            </button>
          </div>
        </header>

        <main className="flex-1">
          <div className="p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
            <Suspense fallback={<WorkspaceSkeleton />}>
              <ArtistPortalWorkspace />
            </Suspense>
          </div>
        </main>

        <div className="max-w-[1280px] w-full mx-auto">
          <InstitutionalFooter version={systemStatus.version} onNavigate={() => {}} />
        </div>
      </div>
    );
  }

  const isExec = Boolean(
    authContext.isExecutive ??
      (user.globalRole === 'general_artistic_director' || user.globalRole === 'secretary_general'),
  );
  const canManageUsers = Boolean(authContext.canManageUsers || isExec);
  const canManageDiagrams = Boolean(authContext.canManageOrgDiagrams);
  const isEnsembleOnly = user.globalRole === 'ensemble_only';
  const isAdvisory = user.globalRole === 'advisory_board';
  const isCoordinator = (authContext.coordinatorUnits?.length ?? 0) > 0;
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const accessibleUnits = units.filter((u) => u.isActive && (u.hasAccess || isExec));

  const currentUnit =
    route.section === 'unit' && route.unitSlug
      ? units.find((u) => u.slug === route.unitSlug) || null
      : null;
  const currentUnitBlueprint = currentUnit
    ? currentUnit.blueprint ||
      resolveUnitBlueprint({
        slug: currentUnit.slug,
        name: currentUnit.name,
        description: currentUnit.description,
        officialEmail: currentUnit.officialEmail,
      })
    : null;

  type NavItem = { id: AppSection; label: string; icon: string };
  const primaryNavItems: NavItem[] = isEnsembleOnly
    ? [
        { id: 'overview', label: 'Genel Bakış', icon: 'dashboard' },
        { id: 'ensemble', label: 'Ensemble Consensus', icon: 'music_note' },
        { id: 'tasks', label: 'Görevler', icon: 'task_alt' },
        { id: 'calendar', label: 'Takvim', icon: 'calendar_month' },
        { id: 'connect', label: 'ÇMP Connect', icon: 'forum' },
      ]
    : isAdvisory
      ? [
          { id: 'overview', label: 'Genel Bakış', icon: 'dashboard' },
          { id: 'timeline', label: 'Kurumsal İlerleme', icon: 'timeline' },
          { id: 'calendar', label: 'Takvim', icon: 'calendar_month' },
          { id: 'announcements', label: 'Resmi Duyurular', icon: 'campaign' },
          { id: 'knowledge', label: 'Bilgi Bankası', icon: 'menu_book' },
        ]
      : [
          { id: 'overview', label: 'Genel Bakış', icon: 'dashboard' },
          { id: 'tasks', label: 'Görevler', icon: 'task_alt' },
          { id: 'calendar', label: 'Takvim', icon: 'calendar_month' },
          { id: 'timeline', label: 'Kurumsal İlerleme', icon: 'timeline' },
          { id: 'connect', label: 'ÇMP Connect', icon: 'forum' },
          ...(isExec || isCoordinator || canManageUsers
            ? [{ id: 'governance' as AppSection, label: 'Yönetim & Kişiler', icon: 'account_tree' }]
            : [{ id: 'members' as AppSection, label: 'Üye Dizini', icon: 'groups' }]),
        ];

  const secondaryNavItems: NavItem[] = isEnsembleOnly
    ? [
        { id: 'announcements', label: 'Resmi Duyurular', icon: 'campaign' },
        { id: 'surveys', label: 'Anketler & Müsaitlik', icon: 'poll' },
        { id: 'accessibility', label: 'Erişilebilirlik Merkezi', icon: 'accessibility_new' },
        { id: 'members', label: 'Üye Dizini', icon: 'groups' },
        { id: 'knowledge', label: 'Bilgi Bankası', icon: 'menu_book' },
        { id: 'documents', label: 'Belgeler', icon: 'folder_open' },
        { id: 'recognition', label: 'Katkı & Takdir', icon: 'workspace_premium' },
        { id: 'settings', label: 'Ayarlar & Sistem', icon: 'tune' },
      ]
    : isAdvisory
      ? [
          { id: 'surveys', label: 'Anketler & Müsaitlik', icon: 'poll' },
          { id: 'accessibility', label: 'Erişilebilirlik Merkezi', icon: 'accessibility_new' },
          { id: 'members', label: 'Üye Dizini', icon: 'groups' },
          { id: 'documents', label: 'Belgeler', icon: 'folder_open' },
          { id: 'recognition', label: 'Katkı & Takdir', icon: 'workspace_premium' },
          { id: 'settings', label: 'Ayarlar & Sistem', icon: 'tune' },
        ]
      : [
          { id: 'announcements', label: 'Resmi Duyurular', icon: 'campaign' },
          { id: 'mail', label: 'E-posta Merkezi', icon: 'mail' },
          { id: 'surveys', label: 'Anketler & Müsaitlik', icon: 'poll' },
          ...(isExec || isCoordinator || canManageUsers
            ? [{ id: 'members' as AppSection, label: 'Üye Dizini & Profil', icon: 'groups' }]
            : []),
          ...(canManageDiagrams
            ? [{ id: 'diagrams' as AppSection, label: 'Şemalar (Whiteboard)', icon: 'schema' }]
            : []),
          ...(isExec || isCoordinator
            ? [{ id: 'secretariat' as AppSection, label: 'Yürütme Kurulu', icon: 'gavel' }]
            : []),
          { id: 'ensemble', label: 'Ensemble Consensus', icon: 'music_note' },
          { id: 'production_lifecycle', label: 'Prodüksiyon Süreci', icon: 'movie_edit' },
          { id: 'artist_portal', label: 'Sanatçı Portalı', icon: 'spatial_audio_off' },
          { id: 'accessibility', label: 'Erişilebilirlik Merkezi', icon: 'accessibility_new' },
          { id: 'open_calls', label: 'Açık Çağrılar & Jüri', icon: 'how_to_vote' },
          { id: 'projects', label: 'Projeler & Hibeler', icon: 'work' },
          { id: 'funding', label: 'Kaynak & Fon Takibi', icon: 'savings' },
          { id: 'events', label: 'Etkinlikler & QR', icon: 'event' },
          { id: 'relations', label: 'İlişkiler (CRM)', icon: 'handshake' },
          { id: 'volunteers', label: 'Gönüllü Operasyonları', icon: 'volunteer_activism' },
          { id: 'knowledge', label: 'Bilgi Bankası', icon: 'menu_book' },
          { id: 'knowledge_graph', label: 'Bilgi Grafiği', icon: 'hub' },
          { id: 'documents', label: 'Belge Kütüphanesi', icon: 'folder_open' },
          { id: 'media_archive', label: 'Medya Arşivi', icon: 'perm_media' },
          { id: 'assets', label: 'Varlık & Telif', icon: 'copyright' },
          { id: 'resources', label: 'Kaynak & Salon', icon: 'inventory_2' },
          { id: 'contracts', label: 'Sözleşmeler', icon: 'contract_edit' },
          { id: 'budget', label: 'Bütçe & Mali Takip', icon: 'account_balance_wallet' },
          { id: 'strategy', label: 'Stratejik Plan', icon: 'flag' },
          { id: 'risks', label: 'Risk & Uyum', icon: 'shield' },
          { id: 'analytics', label: 'Etki & Analitik', icon: 'monitoring' },
          { id: 'recognition', label: 'Katkı & Takdir', icon: 'workspace_premium' },
          { id: 'helpdesk', label: 'İç Destek Merkezi', icon: 'support_agent' },
          ...(isExec || isCoordinator
            ? [{ id: 'automation' as AppSection, label: 'Otomasyon Merkezi', icon: 'bolt' }]
            : []),
          { id: 'intelligence', label: 'CMP Intelligence', icon: 'auto_awesome' },
          { id: 'templates', label: 'Şablon & Dışa Aktarım', icon: 'dashboard_customize' },
          ...(isExec || canManageUsers
            ? [{ id: 'audit' as AppSection, label: 'Denetim Kayıtları', icon: 'verified_user' }]
            : []),
          { id: 'settings', label: 'Ayarlar & Sistem', icon: 'tune' },
        ];

  const institutionalNavGroups: { label: string; items: NavItem[]; alwaysExpanded?: boolean }[] = [
    { label: 'Ana Menü', items: primaryNavItems, alwaysExpanded: true },
    { label: 'Diğer Araçlar', items: secondaryNavItems },
  ];

  const renderSidebar = (isMobileDrawer = false) => {
    const collapsed = !isMobileDrawer && sidebarCollapsed;
    return (
      <div className="h-full flex flex-col justify-between bg-white dark:bg-[#111622] border-r border-[#E5E1D8] dark:border-slate-800/90">
        {/* Brand Header — vertical stack when collapsed so logo & toggle NEVER overlap */}
        <div
          className={`border-b border-[#E5E1D8] dark:border-slate-800/80 shrink-0 ${
            collapsed
              ? 'py-3 px-2 flex flex-col items-center justify-center gap-2'
              : 'h-16 px-4 flex items-center justify-between gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => navigateToPath('/dashboard')}
            className={`flex items-center text-left min-w-0 cursor-pointer cmp-interactive ${collapsed ? 'justify-center' : ''}`}
            title="ÇMP Core · Genel Durum"
          >
            {collapsed ? (
              <CmpBrandLogo variant="icon" className="h-9 w-9" />
            ) : (
              <CmpBrandLogo variant="compact" />
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 rounded-lg text-[#434655] hover:bg-[#F3F3F3] dark:hover:bg-slate-800"
              aria-label="Menüyü kapat"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[#434655] dark:text-slate-400 hover:text-[#1A1C1C] dark:hover:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 shrink-0 cursor-pointer"
              aria-label={collapsed ? 'Kenar çubuğunu genişlet' : 'Kenar çubuğunu daralt'}
              title={collapsed ? 'Kenar çubuğunu genişlet' : 'Kenar çubuğunu daralt'}
            >
              <span className="material-symbols-outlined text-[19px]">
                {collapsed ? 'chevron_right' : 'chevron_left'}
              </span>
            </button>
          )}
        </div>

        {/* Scrollable Navigation Body */}
        <div className="flex-1 overflow-y-auto px-2.5 py-4">
          {currentUnit && currentUnitBlueprint ? (
            /* DEDICATED UNIT WORKSPACE SIDEBAR MODE */
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => navigateToPath('/dashboard')}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-2' : 'gap-2 px-3'
                } py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F3F3F3] dark:bg-slate-900 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 hover:bg-[#E8E8E8]/70 dark:hover:bg-slate-800 cursor-pointer`}
                title="Kurum Ana Menüsü"
              >
                <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                {!collapsed && <span>Kurum Ana Menüsü</span>}
              </button>

              {!collapsed && (
                <div className="px-3 py-3 rounded-xl bg-[#0C1527] text-white">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: currentUnitBlueprint.accentHex }}
                    />
                    <span className="text-[10px] font-mono uppercase tracking-wider text-blue-300">
                      KOORDİNATÖRLÜK
                    </span>
                  </div>
                  <p className="font-semibold text-sm mt-1 leading-snug">{currentUnit.name}</p>
                </div>
              )}

              <nav aria-label="Birim modül menüsü" className="space-y-1">
                {currentUnitBlueprint.modules.map((mod) => {
                  const active = route.unitModule === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() =>
                        navigateToSection('unit', {
                          unitSlug: currentUnit.slug,
                          unitModule: mod.id,
                        })
                      }
                      title={mod.label}
                      className={`w-full flex items-center ${
                        collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-3'
                      } py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#004AC6] text-white shadow-xs'
                          : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800/80'
                      }`}
                    >
                      <span className="truncate flex items-center gap-2">
                        <span className="material-symbols-outlined text-[17px]">
                          {mod.confidential ? 'lock' : 'layers'}
                        </span>
                        {!collapsed && <span className="truncate">{mod.label}</span>}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>
          ) : (
            /* INSTITUTIONAL COLLAPSIBLE ACCORDION SIDEBAR MODE + FAVORITES */
            <div className="space-y-4">
              {!collapsed && (
                <div className="pb-2 border-b border-[#E8E8E8] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSidebarGroups((prev) => ({ ...prev, favorites: prev.favorites === false ? true : false }))
                    }
                    className="w-full px-3 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#434655]/85 dark:text-slate-400 hover:text-[#1A1C1C] dark:hover:text-white cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[14px] text-amber-500">star</span>
                      <span>Favoriler / Sabitlenenler</span>
                    </span>
                    <span className="material-symbols-outlined text-[15px]">
                      {openSidebarGroups.favorites === false ? 'expand_more' : 'expand_less'}
                    </span>
                  </button>
                  {openSidebarGroups.favorites !== false && (
                    <div className="mt-1 space-y-0.5">
                      {favorites.length === 0 ? (
                        <p className="px-3 py-1.5 text-[11px] text-[#434655]/75 dark:text-slate-500">
                          Üst çubuktaki yıldızla sık kullandığınız sayfaları sabitleyin.
                        </p>
                      ) : (
                        favorites.map((fav) => (
                          <div key={fav.id} className="group flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => navigateToPath(fav.path)}
                              className="flex-1 min-w-0 flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800/80 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px] text-amber-500 shrink-0">
                                push_pin
                              </span>
                              <span className="truncate">{fav.title}</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`${fav.title} favorilerden kaldır`}
                              onClick={async () => {
                                await apiRequest(`/favorites/${fav.id}`, { method: 'DELETE' }).catch(() => {});
                                setFavorites((prev) => prev.filter((x) => x.id !== fav.id));
                              }}
                              className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[14px]">close</span>
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              <nav className="space-y-3" aria-label="Ana gezinme">
                {institutionalNavGroups.map((group) => {
                  const hasActiveItem = group.items.some((item) => route.section === item.id);
                  const isOpen =
                    collapsed ||
                    Boolean(group.alwaysExpanded) ||
                    hasActiveItem ||
                    openSidebarGroups[group.label] === true;
                  return (
                    <div key={group.label}>
                      {!collapsed && (
                        group.alwaysExpanded ? (
                          <p className="px-3 py-1 mb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#4A4E5A]/80 dark:text-slate-400">
                            {group.label}
                          </p>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSidebarGroups((prev) => ({
                                ...prev,
                                [group.label]: !isOpen,
                              }))
                            }
                            aria-expanded={isOpen}
                            className="w-full px-3 py-1.5 mb-0.5 rounded-lg flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#4A4E5A]/85 dark:text-slate-400 hover:bg-[#EFECE4]/70 dark:hover:bg-slate-800/60 hover:text-[#1A1C1C] dark:hover:text-white transition-colors cursor-pointer"
                          >
                            <span className="truncate">{group.label}</span>
                            <span className="material-symbols-outlined text-[15px] shrink-0">
                              {isOpen ? 'expand_less' : 'expand_more'}
                            </span>
                          </button>
                        )
                      )}
                      {isOpen && (
                        <div className="space-y-0.5 mt-0.5">
                          {group.items.map((item) => {
                            const active = route.section === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onMouseEnter={() => prefetchSection(item.id)}
                                onFocus={() => prefetchSection(item.id)}
                                onClick={() => navigateToSection(item.id)}
                                title={collapsed ? item.label : undefined}
                                className={`w-full flex items-center ${
                                  collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                                } py-2 rounded-xl text-[13px] font-medium transition-all cmp-interactive cursor-pointer ${
                                  active
                                    ? 'bg-[#004AC6] text-white shadow-xs'
                                    : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800/80'
                                }`}
                              >
                                <span className="material-symbols-outlined text-[19px] shrink-0">{item.icon}</span>
                                {!collapsed && <span className="truncate">{item.label}</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </nav>

              {accessibleUnits.length > 0 && !collapsed && (
                <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSidebarGroups((prev) => ({ ...prev, units: prev.units === false ? true : false }))
                    }
                    className="w-full px-3 py-1 mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#434655]/85 dark:text-slate-400 hover:text-[#1A1C1C] dark:hover:text-white cursor-pointer"
                  >
                    <span>Koordinatörlük Alanları</span>
                    <span className="material-symbols-outlined text-[15px]">
                      {openSidebarGroups.units === false ? 'expand_more' : 'expand_less'}
                    </span>
                  </button>
                  {openSidebarGroups.units !== false && (
                    <div className="space-y-0.5">
                      {accessibleUnits.map((u) => {
                        const bp =
                          u.blueprint ||
                          resolveUnitBlueprint({
                            slug: u.slug,
                            name: u.name,
                            description: u.description,
                            officialEmail: u.officialEmail,
                          });
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onMouseEnter={() => prefetchSection('unit')}
                            onFocus={() => prefetchSection('unit')}
                            onClick={() => navigateToPath(`/units/${u.slug}`)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-xs font-medium text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800/80 cmp-interactive cursor-pointer"
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: bp.accentHex }}
                              />
                              <span className="truncate">
                                {bp.shortTitle || u.name.replace(' Koordinatörlüğü', '')}
                              </span>
                            </span>
                            <span className="material-symbols-outlined text-[15px] opacity-50 shrink-0">
                              chevron_right
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* User Footer — Aligned ProfileCard with RoleBadge */}
        <div className="p-3 border-t border-[#E8E8E8] dark:border-slate-800 shrink-0 bg-[#F9F9F9]/70 dark:bg-[#0D1117]/60">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => navigateToPath(`/members/${user.id}`)}
                className="h-9 w-9 rounded-xl bg-[#004AC6]/12 text-[#004AC6] dark:bg-blue-500/20 dark:text-blue-300 font-bold text-xs flex items-center justify-center cursor-pointer"
                title={`${user.fullName} · ${GLOBAL_ROLE_LABELS[user.globalRole]}`}
              >
                {userInitials}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="p-1.5 rounded-lg text-[#434655] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                title="Oturumu kapat"
                aria-label="Oturumu kapat"
              >
                <span className="material-symbols-outlined text-[19px]">logout</span>
              </button>
            </div>
          ) : (
            <ProfileCard
              fullName={user.fullName}
              globalRole={user.globalRole}
              onClick={() => navigateToPath(`/members/${user.id}`)}
              trailing={
                <button
                  type="button"
                  onClick={handleLogout}
                  className="p-1.5 rounded-xl text-[#434655] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                  title="Oturumu kapat"
                  aria-label="Oturumu kapat"
                >
                  <span className="material-symbols-outlined text-[19px]">logout</span>
                </button>
              }
            />
          )}
        </div>
      </div>
    );
  };

  const activeBreadcrumb =
    route.section === 'unit' && currentUnit
      ? `${currentUnit.name.replace(' Koordinatörlüğü', '')} · ${
          currentUnitBlueprint?.modules.find((m) => m.id === route.unitModule)?.label || 'Genel Bakış'
        }`
      : route.section === 'members' && route.memberId
        ? 'Üye Profili'
        : SECTION_LABELS[route.section];

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden flex bg-[#F7F5F0] dark:bg-[#0D1117] text-[#1A1C1C] dark:text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 h-full transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/50 backdrop-blur-xs"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside className="w-72 h-full cmp-modal-enter" onClick={(e) => e.stopPropagation()}>
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col lg:h-full lg:overflow-hidden">
        {/* Sticky Topbar (64px) */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 border-b border-[#E5E1D8] dark:border-slate-800/80 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-sm flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800"
              aria-label="Menüyü aç"
            >
              <span className="material-symbols-outlined text-[22px]">menu</span>
            </button>
            <nav aria-label="Konum" className="flex items-center gap-2 text-xs text-[#434655] dark:text-slate-400 truncate">
              <button
                type="button"
                onClick={() => navigateToPath('/dashboard')}
                className="hidden sm:inline font-medium hover:text-[#1A1C1C] dark:hover:text-white cursor-pointer"
              >
                ÇMP Core
              </button>
              <span className="hidden sm:inline text-[#E8E8E8] dark:text-slate-700">/</span>
              <span className="font-semibold text-sm text-[#1A1C1C] dark:text-white truncate">{activeBreadcrumb}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="h-9 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F3F3F3] dark:bg-slate-900 text-xs text-[#434655] dark:text-slate-400 hover:border-[#004AC6]/40 flex items-center gap-2 cursor-pointer"
              aria-label="Küresel arama"
            >
              <span className="material-symbols-outlined text-[17px]">search</span>
              <span className="hidden sm:inline">Ara...</span>
              <span className="hidden md:inline font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700">
                ⌘K
              </span>
            </button>

            {!isAdvisory && (
              <button
                type="button"
                onClick={handleQuickCreateTask}
                className="h-9 px-3.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-xs cursor-pointer"
              >
                <span className="material-symbols-outlined text-[17px]">add</span>
                <span className="hidden sm:inline">Yeni Görev</span>
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                const currentPath =
                  typeof window !== 'undefined' ? window.location.pathname || '/dashboard' : '/dashboard';
                const existing = favorites.find((f) => f.path === currentPath);
                if (existing) {
                  await apiRequest(`/favorites/${existing.id}`, { method: 'DELETE' }).catch(() => {});
                  setFavorites((prev) => prev.filter((x) => x.id !== existing.id));
                } else {
                  const res = await apiRequest<{ favorite?: any }>('/favorites', {
                    method: 'POST',
                    body: {
                      entityType: 'page',
                      entityId: 0,
                      title: activeBreadcrumb,
                      path: currentPath,
                    },
                  }).catch(() => null);
                  if (res?.favorite) {
                    setFavorites((prev) => [res.favorite, ...prev.filter((x) => x.id !== res.favorite.id)]);
                  }
                }
              }}
              className="h-9 w-9 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              aria-label="Bu sayfayı favorilere ekle veya kaldır"
              title="Bu sayfayı favorilere sabitle"
            >
              <span
                className={`material-symbols-outlined text-[19px] ${
                  favorites.some((f) => f.path === (typeof window !== 'undefined' ? window.location.pathname : ''))
                    ? 'text-amber-500'
                    : ''
                }`}
              >
                star
              </span>
            </button>

            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-expanded={notifOpen}
                className="h-9 w-9 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center justify-center relative cursor-pointer"
                aria-label="Bildirimler"
              >
                <span className="material-symbols-outlined text-[19px]">notifications</span>
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Bildirimler"
                  className="absolute right-0 mt-2 w-[min(92vw,380px)] bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl shadow-xl z-40 overflow-hidden cmp-dropdown"
                >
                  <div className="px-4 py-3 border-b border-[#E8E8E8] dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-bold text-[#1A1C1C] dark:text-white">
                      Bildirimler {unreadCount > 0 ? `(${unreadCount})` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleMarkNotificationsRead();
                          }}
                          className="text-[#004AC6] dark:text-blue-400 hover:underline font-medium cursor-pointer"
                        >
                          Tümünü okundu yap
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Bildirim panelini kapat"
                        className="p-0.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#E8E8E8] dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-xs text-center text-[#434655] dark:text-slate-400">
                        Yeni bildiriminiz bulunmuyor.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <NotificationItem
                          key={n.id}
                          title={n.title}
                          message={n.message}
                          timestamp={formatIstanbulDate(n.createdAt, true)}
                          isRead={Boolean(n.isRead)}
                          onClick={() => {
                            if (n.linkPath) navigateToPath(n.linkPath);
                            setNotifOpen(false);
                          }}
                        />
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="h-9 w-9 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              aria-label={darkMode ? 'Açık tema' : 'Koyu tema'}
            >
              <span className="material-symbols-outlined text-[19px]">
                {darkMode ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
          </div>
        </header>

        {/* Scrollable Content Viewport */}
        <main className="flex-1 lg:overflow-y-auto">
          <div className="p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto min-h-[calc(100%-88px)]">
            <WorkspaceErrorBoundary
              resetKey={`${route.section}:${route.unitSlug || ''}:${route.unitModule}:${route.memberId || ''}`}
              onGoDashboard={() => navigateToPath('/dashboard')}
            >
              <div
                key={`${route.section}:${route.unitSlug || ''}:${route.unitModule}:${route.memberId || ''}`}
                className="cmp-page-enter"
              >
                <Suspense fallback={<WorkspaceSkeleton />}>
              {route.section === 'overview' && (
                <OverviewDashboard
                  user={user}
                  dashboardPersona={authContext.dashboardPersona}
                  onNavigatePath={navigateToPath}
                  onQuickCreateTask={handleQuickCreateTask}
                />
              )}

              {route.section === 'unit' && route.unitSlug && (
                <UnitWorkspaceView
                  unitSlug={route.unitSlug}
                  activeModule={route.unitModule}
                  currentUser={user}
                  users={users}
                  allUnits={units}
                  onSelectModule={(mod) =>
                    navigateToSection('unit', { unitSlug: route.unitSlug!, unitModule: mod })
                  }
                  onNavigatePath={navigateToPath}
                />
              )}

              {route.section === 'connect' && (
                <ConnectWorkspace currentUser={user} users={users} units={units} />
              )}

              {route.section === 'tasks' && (
                <TasksWorkspace
                  currentUser={user}
                  units={units}
                  users={users}
                  initialUnitFilter={taskUnitPreset}
                  initialOpenTaskId={openTaskId}
                  triggerNewModal={newTaskSignal}
                  onTasksChanged={() => void refreshCoreData(false)}
                  onNavigatePath={navigateToPath}
                />
              )}

              {route.section === 'timeline' && (
                <TimelineWorkspace units={units} onNavigatePath={navigateToPath} />
              )}

              {route.section === 'calendar' && (
                <CalendarWorkspace units={units} isExecutive={isExec} onNavigatePath={navigateToPath} />
              )}

              {route.section === 'diagrams' &&
                (canManageDiagrams ? (
                  <DiagramsWorkspace
                    onOpenMemberProfile={(uid) => navigateToPath(`/members/${uid}`)}
                    onOpenUnit={(slug) => navigateToPath(`/units/${slug}`)}
                  />
                ) : (
                  <div className="bg-white dark:bg-[#111622] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
                    <span className="material-symbols-outlined text-[36px] text-[#004AC6]">lock</span>
                    <h2 className="text-lg font-bold text-[#1A1C1C] dark:text-white">
                      Yetki Sınırlaması: Organizasyon & Teşkilat Şemaları
                    </h2>
                    <p className="text-sm text-[#434655] dark:text-slate-400 max-w-lg mx-auto">
                      Organizasyon ve teşkilat şemaları yalnızca Genel Sanat Yönetmeni ve İnsan Kaynakları Koordinatörü tarafından görüntülenebilir ve düzenlenebilir.
                    </p>
                  </div>
                ))}

              {route.section === 'funding' && (
                <FundingOpportunitiesWorkspace units={units} isExecutive={isExec} />
              )}

              {route.section === 'artist_portal' && <ArtistPortalWorkspace />}

              {route.section === 'accessibility' && <AccessibilityCenterWorkspace />}

              {route.section === 'knowledge_graph' && (
                <KnowledgeGraphWorkspace onNavigateEntity={handleNavigateEntity} />
              )}

              {ENTERPRISE_SECTIONS.has(route.section) && (
                <EnterpriseModulesWorkspace section={route.section as EnterpriseSection} users={users} />
              )}

              {(route.section === 'projects' || route.section === 'events' || route.section === 'surveys') && (
                <ProjectsEventsSurveysWorkspace mode={route.section} units={units} />
              )}

              {route.section === 'mail' && <MailCenterWorkspace units={units} />}

              {route.section === 'governance' && (
                <GovernanceWorkspace
                  currentUser={user}
                  canManageUsers={canManageUsers}
                  units={units}
                  users={users}
                  initialUnitId={governanceUnitPreset}
                  onRefreshCore={() => refreshCoreData(false)}
                />
              )}

              {route.section === 'secretariat' && (
                <SecretariatWorkspace
                  currentUser={user}
                  units={units}
                  onTaskCreated={() => void refreshCoreData(false)}
                  onNavigatePath={navigateToPath}
                />
              )}

              {route.section === 'ensemble' && <EnsembleWorkspace users={users} />}

              {(route.section === 'members' ||
                route.section === 'knowledge' ||
                route.section === 'relations' ||
                route.section === 'analytics' ||
                route.section === 'assets' ||
                route.section === 'resources') && (
                <InstitutionalSystemsWorkspace
                  section={route.section}
                  currentUserId={user.id}
                  isExecutive={isExec}
                  units={units}
                  selectedMemberId={route.section === 'members' ? route.memberId ?? null : null}
                  onSelectMember={(memberId) =>
                    navigateToPath(memberId ? `/members/${memberId}` : '/members')
                  }
                />
              )}

              {route.section === 'automation' && <AutomationCenterWorkspace />}

              {route.section === 'settings' && (
                <SettingsControlWorkspace
                  currentUser={user}
                  canManageUsers={canManageUsers}
                  darkMode={darkMode}
                  onToggleDarkMode={() => setDarkMode((d) => !d)}
                  reducedMotion={reducedMotion}
                  onToggleReducedMotion={() => setReducedMotion((m) => !m)}
                  onNavigatePath={navigateToPath}
                />
              )}

              {(route.section === 'announcements' ||
                route.section === 'documents' ||
                route.section === 'recognition' ||
                route.section === 'intelligence' ||
                route.section === 'audit') && (
                <SharedModulesWorkspace
                  mode={route.section}
                  currentUser={user}
                  units={units}
                  users={users}
                  systemStatus={systemStatus}
                  onNavigatePath={navigateToPath}
                />
              )}
                </Suspense>
              </div>
            </WorkspaceErrorBoundary>
          </div>

          <div className="max-w-[1440px] w-full mx-auto">
            <InstitutionalFooter version={systemStatus.version} onNavigate={navigateToPath} />
          </div>
        </main>
      </div>

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigatePath={navigateToPath}
      />

      {/* Non-dismissible Forced Password Update Gate */}
      {Boolean(user.mustResetPassword) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Zorunlu Parola Güncellemesi"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPwError(null);
              if (pwNext.length < 8) {
                setPwError('Yeni parola en az 8 karakter olmalıdır.');
                return;
              }
              if (pwNext !== pwConfirm) {
                setPwError('Yeni parolalar eşleşmiyor.');
                return;
              }
              setPwSaving(true);
              try {
                await apiRequest('/auth/change-password', {
                  method: 'POST',
                  body: { currentPassword: pwCurrent, newPassword: pwNext },
                });
                setPwCurrent('');
                setPwNext('');
                setPwConfirm('');
                setAuthContext((prev) =>
                  prev ? { ...prev, user: { ...prev.user, mustResetPassword: false } } : null,
                );
              } catch (err: any) {
                setPwError(err?.message || 'Parola güncellenemedi.');
              } finally {
                setPwSaving(false);
              }
            }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#161B22] border border-[#E5E1D8] dark:border-slate-700 p-6 shadow-2xl space-y-4 cmp-modal-enter"
          >
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#004AC6] dark:text-blue-400">
                HESAP GÜVENLİĞİ
              </p>
              <h2 className="text-lg font-bold text-[#1A1C1C] dark:text-white mt-1">
                Parolanızı Güncellemeniz Gerekiyor
              </h2>
              <p className="text-xs text-[#4A4E5A] dark:text-slate-300 mt-1 leading-relaxed">
                Hesabınız için zorunlu parola yenileme tanımlanmıştır. Devam etmek için mevcut parolanızı doğrulayıp yeni bir parola belirleyin.
              </p>
            </div>

            {pwError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                {pwError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#1A1C1C] dark:text-slate-200 mb-1">Mevcut Parola</label>
                <input
                  type="password"
                  required
                  value={pwCurrent}
                  onChange={(e) => setPwCurrent(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 text-[#1A1C1C] dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1A1C1C] dark:text-slate-200 mb-1">
                  Yeni Parola (en az 8 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwNext}
                  onChange={(e) => setPwNext(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 text-[#1A1C1C] dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1A1C1C] dark:text-slate-200 mb-1">
                  Yeni Parola (Tekrar)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwConfirm}
                  onChange={(e) => setPwConfirm(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 text-[#1A1C1C] dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="h-9 px-3 rounded-xl border border-[#E5E1D8] dark:border-slate-700 text-xs font-medium text-[#4A4E5A] dark:text-slate-300 hover:bg-[#EFECE4]/60 cursor-pointer"
              >
                Oturumu Kapat
              </button>
              <button
                type="submit"
                disabled={pwSaving}
                className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {pwSaving ? 'Kaydediliyor...' : 'Parolayı Güncelle'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
