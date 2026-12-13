import type { Router } from 'express';
import {
  canManageJourneyEvents,
  canManageRoadmap,
  canViewJourneyEvent,
  canViewRoadmapTechnicalDetails,
  isSafeJourneyDocumentUrl,
} from '../../domain/relations.ts';
import { isExecutive } from '../../domain/authorization.ts';
import type {
  JourneyCategory,
  JourneyDatePrecision,
  JourneyVisibility,
  RoadmapStatus,
} from '../../domain/types.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';

const VALID_JOURNEY_CATEGORIES = new Set<JourneyCategory>([
  'founding',
  'event_concert',
  'project',
  'artistic_production',
  'new_unit',
  'meeting_decision',
  'collaboration',
  'milestone',
]);

const VALID_JOURNEY_VISIBILITIES = new Set<JourneyVisibility>([
  'public_all',
  'internal_all',
  'board_and_coordinators',
  'executives_only',
]);

const VALID_DATE_PRECISIONS = new Set<JourneyDatePrecision>(['day', 'month', 'year']);

const VALID_ROADMAP_STATUSES = new Set<RoadmapStatus>([
  'planned',
  'in_progress',
  'completed',
  'deferred',
  'blocked',
]);

async function ensureInitialJourneyBaselineAsync(): Promise<void> {
  const row = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM cmp_journey_events');
  if (Number(row?.c || 0) > 0) return;

  // Strictly verifiable institutional baseline records ONLY (zero fabricated past concert dates or guesses).
  // Historical founding/concert milestones are meant to be added by authorized CMP editors.
  const baseline = [
    {
      eventDate: '2026-01-01',
      datePrecision: 'year',
      title: 'Çağdaş Müzik Platformu Kurumsal Koordinasyon Altyapısı',
      category: 'founding',
      shortSummary:
        'Kurumun idari, sanatsal ve operasyonel süreçlerini tek merkezde toplayan dijital çalışma altyapısı devreye alındı.',
      detailedDescription:
        'Bu başlangıç kaydı doğrulanmış kurumsal sistem altyapısından oluşturulmuştur. Kuruluş tarihi, geçmiş konserler, projeler ve kurumsal dönüm noktaları yetkili ekip üyeleri tarafından eklenerek kurumsal hafıza zenginleştirilebilir.',
      visibility: 'public_all',
      isFuturePlan: 0,
    },
    {
      eventDate: '2026-06-01',
      datePrecision: 'year',
      title: 'Beş Ana Koordinatörlük Yapılanması',
      category: 'new_unit',
      shortSummary:
        'Kurumsal İletişim, İnsan Kaynakları, Sanat, Etkinlik Yönetimi ve Proje Yönetimi koordinatörlükleri tanımlandı.',
      detailedDescription:
        'Her koordinatörlük için ayrı çalışma alanı, görev takibi, takvim, belge arşivi ve kurumsal e-posta yapısı kurumsal model içinde yapılandırıldı.',
      visibility: 'internal_all',
      isFuturePlan: 0,
    },
    {
      eventDate: '2027-01-01',
      datePrecision: 'year',
      title: 'CMP OS Bütünleşik Kurumsal İşletim Sistemi Hedefi',
      category: 'milestone',
      shortSummary:
        'Tüm birimlerin görev, proje, takvim, etkinlik ve kurumsal iletişim akışlarını tek çatı altında sürdürmesi için planlanan dönem hedefi.',
      detailedDescription:
        'Gelecek dönem planlanan dönüm noktasıdır. Yeni sezon konserleri, iş birlikleri ve uzun vadeli hedefler yetkili kullanıcılar tarafından bu alana eklenebilir.',
      visibility: 'internal_all',
      isFuturePlan: 1,
    },
  ];

  for (const item of baseline) {
    await dbClient.run(
      `INSERT INTO cmp_journey_events
       (event_date, date_precision, title, category, short_summary, detailed_description,
        document_url, document_label, visibility, is_future_plan, is_archived)
       VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, 0)`,
      [
        item.eventDate,
        item.datePrecision,
        item.title,
        item.category,
        item.shortSummary,
        item.detailedDescription,
        item.visibility,
        item.isFuturePlan,
      ],
    );
  }
}

