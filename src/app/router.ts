import type { UnitModuleId } from '../domain/moduleRegistry.ts';

export type AppSection =
  | 'overview'
  | 'tasks'
  | 'connect'
  | 'unit'
  | 'projects'
  | 'events'
  | 'surveys'
  | 'mail'
  | 'governance'
  | 'secretariat'
  | 'ensemble'
  | 'calendar'
  | 'announcements'
  | 'documents'
  | 'recognition'
  | 'intelligence'
  | 'audit'
  | 'members'
  | 'knowledge'
  | 'relations'
  | 'analytics'
  | 'assets'
  | 'resources'
  | 'automation'
  | 'settings'
  | 'diagrams'
  | 'funding'
  | 'artist_portal'
  | 'accessibility'
  | 'knowledge_graph'
  | 'contracts'
  | 'budget'
  | 'open_calls'
  | 'production_lifecycle'
  | 'media_archive'
  | 'volunteers'
  | 'strategy'
  | 'risks'
  | 'helpdesk'
  | 'templates'
  | 'timeline';

export interface ParsedRoute {
  section: AppSection;
  unitSlug: string | null;
  unitModule: UnitModuleId;
  memberId?: number | null;
}

const PATH_TO_SECTION: Record<string, AppSection> = {
  '': 'overview',
  dashboard: 'overview',
  overview: 'overview',
  tasks: 'tasks',
  timeline: 'timeline',
  connect: 'connect',
  projects: 'projects',
  events: 'events',
  surveys: 'surveys',
  mail: 'mail',
  governance: 'governance',
  secretariat: 'secretariat',
  ensemble: 'ensemble',
  calendar: 'calendar',
  announcements: 'announcements',
  documents: 'documents',
  recognition: 'recognition',
  intelligence: 'intelligence',
  audit: 'audit',
  members: 'members',
  knowledge: 'knowledge',
  relations: 'relations',
  analytics: 'analytics',
  assets: 'assets',
  resources: 'resources',
  automation: 'automation',
  settings: 'settings',
  diagrams: 'diagrams',
  funding: 'funding',
  'artist-portal': 'artist_portal',
  artist_portal: 'artist_portal',
  accessibility: 'accessibility',
  'knowledge-graph': 'knowledge_graph',
  knowledge_graph: 'knowledge_graph',
  contracts: 'contracts',
  budget: 'budget',
  'open-calls': 'open_calls',
  open_calls: 'open_calls',
  'production-lifecycle': 'production_lifecycle',
  production_lifecycle: 'production_lifecycle',
  productions: 'production_lifecycle',
  'media-archive': 'media_archive',
  media_archive: 'media_archive',
  media: 'media_archive',
  volunteers: 'volunteers',
  strategy: 'strategy',
  risks: 'risks',
  helpdesk: 'helpdesk',
  support: 'helpdesk',
  'support-tickets': 'helpdesk',
  users: 'governance',
  templates: 'templates',
};

const VALID_UNIT_MODULES = new Set<UnitModuleId>([
  'overview',
  'tasks',
  'connect',
  'calendar',
  'meetings',
  'documents',
  'mail',
  'surveys',
  'content_studio',
  'hr_applications',
  'artistic_repertoire',
  'artistic_open_calls',
  'ensemble_bridge',
  'event_productions',
  'project_portfolio',
]);

export function parseRoute(pathname: string): ParsedRoute {
  const segments = pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);

  if (segments[0] === 'units' && segments[1]) {
    const modCandidate = (segments[2] || 'overview') as UnitModuleId;
    return {
      section: 'unit',
      unitSlug: decodeURIComponent(segments[1]),
      unitModule: VALID_UNIT_MODULES.has(modCandidate) ? modCandidate : 'overview',
      memberId: null,
    };
  }

  if (segments[0] === 'members' && segments[1] && /^\d+$/.test(segments[1])) {
    return {
      section: 'members',
      unitSlug: null,
      unitModule: 'overview',
      memberId: Number(segments[1]),
    };
  }

  const section = PATH_TO_SECTION[segments[0] || ''] || 'overview';
  return {
    section,
    unitSlug: null,
    unitModule: 'overview',
    memberId: null,
  };
}

export function buildRoutePath(route: Partial<ParsedRoute> & { section: AppSection }): string {
  if (route.section === 'unit' && route.unitSlug) {
    const mod = route.unitModule && route.unitModule !== 'overview' ? `/${route.unitModule}` : '';
    return `/units/${encodeURIComponent(route.unitSlug)}${mod}`;
  }
  if (route.section === 'members' && route.memberId) {
    return `/members/${route.memberId}`;
  }
  if (route.section === 'overview') return '/dashboard';
  if (route.section === 'artist_portal') return '/artist-portal';
  if (route.section === 'knowledge_graph') return '/knowledge-graph';
  if (route.section === 'open_calls') return '/open-calls';
  if (route.section === 'production_lifecycle') return '/production-lifecycle';
  if (route.section === 'media_archive') return '/media-archive';
  return `/${route.section}`;
}

export const SECTION_LABELS: Record<AppSection, string> = {
  overview: 'Genel Durum',
  tasks: 'Görevler',
  connect: 'ÇMP Connect',
  unit: 'Koordinatörlük Çalışma Alanı',
  projects: 'Projeler & Hibeler',
  events: 'Etkinlikler & QR Check-In',
  surveys: 'Anketler & Müsaitlik',
  mail: 'Kurumsal E-posta Merkezi',
  governance: 'Birimler & Yetkiler',
  secretariat: 'Yürütme Kurulu & Sekreterlik',
  ensemble: 'Ensemble Consensus',
  calendar: 'Kurumsal Takvim',
  announcements: 'Resmi Duyurular',
  documents: 'Belge Kütüphanesi',
  recognition: 'Katkı & Takdir',
  intelligence: 'CMP Intelligence',
  audit: 'Denetim Kayıtları',
  members: 'Üye Dizini & Profil',
  knowledge: 'Bilgi Bankası & Rehberler',
  relations: 'İlişki Yönetimi (CRM)',
  analytics: 'Etki & Analitik',
  assets: 'Dijital Varlık & Telif',
  resources: 'Kaynak & Enstrüman',
  automation: 'Otomasyon Merkezi',
  settings: 'Ayarlar & Sistem Kontrolü',
  diagrams: 'Organizasyon & Teşkilat Şemaları',
  funding: 'Kaynak Geliştirme & Fon Takibi',
  artist_portal: 'Sanatçı & Besteci Portalı',
  accessibility: 'Erişilebilirlik Merkezi',
  knowledge_graph: 'Kurumsal Bilgi Grafiği',
  contracts: 'Sözleşmeler & Telif Hakları',
  budget: 'Bütçe & Mali Takip',
  open_calls: 'Açık Çağrılar & Kör Jüri',
  production_lifecycle: 'Sanatsal Prodüksiyon Yaşam Döngüsü',
  media_archive: 'Medya & Performans Arşivi',
  volunteers: 'Gönüllü Operasyonları',
  strategy: 'Stratejik Plan & Hedefler',
  risks: 'Risk & Uyum Kayıtları',
  helpdesk: 'İç Destek Merkezi',
  templates: 'Şablon, Özel Alan & Dışa Aktarım',
  timeline: 'Kurumsal İlerleme',
};
