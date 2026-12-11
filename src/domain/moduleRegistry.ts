import type { DelegatedPermissionKey } from './types.ts';

export type UnitModuleId =
  | 'overview'
  | 'tasks'
  | 'connect'
  | 'calendar'
  | 'meetings'
  | 'documents'
  | 'mail'
  | 'surveys'
  | 'content_studio'
  | 'hr_applications'
  | 'artistic_repertoire'
  | 'artistic_open_calls'
  | 'ensemble_bridge'
  | 'event_productions'
  | 'project_portfolio';

export interface UnitModuleNavItem {
  id: UnitModuleId;
  label: string;
  shortDescription: string;
  category: 'core' | 'specialized' | 'communication';
  requiredPermission?: DelegatedPermissionKey;
  confidential?: boolean;
}

export interface UnitWidgetSpec {
  id: string;
  title: string;
  metricKey: string;
  subtitle: string;
}

export interface UnitWorkspaceBlueprint {
  slug: string;
  shortTitle: string;
  tagline: string;
  accentHex: string;
  officialMailbox: string;
  defaultChannelSlug: string;
  primaryWorkflowLabel: string;
  modules: UnitModuleNavItem[];
  widgets: UnitWidgetSpec[];
}

const SHARED_CORE_MODULES: UnitModuleNavItem[] = [
  {
    id: 'overview',
    label: 'Birim Özeti',
    shortDescription: 'Birim göstergeleri, aktif odak alanları ve ekip durumu',
    category: 'core',
  },
  {
    id: 'tasks',
    label: 'Birim Görevleri',
    shortDescription: 'Koordinatörlüğe ait görevler, kontrol listeleri ve teslimler',
    category: 'core',
    requiredPermission: 'view_tasks',
  },
  {
    id: 'connect',
    label: 'Birim Sohbeti',
    shortDescription: 'Birim içi özel CMP Connect iletişim kanalı',
    category: 'communication',
  },
  {
    id: 'calendar',
    label: 'Birim Takvimi',
    shortDescription: 'Birim içi takvim, teslim tarihleri ve toplantılar',
    category: 'core',
    requiredPermission: 'view_calendar',
  },
  {
    id: 'meetings',
    label: 'Birim Toplantıları',
    shortDescription: 'Gündem, tutanak ve aksiyon kayıtları',
    category: 'core',
  },
  {
    id: 'documents',
    label: 'Birim Belgeleri',
    shortDescription: 'Birim içi doküman arşivi ve dosya paylaşımları',
    category: 'core',
  },
  {
    id: 'mail',
    label: 'Birim E-posta',
    shortDescription: 'Resmi birim posta kutusu ve onaylı yanıt akışı',
    category: 'communication',
  },
];