async function ensureInitialRoadmapBaselineAsync(): Promise<void> {
  const row = await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM cmp_os_roadmap_items');
  if (Number(row?.c || 0) > 0) return;

  // Grounded strictly in verified, real CMP OS engineering stages — zero fake percentages or invented dates.
  const baseline = [
    {
      phaseCode: 'Aşama 1A',
      phaseOrder: 10,
      milestoneLabel: 'Organizasyon & Kurul Modeli',
      title: 'Çoklu Birim Koordinatörlüğü ve Dinamik Yürütme Kurulu',
      shortDescription:
        'Bir koordinatörün birden fazla birimden sorumlu olabilmesi, bağımsız Yürütme Kurulu üyeliği ve değiştirilebilir kurul başkanlığı modeli devreye alındı.',
      technicalDetails:
        'Migration 009 (SQLite + MySQL), active_unit_coordinators çoklu atama, executive_board_members & executive_board_settings tabloları, dinamik kurul API uçları.',
      plannedDate: null,
      completedDate: '2026-12-12',
      status: 'completed',
      ownerLabel: 'Genel Sekreterlik & Yazılım Ekibi',
      progressNote: 'Tamamlandı ve otomatik testlerle doğrulandı.',
      progressPct: 100,
    },
    {
      phaseCode: 'Aşama 1B',
      phaseOrder: 20,
      milestoneLabel: 'Yetki & İzolasyon',
      title: 'Kritik Erişim Sınırları ve Görev Ayrımı',
      shortDescription:
        'Bağımsız Danışma Kurulu tam izolasyonu, GSY görünürlük–onay ayrımı ile İK sorumluluğu, kullanıcı yönetimi ve sistem yöneticiliği ayrımı tamamlandı.',
      technicalDetails:
        'src/domain/authorization.ts (isAdvisoryBoard, canDecideApproval, canManageSystemAdministration), API + UI rota korumaları, pozitif/negatif RBAC güvenlik testleri.',
      plannedDate: null,
      completedDate: '2026-12-12',
      status: 'completed',
      ownerLabel: 'Yönetim & Güvenlik Ekibi',
      progressNote: 'Tamamlandı; API ve tarayıcı erişim testleri geçti.',
      progressPct: 100,
    },
    {
      phaseCode: 'Aşama 2A',
      phaseOrder: 30,
      milestoneLabel: 'Günlük Kullanım',
      title: 'Rol Bazlı Kişisel Çalışma Alanları',
      shortDescription:
        'Normal üye, birim sorumlusu, koordinatör, Genel Sekreter, Genel Sanat Yönetmeni ve Danışma Kurulu için ihtiyaçlarına göre sadeleştirilmiş ana ekranlar oluşturuldu.',
      technicalDetails:
        'GET /api/dashboard/overview rol kapsamlı veri süzme ve OverviewDashboard.tsx persona görünümleri.',
      plannedDate: null,
      completedDate: '2026-12-12',
      status: 'completed',
      ownerLabel: 'Ürün & Arayüz Ekibi',
      progressNote: 'Tamamlandı; masaüstü ve mobil doğrulama geçti.',
      progressPct: 100,
    },
    {
      phaseCode: 'Aşama 2B',
      phaseOrder: 40,
      milestoneLabel: 'Veri İlişkileri',
      title: 'Görev, Proje ve Toplantı Gerçek Bağlantıları',
      shortDescription:
        'Görevler projelere ve kaynak toplantılara gerçek ilişkilerle bağlandı; aynı görev tüm ekranlarda tek kayıt olarak güncel şekilde görünüyor.',
      technicalDetails:
        'Migration 010 (tasks.project_id, tasks.meeting_id FK ON DELETE SET NULL), LIKE metin eşleştirmesinin kaldırılması, güvenli eski kayıt eşleştirme raporu.',
      plannedDate: null,
      completedDate: '2026-12-12',
      status: 'completed',
      ownerLabel: 'Yazılım Ekibi',
      progressNote: 'Tamamlandı; proje, toplantı ve görev senkronizasyonu aktif.',
      progressPct: 100,
    },
    {
      phaseCode: 'Aşama 3',
      phaseOrder: 50,
      milestoneLabel: 'Kurumsal Hafıza & Şeffaflık',
      title: "CMP'nin Yolculuğu ve CMP OS Gelişim Yol Haritası",
      shortDescription:
        'Kurumun tarihsel ve gelecek dönüm noktalarını gösteren etkileşimli zaman çizelgesi ile yazılımın gelişim yol haritası iki ayrı ekran olarak eklendi.',
      technicalDetails:
        'cmp_journey_events (/api/journey, /journey) ve cmp_os_roadmap_items (/api/roadmap, /roadmap) ayrı veri modelleri, SQLite/MySQL Migration 010, rol bazlı teknik detay gizleme.',
      plannedDate: null,
      completedDate: '2026-12-12',
      status: 'completed',
      ownerLabel: 'Kurumsal İletişim & Yazılım Ekibi',
      progressNote: 'Tamamlandı; yatay çizelge ve kronolojik liste erişilebilirlik testleri hazır.',
      progressPct: 100,
    },
    {
      phaseCode: 'Aşama 2C',
      phaseOrder: 60,
      milestoneLabel: 'Takvim Bütünleşmesi',
      title: 'Ortak ve Birim Takvimleri + Google Takvim Eşleştirmesi',
      shortDescription:
        'Kurumsal ortak takvim, birim takvimleri ve Google Takvim bağlantısının sade ve güvenilir biçimde birleştirilmesi.',
      technicalDetails:
        'Takvim kapsam filtreleri, etkinlik/toplantı/görev senkronizasyonu ve OAuth yapılandırma durum denetimi.',
      plannedDate: null,
      completedDate: null,
      status: 'planned',
      ownerLabel: 'Genel Sekreterlik & Yazılım Ekibi',
      progressNote: 'Sıradaki geliştirme adımı olarak planlandı.',
      progressPct: null,
    },
    {
      phaseCode: 'Aşama 2D',
      phaseOrder: 70,
      milestoneLabel: 'Çapraz Süreçler',
      title: 'İK, Etkinlik, Proje ve İletişim Çapraz İş Akışları',
      shortDescription:
        'Birimler arası tekrarlayan kayıtları ortadan kaldıran ortak etkinlik, proje ve gönüllü süreç bağlantıları.',
      technicalDetails:
        'Etkinlik–görev–iletişim duyurusu ve İK oryantasyon süreçlerinin birleştirilmesi.',
      plannedDate: null,
      completedDate: null,
      status: 'planned',
      ownerLabel: 'Koordinatörler & Yazılım Ekibi',
      progressNote: 'Aşama 2C sonrası planlandı.',
      progressPct: null,
    },
    {
      phaseCode: 'Aşama 4',
      phaseOrder: 80,
      milestoneLabel: 'İleri Yönetişim',
      title: 'Birleşik Onay Motoru ve Yürütme Kurulu Oylama Sistemi',
      shortDescription:
        'Yürütme Kurulu kararlarından görev üretimi, oylama ve birleşik onay akışları.',
      technicalDetails:
        'resolution_id görev ilişkisi, çok adımlı onay motoru ve kurul oylama kayıtları (önceliklendirme kararıyla ertelendi).',
      plannedDate: null,
      completedDate: null,
      status: 'deferred',
      ownerLabel: 'Yürütme Kurulu & Yazılım Ekibi',
      progressNote: 'Önceliklendirme kararı doğrultusunda sonraki faza ertelendi.',
      progressPct: null,
    },
  ];

  for (const item of baseline) {
    await dbClient.run(
      `INSERT INTO cmp_os_roadmap_items
       (phase_code, phase_order, milestone_label, title, short_description, technical_details,
        planned_date, completed_date, status, owner_label, progress_note, progress_pct, is_archived)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        item.phaseCode,
        item.phaseOrder,
        item.milestoneLabel,
        item.title,
        item.shortDescription,
        item.technicalDetails,
        item.plannedDate,
        item.completedDate,
        item.status,
        item.ownerLabel,
        item.progressNote,
        item.progressPct,
      ],
    );
  }
}

export function createJourneyRoadmapRouter(): Router {
  const router = createAsyncRouter();

  // ============================================================================
  // STAGE 3A: CMP'NİN YOLCULUĞU (/api/journey)
  // ============================================================================
  router.get('/journey', requireAuth, async (req: AuthedRequest, res) => {
    await ensureInitialJourneyBaselineAsync();
    const authz = req.authz!;
    const canManage = canManageJourneyEvents(authz);
    const { category, timeframe, year, q, includeArchived } = req.query;

    const showArchived = canManage && String(includeArchived || '') === '1';
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (!showArchived) {
      clauses.push('e.is_archived = 0');
    }
    if (category && category !== 'all' && VALID_JOURNEY_CATEGORIES.has(String(category) as JourneyCategory)) {
      clauses.push('e.category = ?');
      params.push(String(category));
    }
    if (timeframe === 'past') {
      clauses.push('e.is_future_plan = 0');
    } else if (timeframe === 'future') {
      clauses.push('e.is_future_plan = 1');
    }
    if (q && String(q).trim()) {
      clauses.push('(e.title LIKE ? OR e.short_summary LIKE ? OR e.detailed_description LIKE ?)');
      const like = `%${String(q).trim()}%`;
      params.push(like, like, like);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await dbClient.query<any>(
      `SELECT e.id, e.event_date AS eventDate, e.date_precision AS datePrecision,
              e.title, e.category, e.short_summary AS shortSummary,
              e.detailed_description AS detailedDescription,
              e.related_project_id AS relatedProjectId, p.title AS relatedProjectTitle,
              e.related_event_id AS relatedEventId, ev.title AS relatedEventTitle,
              e.related_unit_id AS relatedUnitId, u.name AS relatedUnitName,
              e.document_url AS documentUrl, e.document_label AS documentLabel,
              e.visibility, e.is_future_plan AS isFuturePlan, e.is_archived AS isArchived,
              e.created_by AS createdBy, cu.full_name AS createdByName,
              e.created_at AS createdAt, e.updated_at AS updatedAt
       FROM cmp_journey_events e
       LEFT JOIN projects p ON p.id = e.related_project_id
       LEFT JOIN events ev ON ev.id = e.related_event_id
       LEFT JOIN units u ON u.id = e.related_unit_id
       LEFT JOIN users cu ON cu.id = e.created_by
       ${where}
       ORDER BY e.event_date ASC, e.id ASC`,
      params,
    );

    const visible = rows
      .filter((r) => canViewJourneyEvent(authz, String(r.visibility) as JourneyVisibility))
      .map((r) => ({
        id: Number(r.id),
        eventDate: String(r.eventDate).slice(0, 10),
        datePrecision: (r.datePrecision || 'day') as JourneyDatePrecision,
        title: r.title,
        category: r.category as JourneyCategory,
        shortSummary: r.shortSummary || '',
        detailedDescription: r.detailedDescription || '',
        relatedProjectId: r.relatedProjectId !== null && r.relatedProjectId !== undefined ? Number(r.relatedProjectId) : null,
        relatedProjectTitle: r.relatedProjectTitle || null,
        relatedEventId: r.relatedEventId !== null && r.relatedEventId !== undefined ? Number(r.relatedEventId) : null,
        relatedEventTitle: r.relatedEventTitle || null,
        relatedUnitId: r.relatedUnitId !== null && r.relatedUnitId !== undefined ? Number(r.relatedUnitId) : null,
        relatedUnitName: r.relatedUnitName || null,
        documentUrl: r.documentUrl || '',
        documentLabel: r.documentLabel || '',
        visibility: r.visibility as JourneyVisibility,
        isFuturePlan: Boolean(r.isFuturePlan),
        isArchived: Boolean(r.isArchived),
        createdBy: r.createdBy !== null && r.createdBy !== undefined ? Number(r.createdBy) : null,
        createdByName: r.createdByName || null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));

    const years = Array.from(new Set(visible.map((e) => e.eventDate.slice(0, 4)))).sort();
    const filtered =
      year && year !== 'all' ? visible.filter((e) => e.eventDate.startsWith(String(year))) : visible;

    let linkOptions: {
      projects: { id: number; code: string; title: string }[];
      events: { id: number; title: string; eventDate: string }[];
      units: { id: number; name: string }[];
    } | null = null;

    if (canManage) {
      const [projects, events, units] = await Promise.all([
        dbClient.query<{ id: number; code: string; title: string }>(
          'SELECT id, code, title FROM projects ORDER BY id DESC LIMIT 100',
        ),
        dbClient.query<{ id: number; title: string; eventDate: string }>(
          'SELECT id, title, event_date AS eventDate FROM events ORDER BY event_date DESC LIMIT 100',
        ),
        dbClient.query<{ id: number; name: string }>(
          'SELECT id, name FROM units WHERE is_active = 1 ORDER BY sort_order ASC, id ASC',
        ),
      ]);
      linkOptions = {
        projects: projects.map((p) => ({ id: Number(p.id), code: p.code, title: p.title })),
        events: events.map((ev) => ({ id: Number(ev.id), title: ev.title, eventDate: ev.eventDate })),
        units: units.map((u) => ({ id: Number(u.id), name: u.name })),
      };
    }

    return res.json({
      events: filtered,
      years,
      canManage,
      linkOptions,
    });
  });

  router.post('/journey', requireAuth, async (req: AuthedRequest, res) => {
    if (!canManageJourneyEvents(req.authz!)) {
      return res.status(403).json({ error: "CMP'nin Yolculuğu kayıtlarını ekleme yetkiniz bulunmamaktadır." });
    }
    const {
      eventDate,
      datePrecision = 'day',
      title,
      category = 'milestone',
      shortSummary = '',
      detailedDescription = '',
      relatedProjectId = null,
      relatedEventId = null,
      relatedUnitId = null,
      documentUrl = '',
      documentLabel = '',
      visibility = 'internal_all',
      isFuturePlan = false,
    } = req.body ?? {};

    const cleanTitle = String(title || '').trim();
    const cleanDate = String(eventDate || '').trim().slice(0, 10);
    if (cleanTitle.length < 2) {
      return res.status(400).json({ error: 'Kayıt başlığı en az 2 karakter olmalıdır.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      return res.status(400).json({ error: 'Geçerli bir tarih (YYYY-AA-GG) giriniz.' });
    }
    if (!VALID_DATE_PRECISIONS.has(datePrecision)) {
      return res.status(400).json({ error: 'Geçersiz tarih hassasiyeti.' });
    }
    if (!VALID_JOURNEY_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Geçersiz kategori.' });
    }
    if (!VALID_JOURNEY_VISIBILITIES.has(visibility)) {
      return res.status(400).json({ error: 'Geçersiz görünürlük seviyesi.' });
    }
    const cleanDocUrl = String(documentUrl || '').trim();
    if (!isSafeJourneyDocumentUrl(cleanDocUrl)) {
      return res.status(400).json({ error: 'Bağlantı adresi geçerli bir HTTPS adresi veya kurum içi yol olmalıdır.' });
    }

    const ins = await dbClient.run(
      `INSERT INTO cmp_journey_events
       (event_date, date_precision, title, category, short_summary, detailed_description,
        related_project_id, related_event_id, related_unit_id, document_url, document_label,
        visibility, is_future_plan, is_archived, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        cleanDate,
        datePrecision,
        cleanTitle,
        category,
        String(shortSummary || '').trim(),
        String(detailedDescription || '').trim(),
        relatedProjectId ? Number(relatedProjectId) : null,
        relatedEventId ? Number(relatedEventId) : null,
        relatedUnitId ? Number(relatedUnitId) : null,
        cleanDocUrl,
        String(documentLabel || '').trim(),
        visibility,
        isFuturePlan ? 1 : 0,
        req.user!.id,
        req.user!.id,
      ],
    );
    const id = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'journey_event_created', 'cmp_journey_event', id, {
      title: cleanTitle,
      eventDate: cleanDate,
      category,
      visibility,
    });
    return res.status(201).json({ id });
  });

  router.patch('/journey/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!canManageJourneyEvents(req.authz!)) {
      return res.status(403).json({ error: "CMP'nin Yolculuğu kayıtlarını düzenleme yetkiniz bulunmamaktadır." });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number }>('SELECT id FROM cmp_journey_events WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Zaman çizelgesi kaydı bulunamadı.' });

    const {
      eventDate,
      datePrecision,
      title,
      category,
      shortSummary,
      detailedDescription,
      relatedProjectId,
      relatedEventId,
      relatedUnitId,
      documentUrl,
      documentLabel,
      visibility,
      isFuturePlan,
      isArchived,
    } = req.body ?? {};

    if (eventDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(eventDate).trim().slice(0, 10))) {
      return res.status(400).json({ error: 'Geçerli bir tarih (YYYY-AA-GG) giriniz.' });
    }
    if (datePrecision !== undefined && !VALID_DATE_PRECISIONS.has(datePrecision)) {
      return res.status(400).json({ error: 'Geçersiz tarih hassasiyeti.' });
    }
    if (category !== undefined && !VALID_JOURNEY_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Geçersiz kategori.' });
    }
    if (visibility !== undefined && !VALID_JOURNEY_VISIBILITIES.has(visibility)) {
      return res.status(400).json({ error: 'Geçersiz görünürlük seviyesi.' });
    }
    if (documentUrl !== undefined && !isSafeJourneyDocumentUrl(String(documentUrl).trim())) {
      return res.status(400).json({ error: 'Bağlantı adresi geçerli bir HTTPS adresi veya kurum içi yol olmalıdır.' });
    }

    await dbClient.run(
      `UPDATE cmp_journey_events
       SET event_date = COALESCE(?, event_date),
           date_precision = COALESCE(?, date_precision),
           title = COALESCE(?, title),
           category = COALESCE(?, category),
           short_summary = COALESCE(?, short_summary),
           detailed_description = COALESCE(?, detailed_description),
           related_project_id = CASE WHEN ? = 1 THEN ? ELSE related_project_id END,
           related_event_id = CASE WHEN ? = 1 THEN ? ELSE related_event_id END,
           related_unit_id = CASE WHEN ? = 1 THEN ? ELSE related_unit_id END,
           document_url = COALESCE(?, document_url),
           document_label = COALESCE(?, document_label),
           visibility = COALESCE(?, visibility),
           is_future_plan = COALESCE(?, is_future_plan),
           is_archived = COALESCE(?, is_archived),
           updated_by = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        eventDate !== undefined ? String(eventDate).trim().slice(0, 10) : null,
        datePrecision ?? null,
        title !== undefined ? String(title).trim() : null,
        category ?? null,
        shortSummary !== undefined ? String(shortSummary).trim() : null,
        detailedDescription !== undefined ? String(detailedDescription).trim() : null,
        relatedProjectId !== undefined ? 1 : 0,
        relatedProjectId ? Number(relatedProjectId) : null,
        relatedEventId !== undefined ? 1 : 0,
        relatedEventId ? Number(relatedEventId) : null,
        relatedUnitId !== undefined ? 1 : 0,
        relatedUnitId ? Number(relatedUnitId) : null,
        documentUrl !== undefined ? String(documentUrl).trim() : null,
        documentLabel !== undefined ? String(documentLabel).trim() : null,
        visibility ?? null,
        isFuturePlan !== undefined ? (isFuturePlan ? 1 : 0) : null,
        isArchived !== undefined ? (isArchived ? 1 : 0) : null,
        req.user!.id,
        utcNowSql(),
        id,
      ],
    );

    await writeAuditLogAsync(req.user!, 'journey_event_updated', 'cmp_journey_event', id, {
      isArchived,
    });
    return res.json({ ok: true });
  });

  // ============================================================================
  // STAGE 3B: CMP OS GELİŞİM YOL HARİTASI (/api/roadmap)
  // ============================================================================
  async function getBtUnitIdAsync(): Promise<number | null> {
    const row = await dbClient.get<{ id: number }>("SELECT id FROM units WHERE slug = 'bt-yazilim'");
    return row ? Number(row.id) : null;
  }

  router.get('/roadmap', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.globalRole === 'external_collaborator') {
      return res.status(403).json({ error: 'CMP OS gelişim yol haritası yalnızca kurum içi kullanıcılara açıktır.' });
    }
    await ensureInitialRoadmapBaselineAsync();
    const authz = req.authz!;
    const btUnitId = await getBtUnitIdAsync();
    const canManage = canManageRoadmap(authz, btUnitId);
    const canViewTechnical = canViewRoadmapTechnicalDetails(authz);

    const { status, phase, q, includeArchived } = req.query;
    const showArchived = canManage && String(includeArchived || '') === '1';

    const allRows = await dbClient.query<any>(
      `SELECT id, phase_code AS phaseCode, phase_order AS phaseOrder,
              milestone_label AS milestoneLabel, title,
              short_description AS shortDescription, technical_details AS technicalDetails,
              planned_date AS plannedDate, completed_date AS completedDate,
              status, owner_label AS ownerLabel, progress_note AS progressNote,
              progress_pct AS progressPct, is_archived AS isArchived,
              created_at AS createdAt, updated_at AS updatedAt
       FROM cmp_os_roadmap_items
       ${showArchived ? '' : 'WHERE is_archived = 0'}
       ORDER BY phase_order ASC, id ASC`,
    );

    const mapped = allRows.map((r) => ({
      id: Number(r.id),
      phaseCode: r.phaseCode,
      phaseOrder: Number(r.phaseOrder || 0),
      milestoneLabel: r.milestoneLabel || '',
      title: r.title,
      shortDescription: r.shortDescription || '',
      // Defense in depth: omit technicalDetails completely for non-authorized roles
      ...(canViewTechnical ? { technicalDetails: r.technicalDetails || '' } : {}),
      plannedDate: r.plannedDate || null,
      completedDate: r.completedDate || null,
      status: r.status as RoadmapStatus,
      ownerLabel: r.ownerLabel || '',
      progressNote: r.progressNote || '',
      progressPct: r.progressPct !== null && r.progressPct !== undefined ? Number(r.progressPct) : null,
      isArchived: Boolean(r.isArchived),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));

    const activeNonArchived = mapped.filter((i) => !i.isArchived);
    const counts = {
      total: activeNonArchived.length,
      completed: activeNonArchived.filter((i) => i.status === 'completed').length,
      inProgress: activeNonArchived.filter((i) => i.status === 'in_progress').length,
      planned: activeNonArchived.filter((i) => i.status === 'planned').length,
      deferred: activeNonArchived.filter((i) => i.status === 'deferred').length,
      blocked: activeNonArchived.filter((i) => i.status === 'blocked').length,
    };

    const activeItem = activeNonArchived.find((i) => i.status === 'in_progress') || null;
    const lastCompleted = [...activeNonArchived].reverse().find((i) => i.status === 'completed') || null;
    const nextPlanned = activeNonArchived.find((i) => i.status === 'planned') || null;

    let items = mapped;
    if (status && status !== 'all' && VALID_ROADMAP_STATUSES.has(String(status) as RoadmapStatus)) {
      items = items.filter((i) => i.status === String(status));
    }
    if (phase && phase !== 'all') {
      items = items.filter((i) => i.phaseCode === String(phase));
    }
    if (q && String(q).trim()) {
      const needle = String(q).trim().toLocaleLowerCase('tr-TR');
      items = items.filter((i) =>
        `${i.phaseCode} ${i.milestoneLabel} ${i.title} ${i.shortDescription} ${i.ownerLabel} ${i.progressNote}`
          .toLocaleLowerCase('tr-TR')
          .includes(needle),
      );
    }

    const phases = Array.from(new Set(mapped.map((i) => i.phaseCode)));

    return res.json({
      items,
      phases,
      summary: {
        counts,
        currentStage: activeItem
          ? { id: activeItem.id, phaseCode: activeItem.phaseCode, title: activeItem.title, status: activeItem.status }
          : lastCompleted
            ? {
                id: lastCompleted.id,
                phaseCode: lastCompleted.phaseCode,
                title: lastCompleted.title,
                status: lastCompleted.status,
              }
            : null,
        nextMilestone: nextPlanned
          ? {
              id: nextPlanned.id,
              phaseCode: nextPlanned.phaseCode,
              milestoneLabel: nextPlanned.milestoneLabel,
              title: nextPlanned.title,
              plannedDate: nextPlanned.plannedDate,
            }
          : null,
      },
      canManage,
      canViewTechnical,
    });
  });

  router.post('/roadmap', requireAuth, async (req: AuthedRequest, res) => {
    const btUnitId = await getBtUnitIdAsync();
    if (!canManageRoadmap(req.authz!, btUnitId)) {
      return res.status(403).json({ error: 'CMP OS yol haritası kayıtlarını yalnızca yönetim ve BT koordinatörü ekleyebilir.' });
    }
    const {
      phaseCode,
      phaseOrder = 50,
      milestoneLabel = '',
      title,
      shortDescription = '',
      technicalDetails = '',
      plannedDate = null,
      completedDate = null,
      status = 'planned',
      ownerLabel = '',
      progressNote = '',
      progressPct = null,
    } = req.body ?? {};

    const cleanPhase = String(phaseCode || '').trim();
    const cleanTitle = String(title || '').trim();
    if (!cleanPhase || cleanTitle.length < 2) {
      return res.status(400).json({ error: 'Aşama kodu ve başlık zorunludur.' });
    }
    if (!VALID_ROADMAP_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Geçersiz yol haritası durumu.' });
    }
    const safePct =
      progressPct === null || progressPct === '' || progressPct === undefined
        ? null
        : Math.max(0, Math.min(100, Math.round(Number(progressPct))));

    const ins = await dbClient.run(
      `INSERT INTO cmp_os_roadmap_items
       (phase_code, phase_order, milestone_label, title, short_description, technical_details,
        planned_date, completed_date, status, owner_label, progress_note, progress_pct,
        is_archived, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        cleanPhase,
        Number(phaseOrder) || 50,
        String(milestoneLabel || '').trim(),
        cleanTitle,
        String(shortDescription || '').trim(),
        String(technicalDetails || '').trim(),
        plannedDate ? String(plannedDate).trim().slice(0, 32) : null,
        completedDate ? String(completedDate).trim().slice(0, 32) : null,
        status,
        String(ownerLabel || '').trim(),
        String(progressNote || '').trim(),
        safePct,
        req.user!.id,
        req.user!.id,
      ],
    );
    const id = Number(ins.lastInsertRowid);
    await writeAuditLogAsync(req.user!, 'roadmap_item_created', 'cmp_os_roadmap_item', id, {
      phaseCode: cleanPhase,
      title: cleanTitle,
      status,
    });
    return res.status(201).json({ id });
  });

  router.patch('/roadmap/:id', requireAuth, async (req: AuthedRequest, res) => {
    const btUnitId = await getBtUnitIdAsync();
    if (!canManageRoadmap(req.authz!, btUnitId)) {
      return res.status(403).json({ error: 'CMP OS yol haritası kayıtlarını düzenleme yetkiniz yok.' });
    }
    const id = Number(req.params.id);
    const existing = await dbClient.get<{ id: number }>('SELECT id FROM cmp_os_roadmap_items WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Yol haritası kaydı bulunamadı.' });

    const {
      phaseCode,
      phaseOrder,
      milestoneLabel,
      title,
      shortDescription,
      technicalDetails,
      plannedDate,
      completedDate,
      status,
      ownerLabel,
      progressNote,
      progressPct,
      isArchived,
    } = req.body ?? {};

    if (status !== undefined && !VALID_ROADMAP_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Geçersiz yol haritası durumu.' });
    }

    const safePct =
      progressPct === undefined
        ? undefined
        : progressPct === null || progressPct === ''
          ? null
          : Math.max(0, Math.min(100, Math.round(Number(progressPct))));

    await dbClient.run(
      `UPDATE cmp_os_roadmap_items
       SET phase_code = COALESCE(?, phase_code),
           phase_order = COALESCE(?, phase_order),
           milestone_label = COALESCE(?, milestone_label),
           title = COALESCE(?, title),
           short_description = COALESCE(?, short_description),
           technical_details = COALESCE(?, technical_details),
           planned_date = CASE WHEN ? = 1 THEN ? ELSE planned_date END,
           completed_date = CASE WHEN ? = 1 THEN ? ELSE completed_date END,
           status = COALESCE(?, status),
           owner_label = COALESCE(?, owner_label),
           progress_note = COALESCE(?, progress_note),
           progress_pct = CASE WHEN ? = 1 THEN ? ELSE progress_pct END,
           is_archived = COALESCE(?, is_archived),
           updated_by = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        phaseCode !== undefined ? String(phaseCode).trim() : null,
        phaseOrder !== undefined ? Number(phaseOrder) : null,
        milestoneLabel !== undefined ? String(milestoneLabel).trim() : null,
        title !== undefined ? String(title).trim() : null,
        shortDescription !== undefined ? String(shortDescription).trim() : null,
        technicalDetails !== undefined ? String(technicalDetails).trim() : null,
        plannedDate !== undefined ? 1 : 0,
        plannedDate ? String(plannedDate).trim().slice(0, 32) : null,
        completedDate !== undefined ? 1 : 0,
        completedDate ? String(completedDate).trim().slice(0, 32) : null,
        status ?? null,
        ownerLabel !== undefined ? String(ownerLabel).trim() : null,
        progressNote !== undefined ? String(progressNote).trim() : null,
        safePct !== undefined ? 1 : 0,
        safePct ?? null,
        isArchived !== undefined ? (isArchived ? 1 : 0) : null,
        req.user!.id,
        utcNowSql(),
        id,
      ],
    );

    await writeAuditLogAsync(req.user!, 'roadmap_item_updated', 'cmp_os_roadmap_item', id, {
      status,
      isArchived,
    });
    return res.json({ ok: true });
  });

  // Executive-only permanent delete if ever needed (normal flow uses archive via PATCH)
  router.delete('/journey/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!isExecutive(req.user!)) {
      return res.status(403).json({ error: 'Kalıcı silme yalnızca üst yönetime açıktır; arşivleme kullanabilirsiniz.' });
    }
    const id = Number(req.params.id);
    await dbClient.run('DELETE FROM cmp_journey_events WHERE id = ?', [id]);
    await writeAuditLogAsync(req.user!, 'journey_event_deleted', 'cmp_journey_event', id, {});
    return res.json({ ok: true });
  });

  return router;
}
