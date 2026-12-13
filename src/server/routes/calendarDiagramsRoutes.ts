import type { Router } from 'express';
import {
  canAccessCalendarEvent,
  canAccessMeeting,
  canAccessTask,
  canAccessUnitWorkspace,
  canManageOrgDiagrams,
  hasUnitPermission,
  isAdvisoryBoard,
  isExecutive,
} from '../../domain/authorization.ts';
import {
  canCreateCalendarEntry,
  dedupeCalendarItems,
  getCoordinatedUnitIds,
  getUserCalendarUnitIds,
  matchesCalendarTypeFilter,
  parseUnitIdList,
  type CalendarTypeFilter,
} from '../../domain/calendar.ts';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { utcNowSql } from '../database/client.ts';
import { requireAuth, requireInternalUser, type AuthedRequest } from '../middleware/auth.ts';
import { createAsyncRouter } from '../middleware/asyncRouter.ts';
import { safeJsonParse } from '../security.ts';

const CATEGORY_COLORS: Record<string, string> = {
  meeting: '#004AC6',
  rehearsal: '#2563EB',
  concert: '#0F766E',
  deadline: '#D97706',
  open_call: '#7C3AED',
  production: '#0369A1',
  task: '#475569',
  executive: '#1A1C1C',
  announcement: '#0284C7',
  comms_publish: '#059669',
};

const VALID_TYPE_FILTERS = new Set<CalendarTypeFilter>([
  'all',
  'event',
  'meeting',
  'task',
  'comms_announcement',
  'rehearsal_call',
]);