export const UNIT_BLUEPRINTS: Record<string, UnitWorkspaceBlueprint> = {
  'kurumsal-iletisim': {
    slug: 'kurumsal-iletisim',
    shortTitle: 'Kurumsal İletişim',
    tagline: 'İçerik stüdyosu, basın ilişkileri, kampanya takvimi ve marka dili koordinasyonu.',
    accentHex: '#8C3B2B',
    officialMailbox: 'iletisim@cagdasmuzik.com',
    defaultChannelSlug: 'birim-kurumsal-iletisim',
    primaryWorkflowLabel: 'İçerik Stüdyosu Akışı',
    modules: [
      SHARED_CORE_MODULES[0],
      {
        id: 'content_studio',
        label: 'İçerik Stüdyosu & Basın',
        shortDescription: 'Fikir → Taslak → İnceleme → Onay → Planlandı → Yayında akışı',
        category: 'specialized',
      },
      ...SHARED_CORE_MODULES.slice(1),
      {
        id: 'surveys',
        label: 'İletişim Anketleri',
        shortDescription: 'İzleyici ve ekip iletişim geri bildirim formları',
        category: 'specialized',
      },
    ],
    widgets: [
      { id: 'w-content', title: 'İçerik Hattı', metricKey: 'contentPipeline', subtitle: 'Onay bekleyen ve planlanan yayınlar' },
      { id: 'w-tasks', title: 'Açık Görevler', metricKey: 'openTasks', subtitle: 'İletişim ekibi teslimleri' },
      { id: 'w-mail', title: 'Gelen E-posta', metricKey: 'mailboxCount', subtitle: 'iletisim@cagdasmuzik.com' },
      { id: 'w-docs', title: 'Marka & Basın Kiti', metricKey: 'documentCount', subtitle: 'Kurumsal şablon ve belgeler' },
    ],
  },

  'insan-kaynaklari': {
    slug: 'insan-kaynaklari',
    shortTitle: 'İnsan Kaynakları',
    tagline: 'Gönüllü başvuruları, KVKK uyumlu oryantasyon, yetkinlik envanteri ve gönüllü takdiri.',
    accentHex: '#2E5A4C',
    officialMailbox: 'ik@cagdasmuzik.com',
    defaultChannelSlug: 'birim-insan-kaynaklari',
    primaryWorkflowLabel: 'Gönüllü Başvuru & Oryantasyon',
    modules: [
      SHARED_CORE_MODULES[0],
      {
        id: 'hr_applications',
        label: 'Gönüllü Başvuruları (Gizli)',
        shortDescription: 'Başvuru değerlendirme, mülakat ve oryantasyon kontrol listesi',
        category: 'specialized',
        confidential: true,
      },
      {
        id: 'surveys',
        label: 'Ekip & Gönüllü Anketleri',
        shortDescription: 'Memnuniyet, müsaitlik ve geri bildirim anketleri',
        category: 'specialized',
      },
      ...SHARED_CORE_MODULES.slice(1),
    ],
    widgets: [
      { id: 'w-hr', title: 'Aktif Başvurular', metricKey: 'hrApplications', subtitle: 'Değerlendirme ve oryantasyon sürecinde' },
      { id: 'w-tasks', title: 'Açık İK Görevleri', metricKey: 'openTasks', subtitle: 'Oryantasyon ve sertifika akışları' },
      { id: 'w-members', title: 'Birim Ekibi', metricKey: 'memberCount', subtitle: 'Aktif İK üyeleri' },
      { id: 'w-mail', title: 'İK Posta Kutusu', metricKey: 'mailboxCount', subtitle: 'ik@cagdasmuzik.com' },
    ],
  },

  sanat: {
    slug: 'sanat',
    shortTitle: 'Sanat Koordinatörlüğü',
    tagline: 'Sezon programlaması, çağdaş repertuvar arşivi, açık çağrılar ve Ensemble Consensus yönetimi.',
    accentHex: '#1D3557',
    officialMailbox: 'sanat@cagdasmuzik.com',
    defaultChannelSlug: 'birim-sanat',
    primaryWorkflowLabel: 'Repertuvar & Açık Çağrılar',
    modules: [
      SHARED_CORE_MODULES[0],
      {
        id: 'artistic_repertoire',
        label: 'Repertuvar Arşivi',
        shortDescription: 'Sezon eser seçkisi, çalgılama ve Sanat Kurulu incelemeleri',
        category: 'specialized',
      },
      {
        id: 'artistic_open_calls',
        label: 'Açık Çağrılar',
        shortDescription: 'Besteci, icracı ve çağdaş müzik iş birliği çağrıları',
        category: 'specialized',
      },
      {
        id: 'ensemble_bridge',
        label: 'Ensemble Consensus',
        shortDescription: 'Prodüksiyon çalışma alanına, partitürlere ve provalara geçiş',
        category: 'specialized',
      },
      ...SHARED_CORE_MODULES.slice(1),
    ],
    widgets: [
      { id: 'w-rep', title: 'Repertuvar Eserleri', metricKey: 'repertoireCount', subtitle: 'Seçili ve incelemedeki eserler' },
      { id: 'w-calls', title: 'Açık Çağrılar', metricKey: 'openCallsCount', subtitle: 'Aktif başvuru dönemleri' },
      { id: 'w-tasks', title: 'Sanat Görevleri', metricKey: 'openTasks', subtitle: 'Program ve kurul teslimleri' },
      { id: 'w-mail', title: 'Sanat Posta Kutusu', metricKey: 'mailboxCount', subtitle: 'sanat@cagdasmuzik.com' },
    ],
  },

  'etkinlik-yonetimi': {
    slug: 'etkinlik-yonetimi',
    shortTitle: 'Etkinlik Yönetimi',
    tagline: 'Konser ve festival prodüksiyonu, Run of Show, teknik rider ve erişilebilir etkinlik operasyonları.',
    accentHex: '#9A6324',
    officialMailbox: 'etkinlik@cagdasmuzik.com',
    defaultChannelSlug: 'birim-etkinlik-yonetimi',
    primaryWorkflowLabel: 'Etkinlik & Run of Show',
    modules: [
      SHARED_CORE_MODULES[0],
      {
        id: 'event_productions',
        label: 'Etkinlik & Run of Show',
        shortDescription: 'Konser akışı, teknik rider ve erişilebilirlik kontrol listesi',
        category: 'specialized',
      },
      {
        id: 'surveys',
        label: 'Müsaitlik & Geri Bildirim',
        shortDescription: 'Saha ekibi müsaitlik anketleri ve etkinlik değerlendirmeleri',
        category: 'specialized',
      },
      ...SHARED_CORE_MODULES.slice(1),
    ],
    widgets: [
      { id: 'w-events', title: 'Planlanan Etkinlikler', metricKey: 'eventsCount', subtitle: 'Konser, atölye ve paneller' },
      { id: 'w-tasks', title: 'Operasyon Görevleri', metricKey: 'openTasks', subtitle: 'Teknik ve saha hazırlıkları' },
      { id: 'w-mail', title: 'Etkinlik Posta Kutusu', metricKey: 'mailboxCount', subtitle: 'etkinlik@cagdasmuzik.com' },
      { id: 'w-docs', title: 'Rider & Kontrol Belgeleri', metricKey: 'documentCount', subtitle: 'Mekân ve erişilebilirlik dosyaları' },
    ],
  },

  'proje-yonetimi': {
    slug: 'proje-yonetimi',
    shortTitle: 'Proje Yönetimi',
    tagline: 'Hibe ve fon çağrıları, proje portföyü, kilometre taşları, bütçe takibi ve etki raporlaması.',
    accentHex: '#4A3F7A',
    officialMailbox: 'proje@cagdasmuzik.com',
    defaultChannelSlug: 'birim-proje-yonetimi',
    primaryWorkflowLabel: 'Proje Portföyü & Hibe Takibi',
    modules: [
      SHARED_CORE_MODULES[0],
      {
        id: 'project_portfolio',
        label: 'Proje Portföyü & Hibeler',
        shortDescription: 'Kilometre taşları, bütçe gerçekleşmesi ve fon raporlaması',
        category: 'specialized',
      },
      ...SHARED_CORE_MODULES.slice(1),
      {
        id: 'surveys',
        label: 'Etki Değerlendirme Anketleri',
        shortDescription: 'Proje sosyal etki ve paydaş anketleri',
        category: 'specialized',
      },
    ],
    widgets: [
      { id: 'w-projects', title: 'Aktif Projeler', metricKey: 'projectsCount', subtitle: 'Fon, hibe ve kurumsal projeler' },
      { id: 'w-tasks', title: 'Proje Görevleri', metricKey: 'openTasks', subtitle: 'Başvuru ve raporlama teslimleri' },
      { id: 'w-mail', title: 'Proje Posta Kutusu', metricKey: 'mailboxCount', subtitle: 'proje@cagdasmuzik.com' },
      { id: 'w-docs', title: 'Kanıt & Fon Arşivi', metricKey: 'documentCount', subtitle: 'Başvuru ve rapor ekleri' },
    ],
  },
};

