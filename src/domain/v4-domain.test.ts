import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateUnitCapacityAndRisk } from './capacityRisk.ts';
import { parseQuickCaptureDeterministic } from './quickCapture.ts';
import {
  canAccessLegalScope,
  canAccessMailboxEmail,
  canAccessParantez,
  canAccessSgDesk,
  canAccessVenture,
  type EntityMembershipLite,
} from './authorization.ts';

describe('CMP OS v4.0.0 — Pure Domain Tests (Capacity & Risk, Quick Capture, Multi-Entity RBAC)', () => {
  it('calculates proportional multi-unit capacity without double-counting, includes unassigned tasks, handles >100% overload and insufficient data', () => {
    const units = [
      { id: 1, slug: 'sanat', name: 'Sanat Yönetimi' },
      { id: 2, slug: 'iletisim', name: 'Kurumsal İletişim' },
      { id: 3, slug: 'etkinlik', name: 'Etkinlik Yönetimi' },
    ];

    // User 10 belongs to BOTH Unit 1 and Unit 2 with 10 hrs/week available -> 5 hrs/week per unit = 10 hrs over 14 days
    // User 11 belongs ONLY to Unit 1 with 8 hrs/week limited (0.5) -> 4 hrs/week = 8 hrs over 14 days
    // Unit 3 has NO members with capacity data -> must return null ("Veri yetersiz"), never fake 0%
    const members = [
      { userId: 10, unitIds: [1, 2], weeklyHoursCapacity: 10, availabilityStatus: 'available' as const },
      { userId: 11, unitIds: [1], weeklyHoursCapacity: 8, availabilityStatus: 'limited' as const },
      { userId: 12, unitIds: [3], weeklyHoursCapacity: 0, availabilityStatus: 'available' as const },
    ];

    const tasks = [
      // Unit 1: net capacity = 10 + 8 = 18h; workload = 6 + 4 (unassigned) = 10h -> 55.6%
      { id: 1, unitId: 1, assigneeId: 10, status: 'in_progress', priority: 'normal', dueDate: '2026-05-10', estimatedHours: 6 },
      { id: 2, unitId: 1, assigneeId: null, status: 'todo', priority: 'high', dueDate: '2026-05-03', estimatedHours: 4 },
      // Unit 2: net capacity = 10h; workload = 8 + 6 = 14h -> 140% overloaded + 1 overdue + 1 blocked -> critical risk
      { id: 3, unitId: 2, assigneeId: 10, status: 'in_progress', priority: 'critical', dueDate: '2026-04-28', estimatedHours: 8 },
      { id: 4, unitId: 2, assigneeId: null, status: 'blocked', priority: 'high', dueDate: '2026-05-02', estimatedHours: 6, isBlocked: true },
      // Unit 3: no capacity data, 1 open task
      { id: 5, unitId: 3, assigneeId: null, status: 'todo', priority: 'normal', dueDate: '2026-05-05', estimatedHours: 3 },
      // Future task outside 14-day window (ignored in 14d window)
      { id: 6, unitId: 1, assigneeId: 10, status: 'todo', priority: 'normal', dueDate: '2026-06-20', estimatedHours: 20 },
    ];

    const reports = calculateUnitCapacityAndRisk({
      units,
      members,
      tasks,
      windowDays: 14,
      nowDate: '2026-05-01',
    });

    const sanat = reports.find((r) => r.unitId === 1)!;
    assert.equal(sanat.netUsableCapacityHours, 18);
    assert.equal(sanat.estimatedActiveWorkloadHours, 10);
    assert.equal(sanat.unassignedTaskCount, 1);
    assert.equal(sanat.capacityUtilizationPct, 55.6);
    assert.equal(sanat.capacityBand, 'balanced');

    const iletisim = reports.find((r) => r.unitId === 2)!;
    assert.equal(iletisim.netUsableCapacityHours, 10);
    assert.equal(iletisim.estimatedActiveWorkloadHours, 14);
    assert.equal(iletisim.capacityUtilizationPct, 140);
    assert.equal(iletisim.capacityBand, 'overloaded');
    assert.equal(iletisim.riskLevel, 'critical');
    assert.ok(iletisim.riskReasons.length >= 2);

    const etkinlik = reports.find((r) => r.unitId === 3)!;
    assert.equal(etkinlik.capacityUtilizationPct, null);
    assert.equal(etkinlik.capacityBand, 'insufficient_data');
    assert.equal(etkinlik.capacityLabel, 'Veri yetersiz');
  });

  it('parses Turkish natural-language Quick Capture into directives, entities, units, dates, and people deterministically', () => {
    const units = [
      { id: 1, slug: 'kurumsal-iletisim', name: 'Kurumsal İletişim Koordinatörlüğü' },
      { id: 2, slug: 'etkinlik-yonetimi', name: 'Etkinlik Yönetimi Koordinatörlüğü' },
    ];
    const people = [
      { id: 1, fullName: 'Efe Özkan' },
      { id: 2, fullName: 'Pınar Azizoğlu' },
    ];

    const founderDir = parseQuickCaptureDeterministic({
      rawText: 'Pınar acil Parantez tüzük taslağını yarın takip et',
      actorRole: 'general_artistic_director',
      units,
      people,
      todayIso: '2026-05-01',
    });
    assert.equal(founderDir.detectedKind, 'directive');
    assert.equal(founderDir.entitySlug, 'parantez');
    assert.equal(founderDir.priority, 'critical');
    assert.equal(founderDir.dueDate, '2026-05-02');
    assert.equal(founderDir.suggestedAssigneeId, 2);
    assert.equal(founderDir.routeToSgDesk, true);
    assert.equal(founderDir.source, 'deterministic');

    const commsTask = parseQuickCaptureDeterministic({
      rawText: 'SanatSahnede lansman için Instagram Reels video çekimi planla 2026-05-15',
      actorRole: 'member',
      units,
      people,
      todayIso: '2026-05-01',
    });
    assert.equal(commsTask.entitySlug, 'sanatsahnede');
    assert.equal(commsTask.suggestedUnitId, 1);
    assert.equal(commsTask.dueDate, '2026-05-15');
  });

  it('enforces strict cross-entity, cross-counsel legal, SG Desk, and delegated Founder mailbox isolation', () => {
    const founder = { id: 1, email: 'efe.ozkan@cagdasmuzik.com', globalRole: 'general_artistic_director' as const };
    const sg = { id: 2, email: 'pinar.azizoglu@cagdasmuzik.com', globalRole: 'secretary_general' as const };
    const member = { id: 3, email: 'uye@cagdasmuzik.com', globalRole: 'member' as const };
    const advisory = { id: 4, email: 'danisma@cagdasmuzik.com', globalRole: 'advisory_board' as const };
    const counselParantez = { id: 5, email: 'kadir.celik@example.org', globalRole: 'external_collaborator' as const };
    const counselCmp = { id: 6, email: 'zeynep.cabuk@example.org', globalRole: 'external_collaborator' as const };

    const parantezCounselMem: EntityMembershipLite[] = [
      { entitySlug: 'parantez', roleKey: 'legal_counsel_parantez', status: 'active' },
    ];
    const cmpCounselMem: EntityMembershipLite[] = [
      { entitySlug: 'cmp', roleKey: 'legal_counsel_cmp', status: 'active' },
    ];
    const ventureOnlyMem: EntityMembershipLite[] = [
      { entitySlug: 'sanatsahnede', roleKey: 'lead', status: 'active' },
    ];

    // Cross-counsel isolation
    assert.equal(canAccessLegalScope(counselParantez, 'parantez_legal', parantezCounselMem), true);
    assert.equal(canAccessLegalScope(counselParantez, 'cmp_legal', parantezCounselMem), false);
    assert.equal(canAccessLegalScope(counselCmp, 'cmp_legal', cmpCounselMem), true);
    assert.equal(canAccessLegalScope(counselCmp, 'parantez_legal', cmpCounselMem), false);
    assert.equal(canAccessLegalScope(advisory, 'cmp_legal', []), false);
    assert.equal(canAccessLegalScope(member, 'parantez_legal', []), false);

    // Venture membership NEVER grants access to Parantez or another venture
    assert.equal(canAccessVenture(member, 'sanatsahnede', ventureOnlyMem), true);
    assert.equal(canAccessVenture(member, 'oyunekipman', ventureOnlyMem), false);
    assert.equal(canAccessParantez(member, ventureOnlyMem), false);

    // SG Desk restricted to Founder & SG
    assert.equal(canAccessSgDesk(founder), true);
    assert.equal(canAccessSgDesk(sg), true);
    assert.equal(canAccessSgDesk(member), false);
    assert.equal(canAccessSgDesk(advisory), false);

    // Delegated Founder mailbox: SG cannot access efe.ozkan@ without explicit active delegation
    assert.equal(
      canAccessMailboxEmail({
        actor: sg,
        mailboxEmail: 'pinar.azizoglu@cagdasmuzik.com',
        ownUnitMailboxEmails: [],
        activeDelegations: [],
      }),
      true,
    );
    assert.equal(
      canAccessMailboxEmail({
        actor: sg,
        mailboxEmail: 'efe.ozkan@cagdasmuzik.com',
        ownUnitMailboxEmails: [],
        activeDelegations: [],
      }),
      false,
    );
    assert.equal(
      canAccessMailboxEmail({
        actor: sg,
        mailboxEmail: 'efe.ozkan@cagdasmuzik.com',
        ownUnitMailboxEmails: [],
        activeDelegations: [
          {
            mailboxEmail: 'efe.ozkan@cagdasmuzik.com',
            delegateUserId: sg.id,
            canRead: true,
            canDraft: true,
            canSend: false,
            isActive: true,
          },
        ],
        intent: 'draft',
      }),
      true,
    );
    assert.equal(
      canAccessMailboxEmail({
        actor: sg,
        mailboxEmail: 'efe.ozkan@cagdasmuzik.com',
        ownUnitMailboxEmails: [],
        activeDelegations: [
          {
            mailboxEmail: 'efe.ozkan@cagdasmuzik.com',
            delegateUserId: sg.id,
            canRead: true,
            canDraft: true,
            canSend: false,
            isActive: true,
          },
        ],
        intent: 'send',
      }),
      false,
    );
  });
});
