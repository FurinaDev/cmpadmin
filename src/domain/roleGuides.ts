import type { DashboardPersona, GlobalRole } from './types.ts';

export interface RoleGuideStep {
  title: string;
  description: string;
  path: string;
  cta: string;
}

export interface RoleOnboardingGuide {
  roleKey: string;
  roleLabel: string;
  welcomeTitle: string;
  summary: string;
  steps: RoleGuideStep[];
  shortcuts: { keys: string; label: string }[];
}

export function getRoleOnboardingGuide(
  persona: DashboardPersona,
  globalRole: GlobalRole,
): RoleOnboardingGuide {
  const baseShortcuts = [
    { keys: '⌘K / Ctrl+K', label: 'Evrensel Kurumsal Arama' },
    { keys: 'Esc', label: 'Açık pencereyi kapat' },
  ];

  if (globalRole === 'advisory_board' || persona === 'advisory_board') {
    return {
      roleKey: 'advisory_board',
      roleLabel: 'Bağımsız Danışma Kurulu',
      welcomeTitle: 'Bağımsız Danışma Kurulu Çalışma Alanına Hoş Geldiniz',
      summary:
        'Kurumsal duyuruları, ortak takvimi ve genel bilgi bankasını izole bir görünümde takip edebilirsiniz.',
      steps: [
        {
          title: 'Ortak Kurum Takvimini İnceleyin',
          description: 'Yaklaşan konserler, açık etkinlikler ve kurumsal takvim başlıklarını görün.',
          path: '/calendar',
          cta: 'Takvimi Aç',
        },
        {
          title: 'Resmi Duyuruları Okuyun',
          description: 'Kurum genelinde paylaşılan güncel duyuruları ve onay gerektiren bildirimleri inceleyin.',
          path: '/announcements',
          cta: 'Duyurular',
        },
        {
          title: 'Kurumsal Bilgi Bankasına Göz Atın',
          description: 'Tüzük, erişilebilirlik ilkeleri ve kurumsal rehberlere tek noktadan ulaşın.',
          path: '/knowledge',
          cta: 'Bilgi Bankası',
        },
      ],
      shortcuts: baseShortcuts,
    };
  }

  if (globalRole === 'general_artistic_director') {
    return {
      roleKey: 'general_artistic_director',
      roleLabel: 'Genel Sanat Yönetmeni',
      welcomeTitle: 'Genel Sanat Yönetmenliği Hızlı Başlangıç Rehberi',
      summary:
        'Kurum genelindeki projeleri, sanatsal üretim zincirini, bütçe gerçekleşmelerini ve yetkinize tanımlı onayları tek merkezden izleyin.',
      steps: [
        {
          title: 'Birleşik Onay ve Karar Akışını Kontrol Edin',
          description: 'Sanatsal/stratejik onay taleplerini ve Yürütme Kurulu kararlarını takip edin.',
          path: '/approvals',
          cta: 'Onay Merkezi',
        },
        {
          title: 'Sanatsal Üretim Zincirini İzleyin',
          description: 'Açık çağrılardan repertuvar, prova ve konsere uzanan tüm akışı görün.',
          path: '/ensemble',
          cta: 'Sanatsal Akış',
        },
        {
          title: 'CMP Intelligence ile Hızlı Durum Özeti Alın',
          description: 'Geciken görevler, eksik bütçeler ve yaklaşan etkinlikler için kaynaklı brifing alın.',
          path: '/intelligence',
          cta: 'CMP Intelligence',
        },
      ],
      shortcuts: baseShortcuts,
    };
  }

  if (globalRole === 'secretary_general') {
    return {
      roleKey: 'secretary_general',
      roleLabel: 'Genel Sekreterlik',
      welcomeTitle: 'Genel Sekreterlik & Yürütme Koordinasyonu Rehberi',
      summary:
        'Yürütme Kurulu toplantılarını, kararların görevlere dönüşümünü, otomasyon sağlığını ve birim kapasite dengesini yönetin.',
      steps: [
        {
          title: 'Kurul Gündemi ve Karar Defterini Yönetin',
          description: 'Toplantı tutanaklarını, oylama kurallarını ve karardan görev üretimini yönetin.',
          path: '/secretariat',
          cta: 'Yürütme Kurulu',
        },
        {
          title: 'Bütçe, Hibe ve Etki Raporlarını İzleyin',
          description: 'Proje bütçeleri, sponsorluklar ve etkinlik etki değerlendirmelerini kontrol edin.',
          path: '/funding',
          cta: 'Kaynak & Finans',
        },
        {
          title: 'Otomasyon ve Sistem Sağlığını Kontrol Edin',
          description: 'Zamanlayıcı (Cron), Google Workspace ve ortam yapılandırma durumunu izleyin.',
          path: '/automation',
          cta: 'Otomasyon Merkezi',
        },
      ],
      shortcuts: baseShortcuts,
    };
  }

  if (persona === 'unit_coordinator') {
    return {
      roleKey: 'unit_coordinator',
      roleLabel: 'Birim Koordinatörü & Yürütme Kurulu Üyesi',
      welcomeTitle: 'Birim Koordinatörü Hızlı Başlangıç Rehberi',
      summary:
        'Biriminizin görev dağılımını, gönüllü iş yükü dengesini, takvimini ve Yürütme Kurulu gündemini buradan yönetin.',
      steps: [
        {
          title: 'Birim Görevlerini ve İş Yükünü Dengeleyin',
          description: 'Açık görevleri atayın ve Üye Merkezi üzerinden ekip kapasite durumunu inceleyin.',
          path: '/tasks',
          cta: 'Görevlere Git',
        },
        {
          title: 'Onay Kuyruğunu ve Birimler Arası Talepleri İzleyin',
          description: 'Biriminize ait onay taleplerini ve diğer birimlerden gelen iş akışlarını yanıtlayın.',
          path: '/approvals',
          cta: 'Onaylar',
        },
        {
          title: 'Etkinlik ve Proje Etki Raporu Girin',
          description: 'Tamamlanan etkinliklerin katılımcı, erişilebilirlik ve geri bildirim verilerini kaydedin.',
          path: '/analytics',
          cta: 'Etki Raporları',
        },
      ],
      shortcuts: baseShortcuts,
    };
  }

  if (persona === 'unit_responsible') {
    return {
      roleKey: 'unit_responsible',
      roleLabel: 'Birim Sorumlusu',
      welcomeTitle: 'Birim Sorumlusu Çalışma Rehberi',
      summary:
        'Birim içi günlük görevleri, proje kilometre taşlarını ve etkinlik hazırlıklarını hızlı adımlarla yönetin.',
      steps: [
        {
          title: 'Günlük Görevleri ve Teslim Tarihlerini İzleyin',
          description: 'Biriminizdeki aktif işleri takip edin, geciken adımları zamanında güncelleyin.',
          path: '/tasks',
          cta: 'Görevler',
        },
        {
          title: 'Ortak ve Birim Takvimini Senkron Tutun',
          description: 'Toplantı ve etkinlik tarihlerini tüm ekip için görünür kılın.',
          path: '/calendar',
          cta: 'Takvim',
        },
        {
          title: 'Müsaitlik ve Kapasite Bilginizi Güncel Tutun',
          description: 'Haftalık gönüllü müsaitliğinizi paylaşarak adil görev dağılımını destekleyin.',
          path: '/members',
          cta: 'Kapasitem',
        },
      ],
      shortcuts: baseShortcuts,
    };
  }

  if (persona === 'ensemble_member') {
    return {
      roleKey: 'ensemble_member',
      roleLabel: 'Topluluk & Sanatçı',
      welcomeTitle: 'Ensemble Consensus Çalışma Alanına Hoş Geldiniz',
      summary:
        'Size atanan çalgı partilerini, prova takvimini ve konser hazırlık görevlerini tek ekrandan izleyin.',
      steps: [
        {
          title: 'Partisyon ve Çalgı Partilerinize Erişin',
          description: 'Onaylanmış ve Braille kontrolü tamamlanmış güncel nota sürümlerini indirin.',
          path: '/ensemble',
          cta: 'Topluluk Alanı',
        },
        {
          title: 'Prova Takvimini ve Katılımı Kontrol Edin',
          description: 'Yaklaşan grup ve genel provaları ortak takvimle birlikte takip edin.',
          path: '/calendar',
          cta: 'Takvim',
        },
        {
          title: 'Kişisel Müsaitliğinizi Güncelleyin',
          description: 'Prova ve proje planlaması için müsaitlik durumunuzu güncel tutun.',
          path: '/members',
          cta: 'Profilim',
        },
      ],
      shortcuts: baseShortcuts,
    };
  }

  return {
    roleKey: 'member',
    roleLabel: 'Gönüllü & Birim Üyesi',
    welcomeTitle: 'CMP OS Çalışma Alanına Hoş Geldiniz',
    summary:
      'Size atanan görevleri, yaklaşan etkinlikleri ve kurumsal rehberleri karmaşa olmadan tek yerden takip edin.',
    steps: [
      {
        title: 'Size Atanan Görevleri Görüntüleyin',
        description: 'Güncel sorumluluklarınızı tek tıkla tamamlayın veya durumunu güncelleyin.',
        path: '/tasks',
        cta: 'Görevlerim',
      },
      {
        title: 'Haftalık Müsaitlik ve Tercihlerinizi Paylaşın',
        description: 'Gönüllü emeğinizin sürdürülebilir kalması için haftalık zaman aralığınızı belirtin.',
        path: '/members',
        cta: 'Müsaitliğim',
      },
      {
        title: 'Kurumsal Bilgi Bankasını Keşfedin',
        description: 'ÇMP yönergeleri, erişilebilirlik rehberleri ve birim el kitaplarına erişin.',
        path: '/knowledge',
        cta: 'Bilgi Bankası',
      },
    ],
    shortcuts: baseShortcuts,
  };
}