/**
 * Resolves a unit workspace blueprint dynamically for both canonical units and future newly-created units.
 */
export function resolveUnitBlueprint(unit: {
  slug: string;
  name: string;
  description?: string;
  officialEmail?: string;
}): UnitWorkspaceBlueprint {
  const known = UNIT_BLUEPRINTS[unit.slug];
  if (known) return known;

  return {
    slug: unit.slug,
    shortTitle: unit.name.replace(/\s*Koordinatörlüğü$/i, ''),
    tagline: unit.description || 'Kurumsal koordinatörlük çalışma alanı.',
    accentHex: '#334155',
    officialMailbox: unit.officialEmail || `${unit.slug}@cagdasmuzik.com`,
    defaultChannelSlug: `birim-${unit.slug}`,
    primaryWorkflowLabel: 'Birim Operasyonları',
    modules: [...SHARED_CORE_MODULES, {
      id: 'project_portfolio',
      label: 'Birim Projeleri',
      shortDescription: 'Bu birime bağlı proje ve teslimatlar',
      category: 'specialized',
    }],
    widgets: [
      { id: 'w-tasks', title: 'Açık Görevler', metricKey: 'openTasks', subtitle: 'Birim görev takibi' },
      { id: 'w-members', title: 'Birim Üyeleri', metricKey: 'memberCount', subtitle: 'Atanmış ekip üyeleri' },
      { id: 'w-docs', title: 'Birim Belgeleri', metricKey: 'documentCount', subtitle: 'Doküman arşivi' },
      { id: 'w-mail', title: 'Birim E-posta', metricKey: 'mailboxCount', subtitle: unit.officialEmail || 'Yapılandırılmadı' },
    ],
  };
}