export function createCalendarDiagramsRouter(): Router {
  const router = createAsyncRouter();

  // ==========================================================================
  // 1. UNIFIED MULTI-VIEW INTERACTIVE CALENDAR (Stage 2C: Ortak, Kişisel, Birim)
  // ==========================================================================
  router.get('/calendar/v2/events', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const authz = req.authz!;
    const rawViewMode = String(req.query.viewMode || 'master');
    const viewMode = rawViewMode === 'organization' ? 'master' : rawViewMode;
    const rawTypeFilter = String(req.query.typeFilter || 'all') as CalendarTypeFilter;
    const typeFilter: CalendarTypeFilter = VALID_TYPE_FILTERS.has(rawTypeFilter) ? rawTypeFilter : 'all';
    const unitScope = String(req.query.unitScope || '');
    const includeTasks = req.query.includeTasks !== '0';

    const myUnitIds = getUserCalendarUnitIds(authz);
    const coordinatedUnitIds = getCoordinatedUnitIds(authz);
    const isAdv = isAdvisoryBoard(authz.actor);

    // Resolve single or multi-unit filter list (supports multi-unit coordinators merging calendars)
    let requestedUnitIds = parseUnitIdList(req.query.unitId, req.query.unitIds);
    if (viewMode === 'unit' && unitScope === 'my_units' && requestedUnitIds.length === 0) {
      requestedUnitIds = coordinatedUnitIds.length > 0 ? coordinatedUnitIds : myUnitIds;
    }

    for (const uid of requestedUnitIds) {
      if (!canAccessUnitWorkspace(authz, uid)) {
        return res.status(403).json({ error: 'Bu koordinatörlüğün takvimine erişim yetkiniz bulunmamaktadır.' });
      }
    }
    const unitFilterSet = requestedUnitIds.length > 0 ? new Set<number>(requestedUnitIds) : null;
    const myUnitSet = new Set<number>(myUnitIds);

    const unitsMetaRows = await dbClient.query<{ id: number; slug: string; name: string }>(
      'SELECT id, slug, name FROM units WHERE is_active = 1 ORDER BY sort_order ASC, id ASC',
    );
    const unitSlugById = new Map<number, string>();
    const accessibleUnits: { id: number; slug: string; name: string; isCoordinated: boolean }[] = [];
    for (const u of unitsMetaRows) {
      const uid = Number(u.id);
      unitSlugById.set(uid, u.slug);
      if (canAccessUnitWorkspace(authz, uid)) {
        accessibleUnits.push({
          id: uid,
          slug: u.slug,
          name: u.name,
          isCoordinated: coordinatedUnitIds.includes(uid),
        });
      }
    }

    const commsUnit = unitsMetaRows.find((u) => u.slug === 'kurumsal-iletisim');
    const commsUnitId = commsUnit ? Number(commsUnit.id) : null;

    const items: any[] = [];

    // ------------------------------------------------------------------------
    // SOURCE 1: calendar_events (Organization, Unit, Project, Personal, Exec)
    // ------------------------------------------------------------------------
    const calRows = await dbClient.query<any>(
      `SELECT c.id, c.title, c.description, c.scope, c.unit_id, u.name AS unit_name, u.slug AS unit_slug,
              c.start_at, c.end_at, c.location, c.event_type, c.category, c.color_hex,
              c.shared_to_master, c.project_id, c.event_id, c.production_id, c.visibility_note,
              c.version, c.creator_id, cu.full_name AS creator_name
       FROM calendar_events c
       LEFT JOIN units u ON u.id = c.unit_id
       JOIN users cu ON cu.id = c.creator_id
       ORDER BY c.start_at ASC`,
    );

    for (const ev of calRows) {
      const evUnitId = ev.unit_id ? Number(ev.unit_id) : null;
      const hasDirectAccess = canAccessCalendarEvent(authz, {
        scope: ev.scope,
        unitId: evUnitId,
        creatorId: Number(ev.creator_id),
      });

      // Shared unit events on Ortak CMP Takvimi: allow basic view for all internal members without leaking private notes
      const isSharedMasterView =
        viewMode === 'master' && !unitFilterSet && ev.scope === 'unit' && Boolean(ev.shared_to_master) && !isAdv;

      if (!hasDirectAccess && !isSharedMasterView) continue;

      if (unitFilterSet) {
        if (!evUnitId || !unitFilterSet.has(evUnitId)) continue;
      } else if (viewMode === 'unit') {
        if (ev.scope !== 'unit' && !evUnitId) continue;
        if (!isExecutive(authz.actor) && evUnitId && !myUnitSet.has(evUnitId)) continue;
      } else if (viewMode === 'personal') {
        const isPersonalRelevant =
          ev.scope === 'organization' ||
          (ev.scope === 'personal' && Number(ev.creator_id) === req.user!.id) ||
          (evUnitId !== null && myUnitSet.has(evUnitId)) ||
          (ev.scope === 'executive' && isExecutive(authz.actor));
        if (!isPersonalRelevant) continue;
      } else if (viewMode === 'master') {
        if (ev.scope === 'personal' && Number(ev.creator_id) !== req.user!.id) continue;
        if (ev.scope === 'unit' && !ev.shared_to_master && !isExecutive(authz.actor)) continue;
      } else if (viewMode === 'project' && !ev.project_id && ev.scope !== 'project') continue;
      else if (viewMode === 'event' && !ev.event_id && ev.event_type !== 'concert' && ev.category !== 'concert') continue;
      else if (viewMode === 'production' && !ev.production_id && ev.category !== 'production') continue;
      else if (viewMode === 'ensemble' && ev.scope !== 'ensemble' && ev.category !== 'rehearsal') continue;
      else if (viewMode === 'rehearsal' && ev.event_type !== 'rehearsal' && ev.category !== 'rehearsal') continue;
      else if (viewMode === 'meeting' && ev.event_type !== 'meeting' && ev.category !== 'meeting') continue;
      else if (viewMode === 'open_call' && ev.category !== 'open_call') continue;

      const redactPrivateDetails = !hasDirectAccess;
      const detailPath = ev.event_id
        ? '/events'
        : ev.project_id
          ? '/projects'
          : evUnitId && ev.unit_slug && hasDirectAccess
            ? `/units/${ev.unit_slug}/calendar`
            : '/calendar';

      items.push({
        id: `cal-${ev.id}`,
        numericId: Number(ev.id),
        sourceType: 'calendar_event',
        editable:
          !isAdv &&
          (isExecutive(authz.actor) ||
            Number(ev.creator_id) === req.user!.id ||
            (evUnitId ? hasUnitPermission(authz, evUnitId, 'create_calendar') : false)),
        title: ev.title,
        description: redactPrivateDetails ? '' : ev.description || '',
        scope: ev.scope,
        unitId: evUnitId,
        unitName: ev.unit_name || null,
        startAt: ev.start_at,
        endAt: ev.end_at || ev.start_at,
        location: ev.location || '',
        category: ev.category || ev.event_type || 'meeting',
        colorHex: ev.color_hex || CATEGORY_COLORS[ev.category || ev.event_type] || '#004AC6',
        sharedToMaster: Boolean(ev.shared_to_master),
        projectId: ev.project_id ? Number(ev.project_id) : null,
        eventId: ev.event_id ? Number(ev.event_id) : null,
        productionId: ev.production_id ? Number(ev.production_id) : null,
        visibilityNote: redactPrivateDetails ? '' : ev.visibility_note || '',
        version: Number(ev.version || 1),
        creatorName: redactPrivateDetails ? undefined : ev.creator_name,
        detailPath,
        detailLabel: ev.event_id ? 'Etkinlik Detayı' : ev.project_id ? 'Proje Detayı' : null,
      });
    }

    // ------------------------------------------------------------------------
    // SOURCE 2: Institutional Events (events table — single source of truth)
    // ------------------------------------------------------------------------
    if (['master', 'personal', 'event', 'unit', 'project'].includes(viewMode)) {
      const eventRows = await dbClient.query<any>(
        `SELECT e.id, e.title, e.event_type, e.status, e.unit_id, u.name AS unit_name, e.event_date, e.venue
         FROM events e
         LEFT JOIN units u ON u.id = e.unit_id
         WHERE e.status != 'cancelled'`,
      );
      for (const e of eventRows) {
        const evUnitId = e.unit_id ? Number(e.unit_id) : null;
        if (unitFilterSet) {
          if (!evUnitId || !unitFilterSet.has(evUnitId)) continue;
        } else if (viewMode === 'unit' && !isExecutive(authz.actor)) {
          if (!evUnitId || !myUnitSet.has(evUnitId)) continue;
        }

        items.push({
          id: `event-${e.id}`,
          numericId: Number(e.id),
          sourceType: 'event',
          editable: false,
          title: `[Etkinlik] ${e.title}`,
          description: isAdv ? 'Kurumsal etkinlik programı' : `Durum: ${e.status}`,
          scope: evUnitId ? 'unit' : 'organization',
          unitId: evUnitId,
          unitName: e.unit_name || 'Etkinlik Yönetimi',
          startAt: String(e.event_date).includes('T') ? e.event_date : `${e.event_date}T19:00:00`,
          endAt: String(e.event_date).includes('T') ? e.event_date : `${e.event_date}T21:00:00`,
          location: e.venue || '',
          category: 'concert',
          colorHex: CATEGORY_COLORS.concert,
          sharedToMaster: true,
          eventId: Number(e.id),
          detailPath: isAdv ? null : '/events',
          detailLabel: isAdv ? null : 'Etkinlik Ekranına Git',
        });
      }
    }

    // ------------------------------------------------------------------------
    // SOURCE 3: Board & Unit Meetings (strictly filtered via canAccessMeeting)
    // ------------------------------------------------------------------------
    if (['master', 'personal', 'unit', 'meeting'].includes(viewMode)) {
      const mtgRows = await dbClient.query<any>(
        `SELECT m.id, m.meeting_type, m.unit_id, u.name AS unit_name, u.slug AS unit_slug,
                m.title, m.scheduled_at, m.location, m.status, m.created_by
         FROM board_meetings m
         LEFT JOIN units u ON u.id = m.unit_id
         WHERE m.scheduled_at IS NOT NULL AND TRIM(m.scheduled_at) <> '' AND m.status != 'cancelled'
         ORDER BY m.scheduled_at ASC`,
      );
      for (const m of mtgRows) {
        const mUnitId = m.unit_id ? Number(m.unit_id) : null;
        const allowed = canAccessMeeting(authz, {
          meetingType: m.meeting_type,
          unitId: mUnitId,
          createdBy: Number(m.created_by),
        });
        if (!allowed) continue;

        if (unitFilterSet) {
          if (!mUnitId || !unitFilterSet.has(mUnitId)) continue;
        } else if (viewMode === 'unit') {
          if (m.meeting_type !== 'unit' || !mUnitId) continue;
          if (!isExecutive(authz.actor) && !myUnitSet.has(mUnitId)) continue;
        }

        const meetingLabel =
          m.meeting_type === 'executive_board'
            ? 'Yürütme Kurulu Toplantısı'
            : m.meeting_type === 'advisory'
              ? 'Danışma Kurulu Toplantısı'
              : 'Birim Toplantısı';

        const detailPath =
          m.meeting_type === 'executive_board'
            ? '/secretariat'
            : mUnitId && m.unit_slug
              ? `/units/${m.unit_slug}/meetings`
              : '/secretariat';

        items.push({
          id: `meeting-${m.id}`,
          numericId: Number(m.id),
          sourceType: 'meeting',
          editable: false,
          title: `[Toplantı] ${m.title}`,
          description: `${meetingLabel} · Durum: ${m.status}`,
          scope: m.meeting_type === 'unit' ? 'unit' : m.meeting_type === 'executive_board' ? 'executive' : 'organization',
          unitId: mUnitId,
          unitName: m.unit_name || (m.meeting_type === 'executive_board' ? 'Yürütme Kurulu' : 'Kurumsal'),
          startAt: String(m.scheduled_at).includes('T') ? m.scheduled_at : `${m.scheduled_at}T18:00:00`,
          endAt: String(m.scheduled_at).includes('T') ? m.scheduled_at : `${m.scheduled_at}T19:00:00`,
          location: m.location || '',
          category: m.meeting_type === 'executive_board' ? 'executive' : 'meeting',
          colorHex: m.meeting_type === 'executive_board' ? CATEGORY_COLORS.executive : CATEGORY_COLORS.meeting,
          sharedToMaster: m.meeting_type !== 'unit',
          detailPath: isAdv ? null : detailPath,
          detailLabel: isAdv ? null : 'Toplantı Ekranına Git',
        });
      }
    }

    // ------------------------------------------------------------------------
    // SOURCE 4: Ensemble Rehearsals (only authorized ensemble/artistic/exec)
    // ------------------------------------------------------------------------
    if (['master', 'personal', 'ensemble', 'rehearsal', 'production'].includes(viewMode) && !unitFilterSet) {
      const rehRows = await dbClient.query<any>(
        `SELECT r.id, r.production_id, r.title, r.scheduled_at, r.location, p.title AS prod_title
         FROM ensemble_rehearsals r
         JOIN ensemble_productions p ON p.id = r.production_id`,
      );
      for (const r of rehRows) {
        const canSee =
          isExecutive(authz.actor) ||
          authz.ensembleAssignments.some((a) => a.productionId === Number(r.production_id)) ||
          (authz.artisticUnitId !== null && canAccessUnitWorkspace(authz, authz.artisticUnitId));
        if (!canSee) continue;
        items.push({
          id: `rehearsal-${r.id}`,
          numericId: Number(r.id),
          sourceType: 'rehearsal',
          editable: false,
          title: `[Prova] ${r.title} (${r.prod_title})`,
          description: 'Ensemble Consensus Prova Planı',
          scope: 'ensemble',
          unitId: authz.artisticUnitId,
          unitName: 'Sanat / Ensemble Consensus',
          startAt: r.scheduled_at,
          endAt: r.scheduled_at,
          location: r.location || '',
          category: 'rehearsal',
          colorHex: CATEGORY_COLORS.rehearsal,
          sharedToMaster: true,
          detailPath: '/ensemble',
          detailLabel: 'Ensemble Ekranına Git',
        });
      }
    }

    // ------------------------------------------------------------------------
    // SOURCE 5: Open Calls Deadlines
    // ------------------------------------------------------------------------
    if (['master', 'personal', 'open_call', 'unit'].includes(viewMode)) {
      const callRows = await dbClient.query<any>(
        `SELECT c.id, c.title, c.deadline, c.unit_id, u.name AS unit_name, c.status
         FROM artistic_open_calls c
         LEFT JOIN units u ON u.id = c.unit_id
         WHERE c.deadline != ''`,
      );
      for (const c of callRows) {
        const cUnitId = c.unit_id ? Number(c.unit_id) : null;
        if (unitFilterSet) {
          if (!cUnitId || !unitFilterSet.has(cUnitId)) continue;
        } else if (viewMode === 'unit' && !isExecutive(authz.actor)) {
          if (!cUnitId || !myUnitSet.has(cUnitId)) continue;
        }
        items.push({
          id: `call-${c.id}`,
          numericId: Number(c.id),
          sourceType: 'open_call',
          editable: false,
          title: `[Açık Çağrı Son Tarih] ${c.title}`,
          description: `Durum: ${c.status}`,
          scope: 'organization',
          unitId: cUnitId,
          unitName: c.unit_name || 'Sanat Koordinatörlüğü',
          startAt: String(c.deadline).includes('T') ? c.deadline : `${c.deadline}T17:00:00`,
          endAt: String(c.deadline).includes('T') ? c.deadline : `${c.deadline}T18:00:00`,
          location: 'ÇMP Portal',
          category: 'open_call',
          colorHex: CATEGORY_COLORS.open_call,
          sharedToMaster: true,
          detailPath: isAdv ? null : '/open-calls',
          detailLabel: isAdv ? null : 'Açık Çağrılara Git',
        });
      }
    }

    // ------------------------------------------------------------------------
    // SOURCE 6: Task Deadlines (strictly RBAC-filtered, personal vs unit scope)
    // ------------------------------------------------------------------------
    if (includeTasks && !isAdv && ['master', 'personal', 'unit', 'tasks'].includes(viewMode)) {
      const taskRows = await dbClient.query<any>(
        `SELECT t.id, t.code, t.title, t.status, t.priority, t.unit_id, u.name AS unit_name,
                t.project_id, t.creator_id, t.assignee_id, t.due_date, t.is_cross_unit
         FROM tasks t
         LEFT JOIN units u ON u.id = t.unit_id
         WHERE t.due_date IS NOT NULL AND t.due_date != '' AND t.status NOT IN ('completed', 'cancelled')`,
      );
      for (const t of taskRows) {
        const tUnitId = t.unit_id ? Number(t.unit_id) : null;
        const creatorId = Number(t.creator_id);
        const assigneeId = t.assignee_id ? Number(t.assignee_id) : null;

        if (unitFilterSet) {
          if (!tUnitId || !unitFilterSet.has(tUnitId)) continue;
        } else if (viewMode === 'personal') {
          if (assigneeId !== req.user!.id && creatorId !== req.user!.id) continue;
        } else if (viewMode === 'master' && !isExecutive(authz.actor)) {
          // On Ortak CMP Takvimi, non-executives see only tasks relevant to themselves (assigned or created)
          if (assigneeId !== req.user!.id && creatorId !== req.user!.id) continue;
        } else if (viewMode === 'unit' && !isExecutive(authz.actor)) {
          if (!tUnitId || !myUnitSet.has(tUnitId)) continue;
        }

        const ok = canAccessTask(authz, {
          unitId: tUnitId,
          creatorId,
          assigneeId,
          isCrossUnit: Boolean(t.is_cross_unit),
        });
        if (!ok) continue;

        items.push({
          id: `task-${t.id}`,
          numericId: Number(t.id),
          sourceType: 'task',
          editable: true,
          title: `[${t.code}] ${t.title}`,
          description: `Öncelik: ${t.priority} · Durum: ${t.status}`,
          scope: tUnitId ? 'unit' : 'organization',
          unitId: tUnitId,
          unitName: t.unit_name || null,
          projectId: t.project_id ? Number(t.project_id) : null,
          startAt: `${String(t.due_date).slice(0, 10)}T12:00:00`,
          endAt: `${String(t.due_date).slice(0, 10)}T13:00:00`,
          location: t.unit_name || 'Görev Termini',
          category: 'task',
          colorHex: CATEGORY_COLORS.task,
          sharedToMaster: true,
          detailPath: '/tasks',
          detailLabel: 'Görev Panosuna Git',
        });
      }
    }

    // ------------------------------------------------------------------------
    // SOURCE 7: Shared Organization Announcements (Ortak CMP Takvimi & Personal)
    // ------------------------------------------------------------------------
    if (['master', 'personal'].includes(viewMode) && !unitFilterSet) {
      const annRows = await dbClient.query<any>(
        `SELECT id, title, body, published_at, is_pinned
         FROM announcements
         WHERE audience_type = 'organization'
         ORDER BY published_at DESC
         LIMIT 15`,
      );
      for (const a of annRows) {
        const pubDate = String(a.published_at || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(pubDate)) continue;
        items.push({
          id: `announcement-${a.id}`,
          numericId: Number(a.id),
          sourceType: 'announcement',
          editable: false,
          title: `[Duyuru] ${a.title}`,
          description: String(a.body || '').slice(0, 220),
          scope: 'organization',
          unitId: null,
          unitName: 'Kurumsal Duyuru',
          startAt: `${pubDate}T10:00:00`,
          endAt: `${pubDate}T10:30:00`,
          location: 'Resmi Duyurular',
          category: 'announcement',
          colorHex: CATEGORY_COLORS.announcement,
          sharedToMaster: true,
          detailPath: '/announcements',
          detailLabel: 'Duyurulara Git',
        });
      }
    }

    // ------------------------------------------------------------------------
    // SOURCE 8: Scheduled Corporate Comms Content Publish Dates (Comms/Exec/Linked)
    // ------------------------------------------------------------------------
    if (
      commsUnitId !== null &&
      !isAdv &&
      canAccessUnitWorkspace(authz, commsUnitId) &&
      ['master', 'personal', 'unit'].includes(viewMode)
    ) {
      const includeComms = !unitFilterSet || unitFilterSet.has(commsUnitId);
      if (includeComms) {
        const commsRows = await dbClient.query<any>(
          `SELECT c.id, c.title, c.channel, c.stage, c.scheduled_for, c.campaign_name,
                  c.owner_id, u.full_name AS owner_name
           FROM comm_content_items c
           LEFT JOIN users u ON u.id = c.owner_id
           WHERE c.scheduled_for IS NOT NULL AND TRIM(c.scheduled_for) <> ''`,
        );
        for (const c of commsRows) {
          if (viewMode === 'personal' && Number(c.owner_id) !== req.user!.id) continue;
          const sched = String(c.scheduled_for).trim();
          const startAt = sched.includes('T') ? sched : `${sched.slice(0, 10)}T11:00:00`;
          items.push({
            id: `comms-${c.id}`,
            numericId: Number(c.id),
            sourceType: 'comms_content',
            editable: false,
            title: `[Yayın · ${c.channel}] ${c.title}`,
            description: `Aşama: ${c.stage}${c.owner_name ? ` · Sorumlu: ${c.owner_name}` : ''}${c.campaign_name ? ` · Kampanya: ${c.campaign_name}` : ''}`,
            scope: 'unit',
            unitId: commsUnitId,
            unitName: 'Kurumsal İletişim Koordinatörlüğü',
            startAt,
            endAt: startAt,
            location: c.channel || 'Sosyal Medya',
            category: 'comms_publish',
            colorHex: CATEGORY_COLORS.comms_publish,
            sharedToMaster: false,
            detailPath: '/units/kurumsal-iletisim/content_studio',
            detailLabel: 'İçerik Stüdyosuna Git',
          });
        }
      }
    }

    const deduped = dedupeCalendarItems(items).filter((item) => matchesCalendarTypeFilter(item, typeFilter));
    deduped.sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)));

    const canCreateAny =
      !isAdv &&
      (isExecutive(authz.actor) ||
        coordinatedUnitIds.length > 0 ||
        accessibleUnits.some((u) => hasUnitPermission(authz, u.id, 'create_calendar')) ||
        viewMode === 'personal');

    return res.json({
      items: deduped,
      meta: {
        viewMode,
        typeFilter,
        canCreate: canCreateAny,
        isAdvisory: isAdv,
        accessibleUnits,
        myUnitIds,
        coordinatedUnitIds,
        isMultiUnitCoordinator: coordinatedUnitIds.length > 1,
        unitSlugById: Object.fromEntries(unitSlugById.entries()),
      },
    });
  });

  router.post('/calendar/v2/events', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const {
      title,
      description = '',
      scope = 'organization',
      unitId = null,
      startAt,
      endAt = null,
      location = '',
      category = 'meeting',
      colorHex,
      sharedToMaster = false,
      projectId = null,
      eventId = null,
      productionId = null,
      visibilityNote = '',
    } = req.body || {};

    if (!title || !startAt) {
      return res.status(400).json({ error: 'Takvim kaydı başlığı ve başlangıç tarihi zorunludur.' });
    }
    const validScopes = new Set(['organization', 'unit', 'project', 'ensemble', 'personal', 'executive']);
    const normalizedScope = validScopes.has(String(scope)) ? String(scope) : 'organization';
    const numericUnitId = unitId ? Number(unitId) : null;

    const createPerm = canCreateCalendarEntry(req.authz!, normalizedScope, numericUnitId);
    if (!createPerm.allowed) {
      return res.status(403).json({ error: createPerm.reason || 'Takvim kaydı oluşturma yetkiniz yok.' });
    }

    const finalColor = colorHex || CATEGORY_COLORS[category] || '#004AC6';
    const r = await dbClient.run(
      `INSERT INTO calendar_events
       (title, description, scope, unit_id, start_at, end_at, location, event_type, category, color_hex, shared_to_master, project_id, event_id, production_id, visibility_note, creator_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(title).trim(),
        String(description).trim(),
        normalizedScope,
        numericUnitId,
        String(startAt),
        endAt ? String(endAt) : null,
        String(location).trim(),
        String(category),
        String(category),
        String(finalColor),
        sharedToMaster ? 1 : 0,
        projectId ? Number(projectId) : null,
        eventId ? Number(eventId) : null,
        productionId ? Number(productionId) : null,
        String(visibilityNote).trim(),
        req.user!.id,
      ],
    );

    await writeAuditLogAsync(req.user!, 'calendar.event.created', 'calendar_event', r.lastInsertRowid, {
      title,
      scope: normalizedScope,
      startAt,
      sharedToMaster: Boolean(sharedToMaster),
    });
    return res.status(201).json({ id: r.lastInsertRowid });
  });

  // Drag-and-drop move / reschedule / update + conflict detection
  router.patch('/calendar/v2/events/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const rawId = String(req.params.id);
    const { startAt, endAt, title, description, location, sharedToMaster, category, colorHex } = req.body || {};

    // Support dragging a task deadline directly on the calendar
    if (rawId.startsWith('task-')) {
      const taskId = Number(rawId.replace('task-', ''));
      const task = await dbClient.get<any>('SELECT * FROM tasks WHERE id = ?', [taskId]);
      if (!task) return res.status(404).json({ error: 'Görev bulunamadı.' });
      const canAccess = canAccessTask(req.authz!, {
        unitId: task.unit_id ? Number(task.unit_id) : null,
        creatorId: Number(task.creator_id),
        assigneeId: task.assignee_id ? Number(task.assignee_id) : null,
        isCrossUnit: Boolean(task.is_cross_unit),
      });
      if (!canAccess) return res.status(403).json({ error: 'Bu görevin tarihini değiştirme yetkiniz yok.' });
      const nextDueDate = String(startAt || '').slice(0, 10);
      if (!nextDueDate) return res.status(400).json({ error: 'Geçerli bir yeni teslim tarihi gereklidir.' });

      await dbClient.run('UPDATE tasks SET due_date = ?, updated_at = ? WHERE id = ?', [
        nextDueDate,
        utcNowSql(),
        taskId,
      ]);
      await writeAuditLogAsync(req.user!, 'calendar.task_rescheduled', 'task', taskId, {
        previousDueDate: task.due_date,
        newDueDate: nextDueDate,
      });
      return res.json({ ok: true, conflicts: [] });
    }

    const numericId = Number(rawId.replace('cal-', ''));
    const existing = await dbClient.get<any>('SELECT * FROM calendar_events WHERE id = ?', [numericId]);
    if (!existing) return res.status(404).json({ error: 'Takvim kaydı bulunamadı.' });

    const expectedVersion = req.body?.expectedVersion !== undefined ? Number(req.body.expectedVersion) : null;
    const currentVersion = Number(existing.version || 1);
    if (expectedVersion !== null && expectedVersion !== currentVersion) {
      return res.status(409).json({
        error: 'Bu takvim kaydı başka bir kullanıcı tarafından güncellenmiş. Lütfen takvimi yenileyip tekrar deneyin.',
        latestVersion: currentVersion,
      });
    }

    const canEdit =
      isExecutive(req.authz!.actor) ||
      Number(existing.creator_id) === req.user!.id ||
      (existing.unit_id ? hasUnitPermission(req.authz!, Number(existing.unit_id), 'create_calendar') : false);
    if (!canEdit) {
      return res.status(403).json({ error: 'Bu takvim kaydını taşıma veya düzenleme yetkiniz yok.' });
    }

    const nextStart = startAt ? String(startAt) : existing.start_at;
    const nextEnd = endAt !== undefined ? (endAt ? String(endAt) : null) : existing.end_at;
    const nextTitle = title !== undefined ? String(title).trim() : existing.title;
    const nextDesc = description !== undefined ? String(description).trim() : existing.description;
    const nextLoc = location !== undefined ? String(location).trim() : existing.location;
    const nextShared = sharedToMaster !== undefined ? (sharedToMaster ? 1 : 0) : existing.shared_to_master;
    const nextCategory = category !== undefined ? String(category) : existing.category;
    const nextColor = colorHex !== undefined ? String(colorHex) : existing.color_hex;

    // Detect same-day/same-slot potential conflicts (non-blocking warning returned to client)
    const dayPrefix = nextStart.slice(0, 10);
    const sameDayConflicts = await dbClient.query<{ id: number; title: string; start_at: string; location: string }>(
      `SELECT id, title, start_at, location FROM calendar_events
       WHERE id != ? AND start_at LIKE ?
       LIMIT 5`,
      [numericId, `${dayPrefix}%`],
    );

    // Impact analysis when date changes on concert/production/linked event
    let impactAnalysis: {
      dateChanged: boolean;
      affectedTasks: number;
      affectedRehearsals: number;
      approvalProposed: boolean;
    } = {
      dateChanged: false,
      affectedTasks: 0,
      affectedRehearsals: 0,
      approvalProposed: false,
    };

    const dateChanged = String(existing.start_at).slice(0, 10) !== dayPrefix;
    if (dateChanged && (existing.category === 'concert' || existing.category === 'production' || existing.production_id || existing.event_id)) {
      const taskRow = await dbClient.get<{ c: number }>(
        `SELECT COUNT(*) AS c FROM tasks WHERE status NOT IN ('completed','cancelled') AND (unit_id = ? OR event_name LIKE ?)`,
        [existing.unit_id || -1, `%${existing.title.slice(0, 16)}%`],
      );
      const rehRow = existing.production_id
        ? await dbClient.get<{ c: number }>('SELECT COUNT(*) AS c FROM ensemble_rehearsals WHERE production_id = ?', [existing.production_id])
        : { c: 0 };

      impactAnalysis = {
        dateChanged: true,
        affectedTasks: Number(taskRow?.c || 0),
        affectedRehearsals: Number(rehRow?.c || 0),
        approvalProposed: true,
      };

      await dbClient.run(
        `INSERT INTO automation_approval_queue (scenario_key, title, impact_summary, proposed_actions_json, status, requested_by)
         VALUES ('concert_date_changed', ?, ?, ?, 'pending_approval', ?)`,
        [
          `Tarih Değişikliği Etki Analizi: ${nextTitle}`,
          `Tarih ${String(existing.start_at).slice(0, 10)} → ${dayPrefix} olarak değiştirildi. Etkilenebilecek ${impactAnalysis.affectedTasks} görev ve ${impactAnalysis.affectedRehearsals} prova tespit edildi.`,
          JSON.stringify([
            'İlgili görevlerin teslim tarihlerini gözden geçir ve güncelle',
            'İlgili sanatçı, topluluk ve birim üyelerine tarih değişikliği bildirimi gönder',
            'Salon/erişilebilirlik kontrol listesini yeni tarihe göre doğrula',
          ]),
          req.user!.id,
        ],
      );
    }

    const nextVersion = currentVersion + 1;
    await dbClient.run(
      `UPDATE calendar_events
       SET title = ?, description = ?, start_at = ?, end_at = ?, location = ?,
           shared_to_master = ?, category = ?, event_type = ?, color_hex = ?, version = ?
       WHERE id = ?`,
      [nextTitle, nextDesc, nextStart, nextEnd, nextLoc, nextShared, nextCategory, nextCategory, nextColor, nextVersion, numericId],
    );

    await writeAuditLogAsync(req.user!, 'calendar.event.updated', 'calendar_event', numericId, {
      previousStartAt: existing.start_at,
      newStartAt: nextStart,
      sharedToMaster: Boolean(nextShared),
      version: nextVersion,
      impactAnalysis,
    });

    return res.json({
      ok: true,
      version: nextVersion,
      impactAnalysis,
      conflicts: sameDayConflicts.map((c) => ({
        id: Number(c.id),
        title: c.title,
        startAt: c.start_at,
        location: c.location,
      })),
    });
  });

  router.delete('/calendar/v2/events/:id', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const numericId = Number(String(req.params.id).replace('cal-', ''));
    const existing = await dbClient.get<any>('SELECT * FROM calendar_events WHERE id = ?', [numericId]);
    if (!existing) return res.status(404).json({ error: 'Takvim kaydı bulunamadı.' });

    const canDelete =
      isExecutive(req.authz!.actor) ||
      Number(existing.creator_id) === req.user!.id ||
      (existing.unit_id ? hasUnitPermission(req.authz!, Number(existing.unit_id), 'create_calendar') : false);
    if (!canDelete) {
      return res.status(403).json({ error: 'Bu takvim kaydını silme yetkiniz yok.' });
    }
    await dbClient.run('DELETE FROM calendar_events WHERE id = ?', [numericId]);
    await writeAuditLogAsync(req.user!, 'calendar.event.deleted', 'calendar_event', numericId, { title: existing.title });
    return res.json({ ok: true });
  });

  // ==========================================================================
  // 2. ŞEMALAR — ORGANIZASYON ŞEMASI & TEŞKİLAT ŞEMASI (STRICT GAD + HR COORD ONLY)
  // ==========================================================================
  router.get('/diagrams/:type', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canManageOrgDiagrams(req.authz!)) {
      return res.status(403).json({
        error: 'Organizasyon Şeması ve Teşkilat Şeması yalnızca Genel Sanat Yönetmeni ve İnsan Kaynakları Koordinatörü tarafından görüntülenebilir ve düzenlenebilir.',
      });
    }
    const diagramType = req.params.type === 'personnel' ? 'personnel' : req.params.type === 'organization' ? 'organization' : null;
    if (!diagramType) {
      return res.status(400).json({ error: 'Geçersiz şema türü. Yalnızca organization veya personnel desteklenir.' });
    }

    const existing = await dbClient.get<any>(
      `SELECT d.*, u.full_name AS updater_name
       FROM org_diagrams d
       LEFT JOIN users u ON u.id = d.updated_by
       WHERE d.diagram_type = ?`,
      [diagramType],
    );

    if (existing) {
      const revisions = await dbClient.query<any>(
        `SELECT r.id, r.version, r.change_note, r.created_at, u.full_name AS saved_by_name
         FROM org_diagram_revisions r
         LEFT JOIN users u ON u.id = r.saved_by
         WHERE r.diagram_id = ?
         ORDER BY r.version DESC
         LIMIT 20`,
        [existing.id],
      );
      return res.json({
        diagram: {
          id: Number(existing.id),
          diagramType: existing.diagram_type,
          title: existing.title,
          nodes: safeJsonParse(existing.nodes_json, []),
          edges: safeJsonParse(existing.edges_json, []),
          viewport: safeJsonParse(existing.viewport_json, { x: 0, y: 0, zoom: 1 }),
          version: Number(existing.version || 1),
          updatedByName: existing.updater_name || null,
          updatedAt: existing.updated_at,
        },
        revisions,
      });
    }

    // Hydrate initial graph dynamically from real database units / active members (ZERO fake staff!)
    if (diagramType === 'organization') {
      const units = await dbClient.query<{ id: number; slug: string; name: string; is_active: number }>(
        'SELECT id, slug, name, is_active FROM units WHERE is_active = 1 ORDER BY sort_order ASC',
      );
      const nodes: any[] = [
        { id: 'org-gad', label: 'Genel Sanat Yönetmeni', subtitle: 'Kurumsal Üst Yönetim & Temsil', kind: 'executive', x: 416, y: 36, width: 216, color: '#004AC6' },
        { id: 'org-sg', label: 'Genel Sekreterlik', subtitle: 'İdari Yönetim, Kararlar & Evrak', kind: 'executive', x: 416, y: 164, width: 216, color: '#1A1C1C' },
      ];
      const edges: any[] = [
        { id: 'e-gad-sg', source: 'org-gad', target: 'org-sg', label: 'Yönetim Hattı' },
      ];
      units.forEach((u, idx) => {
        const nodeId = `unit-${u.id}`;
        nodes.push({
          id: nodeId,
          label: u.name,
          subtitle: 'Koordinatörlük Birimi',
          kind: 'unit',
          unitId: Number(u.id),
          x: 20 + idx * 204,
          y: 316,
          width: 192,
          color: '#2563EB',
        });
        edges.push({ id: `e-sg-${u.id}`, source: 'org-sg', target: nodeId, label: 'Bağlı Birim' });
      });

      return res.json({
        diagram: {
          id: null,
          diagramType: 'organization',
          title: 'Çağdaş Müzik Platformu — Kurumsal Organizasyon Şeması',
          nodes,
          edges,
          viewport: { x: 0, y: 0, zoom: 1 },
          version: 0,
          updatedByName: null,
          updatedAt: null,
        },
        revisions: [],
      });
    }

    // Personnel diagram hydrated strictly from real active users in DB
    const users = await dbClient.query<any>(
      `SELECT u.id, u.full_name, u.title, u.global_role,
              (SELECT un.name FROM active_unit_coordinators c JOIN units un ON un.id = c.unit_id WHERE c.user_id = u.id LIMIT 1) AS coord_unit,
              (SELECT un.name FROM unit_memberships m JOIN units un ON un.id = m.unit_id WHERE m.user_id = u.id AND m.is_active = 1 LIMIT 1) AS member_unit
       FROM users u
       WHERE u.is_active = 1 AND u.global_role != 'external_collaborator'
       ORDER BY CASE u.global_role WHEN 'general_artistic_director' THEN 1 WHEN 'secretary_general' THEN 2 ELSE 3 END, u.id ASC`,
    );

    const nodes: any[] = [];
    const edges: any[] = [];
    let topNodeId: string | null = null;
    let rowIdx = 0;

    for (const u of users) {
      const nodeId = `person-${u.id}`;
      const isTop = u.global_role === 'general_artistic_director';
      const isSg = u.global_role === 'secretary_general';
      const roleSubtitle = u.coord_unit
        ? `${u.coord_unit} Koordinatörü`
        : u.title || (isTop ? 'Genel Sanat Yönetmeni' : isSg ? 'Genel Sekreter' : u.member_unit || 'ÇMP Üyesi');

      nodes.push({
        id: nodeId,
        label: u.full_name,
        subtitle: roleSubtitle,
        kind: 'person',
        userId: Number(u.id),
        x: isTop ? 420 : isSg ? 420 : 80 + (rowIdx % 4) * 240,
        y: isTop ? 40 : isSg ? 180 : 340 + Math.floor(rowIdx / 4) * 150,
        color: isTop ? '#004AC6' : isSg ? '#1A1C1C' : '#2563EB',
      });

      if (isTop) {
        topNodeId = nodeId;
      } else {
        if (!isSg) rowIdx++;
        if (topNodeId) {
          edges.push({ id: `ep-${topNodeId}-${nodeId}`, source: topNodeId, target: nodeId, label: '' });
        }
      }
    }

    return res.json({
      diagram: {
        id: null,
        diagramType: 'personnel',
        title: 'Çağdaş Müzik Platformu — Teşkilat Şeması',
        nodes,
        edges,
        viewport: { x: 0, y: 0, zoom: 1 },
        version: 0,
        updatedByName: null,
        updatedAt: null,
      },
      revisions: [],
    });
  });

  router.put('/diagrams/:type', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    if (!canManageOrgDiagrams(req.authz!)) {
      return res.status(403).json({
        error: 'Şema kaydetme yetkisi yalnızca Genel Sanat Yönetmeni ve İnsan Kaynakları Koordinatörüne aittir.',
      });
    }
    const diagramType = req.params.type === 'personnel' ? 'personnel' : req.params.type === 'organization' ? 'organization' : null;
    if (!diagramType) return res.status(400).json({ error: 'Geçersiz şema türü.' });

    const {
      title,
      nodes = [],
      edges = [],
      viewport = { x: 0, y: 0, zoom: 1 },
      changeNote = 'Şema güncellendi',
      expectedVersion,
    } = req.body || {};
    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return res.status(400).json({ error: 'Düğüm (nodes) ve bağlantı (edges) listeleri dizi olmalıdır.' });
    }

    const existing = await dbClient.get<{ id: number; version: number }>(
      'SELECT id, version FROM org_diagrams WHERE diagram_type = ?',
      [diagramType],
    );
    if (existing && expectedVersion !== undefined && Number(expectedVersion) !== Number(existing.version)) {
      return res.status(409).json({
        error: `Şema başka bir yetkili tarafından v${existing.version} sürümüne güncellenmiş. Veri kaybını önlemek için lütfen şemayı yenileyin.`,
        latestVersion: Number(existing.version),
      });
    }
    const nowSql = utcNowSql();
    let diagramId: number;
    let nextVersion: number;

    if (existing) {
      diagramId = Number(existing.id);
      nextVersion = Number(existing.version || 1) + 1;
      await dbClient.run(
        `UPDATE org_diagrams
         SET title = ?, nodes_json = ?, edges_json = ?, viewport_json = ?, version = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`,
        [
          String(title || (diagramType === 'organization' ? 'Kurumsal Organizasyon Şeması' : 'Teşkilat Şeması')).trim(),
          JSON.stringify(nodes),
          JSON.stringify(edges),
          JSON.stringify(viewport),
          nextVersion,
          req.user!.id,
          nowSql,
          diagramId,
        ],
      );
    } else {
      nextVersion = 1;
      const ins = await dbClient.run(
        `INSERT INTO org_diagrams (diagram_type, title, nodes_json, edges_json, viewport_json, version, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          diagramType,
          String(title || (diagramType === 'organization' ? 'Kurumsal Organizasyon Şeması' : 'Teşkilat Şeması')).trim(),
          JSON.stringify(nodes),
          JSON.stringify(edges),
          JSON.stringify(viewport),
          req.user!.id,
          nowSql,
        ],
      );
      diagramId = ins.lastInsertRowid;
    }

    await dbClient.run(
      `INSERT INTO org_diagram_revisions (diagram_id, version, nodes_json, edges_json, change_note, saved_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [diagramId, nextVersion, JSON.stringify(nodes), JSON.stringify(edges), String(changeNote).trim(), req.user!.id],
    );

    await writeAuditLogAsync(req.user!, 'diagram.saved', 'org_diagram', diagramId, {
      diagramType,
      version: nextVersion,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    });

    return res.json({ ok: true, id: diagramId, version: nextVersion });
  });

  // ==========================================================================
  // 3. PERSISTENT DRAG & DROP REORDERING (Tasks, Milestones, Documents, Dashboard Layout)
  // ==========================================================================
  router.patch('/tasks/reorder', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const items: { id?: number; taskId?: number; status?: string; sortOrder?: number }[] = Array.isArray(req.body?.items)
      ? req.body.items
      : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Sıralanacak görev listesi boş olamaz.' });
    }
    const validStatuses = new Set(['backlog', 'planned', 'in_progress', 'under_review', 'waiting', 'blocked', 'completed', 'cancelled']);
    let updatedCount = 0;

    for (const item of items) {
      const targetTaskId = Number(item.taskId ?? item.id);
      if (!Number.isInteger(targetTaskId) || targetTaskId <= 0) continue;
      const task = await dbClient.get<any>('SELECT * FROM tasks WHERE id = ?', [targetTaskId]);
      if (!task) continue;
      const allowed = canAccessTask(req.authz!, {
        unitId: task.unit_id ? Number(task.unit_id) : null,
        creatorId: Number(task.creator_id),
        assigneeId: task.assignee_id ? Number(task.assignee_id) : null,
        isCrossUnit: Boolean(task.is_cross_unit),
      });
      if (!allowed) {
        return res.status(403).json({ error: `Yetkiniz olmayan bir görevi taşıyamazsınız (${task.code}).` });
      }
      const nextStatus = item.status && validStatuses.has(item.status) ? item.status : task.status;
      await dbClient.run(
        'UPDATE tasks SET status = ?, sort_order = ?, updated_at = ? WHERE id = ?',
        [nextStatus, Number(item.sortOrder) || 0, utcNowSql(), task.id],
      );
      updatedCount++;
    }

    await writeAuditLogAsync(req.user!, 'tasks.reordered', 'task', 'batch', { updatedCount });
    return res.json({ ok: true, updatedCount });
  });

  router.patch('/projects/:id/milestones/reorder', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const projectId = Number(req.params.id);
    const project = await dbClient.get<any>('SELECT * FROM projects WHERE id = ?', [projectId]);
    if (!project) return res.status(404).json({ error: 'Proje bulunamadı.' });
    if (project.unit_id && !isExecutive(req.authz!.actor) && !canAccessUnitWorkspace(req.authz!, Number(project.unit_id))) {
      return res.status(403).json({ error: 'Bu projenin aşamalarını sıralama yetkiniz yok.' });
    }
    const rawIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds
      : Array.isArray(req.body?.milestoneIds)
        ? req.body.milestoneIds
        : [];
    const orderedIds: number[] = rawIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
    for (let idx = 0; idx < orderedIds.length; idx++) {
      await dbClient.run(
        'UPDATE project_milestones SET sort_order = ? WHERE id = ? AND project_id = ?',
        [idx + 1, orderedIds[idx], projectId],
      );
    }
    await writeAuditLogAsync(req.user!, 'project.milestones.reordered', 'project', projectId, { count: orderedIds.length });
    return res.json({ ok: true });
  });

  router.patch('/documents/reorder', requireAuth, requireInternalUser, async (req: AuthedRequest, res) => {
    const orderedIds: number[] = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
    for (let idx = 0; idx < orderedIds.length; idx++) {
      await dbClient.run('UPDATE documents SET sort_order = ? WHERE id = ?', [idx + 1, orderedIds[idx]]);
    }
    await writeAuditLogAsync(req.user!, 'documents.reordered', 'document', 'batch', { count: orderedIds.length });
    return res.json({ ok: true });
  });

  router.get('/settings/dashboard-layout', requireAuth, async (req: AuthedRequest, res) => {
    const row = await dbClient.get<{ dashboard_layout_json: string }>(
      'SELECT dashboard_layout_json FROM user_profiles WHERE user_id = ?',
      [req.user!.id],
    );
    return res.json({ layout: safeJsonParse<string[]>(row?.dashboard_layout_json, []) });
  });

  router.put('/settings/dashboard-layout', requireAuth, async (req: AuthedRequest, res) => {
    const layout: string[] = Array.isArray(req.body?.layout)
      ? req.body.layout.map((k: unknown) => String(k)).slice(0, 12)
      : [];
    const existing = await dbClient.get<{ user_id: number }>('SELECT user_id FROM user_profiles WHERE user_id = ?', [req.user!.id]);
    if (existing) {
      await dbClient.run('UPDATE user_profiles SET dashboard_layout_json = ?, updated_at = ? WHERE user_id = ?', [
        JSON.stringify(layout),
        utcNowSql(),
        req.user!.id,
      ]);
    } else {
      await dbClient.run(
        `INSERT INTO user_profiles (user_id, bio, about_me, education, hobbies, avatar_url, portfolio_links_json, artistic_specialties_json, instruments_json, work_areas_json, availability_note, certificates_json, orientation_steps_json, phone_visibility, notification_prefs_json, dashboard_layout_json)
         VALUES (?, '', '', '', '', '', '[]', '[]', '[]', '[]', '', '[]', '[]', 'officers', '{}', ?)`,
        [req.user!.id, JSON.stringify(layout)],
      );
    }
    await writeAuditLogAsync(req.user!, 'dashboard.layout.saved', 'user_profile', req.user!.id, { layout });
    return res.json({ ok: true, layout });
  });

  return router;
}
