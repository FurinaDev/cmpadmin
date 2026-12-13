import type { UnitModuleId } from '../domain/moduleRegistry.ts';

export type AppSection =
  | 'overview'
  | 'tasks'
  | 'works'
  | 'connect'
  | 'unit'
  | 'projects'
  | 'events'
  | 'surveys'
  | 'mail'
  | 'governance'
  | 'secretariat'
  | 'approvals'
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
  | 'timeline'
  | 'journey'
  | 'roadmap'
  | 'sg_desk'
  | 'parantez'
  | 'ventures'
  | 'legal';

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
  works: 'works',
  timeline: 'timeline',
  journey: 'journey',
  yolculuk: 'journey',
  roadmap: 'roadmap',
  'yol-haritasi': 'roadmap',
  connect: 'connect',
  projects: 'projects',
  events: 'events',
  surveys: 'surveys',
  mail: 'mail',
  governance: 'governance',
  secretariat: 'secretariat',
  approvals: 'approvals',
  onaylar: 'approvals',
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
  'sg-desk': 'sg_desk',
  sg_desk: 'sg_desk',
  parantez: 'parantez',
  ventures: 'ventures',
  girisimler: 'ventures',
  legal: 'legal',
  hukuk: 'legal',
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
  if (route.section === 'sg_desk') return '/sg-desk';
  return `/${route.section}`;
}

export const SECTION_LABELS: Record<AppSection, string> = {
  overview: 'Ana Sayfa',
  tasks: 'İşler',
  works: 'İşler · Çalışmalar',
  connect: 'ÇMP Connect',
  unit: 'Koordinatörlük Çalışma Alanı',
  projects: 'İşler · Çalışmalar',
  events: 'İşler · Etkinlikler',
  surveys: 'Anketler & Müsaitlik',
  mail: 'E-posta',
  governance: 'Ekip',
  secretariat: 'Yürütme Kurulu',
  approvals: 'Onay Merkezi',
  ensemble: 'Ensemble Consensus',
  calendar: 'Takvim',
  announcements: 'Resmi Duyurular',
  documents: 'Belgeler',
  recognition: 'Katkı & Takdir',
  intelligence: 'CMP Intelligence',
  audit: 'Denetim Kayıtları',
  members: 'Ekip',
  knowledge: 'Bilgi Bankası',
  relations: 'İlişkiler (CRM)',
  analytics: 'Etki & Analitik',
  assets: 'Dijital Varlık & Telif',
  resources: 'Kaynak & Salon',
  automation: 'Otomasyon Merkezi',
  settings: 'Ayarlar & Yönetim',
  diagrams: 'Organizasyon Şemaları',
  funding: 'İşler · Fon & Hibeler',
  artist_portal: 'Sanatçı & Besteci Portalı',
  accessibility: 'Erişilebilirlik Merkezi',
  knowledge_graph: 'Bilgi Grafiği',
  contracts: 'Sözleşmeler',
  budget: 'Bütçe & Mali Takip',
  open_calls: 'İşler · Açık Çağrılar',
  production_lifecycle: 'İşler · Prodüksiyonlar',
  media_archive: 'Medya Arşivi',
  volunteers: 'Gönüllü Operasyonları',
  strategy: 'Stratejik Plan',
  risks: 'Risk & Uyum',
  helpdesk: 'İç Destek Merkezi',
  templates: 'Şablon & Dışa Aktarım',
  timeline: 'Kurumsal İlerleme',
  journey: "CMP'nin Yolculuğu",
  roadmap: 'CMP OS Yol Haritası',
  sg_desk: 'Genel Sekreterlik Masası',
  parantez: 'Parantez Derneği',
  ventures: 'Girişimler Merkezi',
  legal: 'Hukuki Danışmanlık',
};
