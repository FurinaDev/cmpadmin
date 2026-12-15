import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessVenture,
  canAssignVentureRole,
  canPerformUnitAction,
  resolveUserLandingExperience,
  type AuthzContext,
  type EntityMembershipLite,
} from './authorization.ts';
import type { GovernanceSnapshot, UserSummary } from './types.ts';

function makeActor(overrides: Partial<UserSummary>): UserSummary {
  return {
    id: 10,
    email: 'test@cagdasmuzik.com',
    fullName: 'Test Kullanıcı',
    title: 'Üye',
    globalRole: 'member',
    isActive: true,
    accountStatus: 'active',
    unitIds: [1],
    skills: [],
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<GovernanceSnapshot> = {}): GovernanceSnapshot {
  return {
    activeCoordinators: [{ unitId: 1, userId: 20 }],
    activeResponsibles: [
      {
        unitId: 1,
        userId: 21,
        delegatedPermissions: ['create_tasks', 'assign_tasks'],
      },
    ],
    memberships: [
      { unitId: 1, userId: 20 },
      { unitId: 1, userId: 21 },
      { unitId: 1, userId: 40 },
    ],
    executiveBoardMembers: [],
    ...overrides,
  };
}

function makeCtx(actor: UserSummary, snapshot: GovernanceSnapshot): AuthzContext {
  return {
    actor,
    snapshot,
    artisticUnitId: null,
    hrUnitId: null,
    ensembleAssignments: [],
  };
}

describe('CMP OS v4.1.0 — Pure Domain Authorization, Landing & Venture Guard Tests', () => {
  it('routes Parantez & CMP Legal Counsels directly to /legal and NEVER treats them as external artists', () => {
    const snapshot = makeSnapshot();

    const parantezCounsel = makeActor({ id: 30, globalRole: 'external_collaborator', unitIds: [] });
    const parantezLanding = resolveUserLandingExperience(
      makeCtx(parantezCounsel, snapshot),
      [{ entitySlug: 'parantez', roleKey: 'legal_counsel_parantez', status: 'active' }],
    );
    assert.equal(parantezLanding.defaultRoute, '/legal');
    assert.equal(parantezLanding.dashboardPersona, 'legal_counsel');
    assert.equal(parantezLanding.isExternalArtist, false);
    assert.deepEqual(parantezLanding.legalScopes, ['parantez_legal']);

    const cmpCounsel = makeActor({ id: 31, globalRole: 'external_collaborator', unitIds: [] });
    const cmpLanding = resolveUserLandingExperience(
      makeCtx(cmpCounsel, snapshot),
      [{ entitySlug: 'cmp', roleKey: 'legal_counsel_cmp', status: 'active' }],
    );
    assert.equal(cmpLanding.defaultRoute, '/legal');
    assert.equal(cmpLanding.dashboardPersona, 'legal_counsel');
    assert.equal(cmpLanding.isExternalArtist, false);
    assert.deepEqual(cmpLanding.legalScopes, ['cmp_legal']);

    const ventureExternal = makeActor({ id: 32, globalRole: 'external_collaborator', unitIds: [] });
    const ventureLanding = resolveUserLandingExperience(
      makeCtx(ventureExternal, snapshot),
      [{ entitySlug: 'sanatsahnede', roleKey: 'operations', status: 'active' }],
    );
    assert.equal(ventureLanding.defaultRoute, '/ventures');
    assert.equal(ventureLanding.isExternalArtist, false);

    const unassignedExternal = makeActor({ id: 33, globalRole: 'external_collaborator', unitIds: [] });
    const artistLanding = resolveUserLandingExperience(makeCtx(unassignedExternal, snapshot), []);
    assert.equal(artistLanding.defaultRoute, '/artist-portal');
    assert.equal(artistLanding.dashboardPersona, 'external_artist');
    assert.equal(artistLanding.isExternalArtist, true);
  });

  it('enforces action-based unit RBAC: plain members can view/report but are denied create/edit/delete/assign/publish/approve/delegate', () => {
    const snapshot = makeSnapshot();

    const plainMemberAuthz = makeCtx(makeActor({ id: 40, globalRole: 'member', unitIds: [1] }), snapshot);
    assert.equal(canPerformUnitAction(plainMemberAuthz, 1, 'view').allowed, true);
    assert.equal(canPerformUnitAction(plainMemberAuthz, 1, 'report').allowed, true);
    for (const restricted of ['create', 'edit', 'delete', 'assign', 'publish', 'approve', 'delegate'] as const) {
      const check = canPerformUnitAction(plainMemberAuthz, 1, restricted);
      assert.equal(check.allowed, false, `Plain member must be denied "${restricted}" in unit`);
    }

    const coordAuthz = makeCtx(makeActor({ id: 20, globalRole: 'member', unitIds: [1] }), snapshot);
    assert.equal(canPerformUnitAction(coordAuthz, 1, 'create').allowed, true);
    assert.equal(canPerformUnitAction(coordAuthz, 1, 'assign').allowed, true);
    assert.equal(canPerformUnitAction(coordAuthz, 1, 'publish').allowed, true);
    assert.equal(canPerformUnitAction(coordAuthz, 2, 'create').allowed, false);

    const respAuthz = makeCtx(makeActor({ id: 21, globalRole: 'member', unitIds: [1] }), snapshot);
    assert.equal(canPerformUnitAction(respAuthz, 1, 'create').allowed, true);
    assert.equal(canPerformUnitAction(respAuthz, 1, 'assign').allowed, true);
    assert.equal(canPerformUnitAction(respAuthz, 1, 'delete').allowed, false);

    const advisoryAuthz = makeCtx(makeActor({ id: 50, globalRole: 'advisory_board', unitIds: [] }), snapshot);
    assert.equal(canPerformUnitAction(advisoryAuthz, 1, 'view').allowed, false);
  });

  it('enforces explicit revocable venture memberships for SG (no implicit auto-access to newly created ventures)', () => {
    const founder = makeActor({ id: 1, globalRole: 'general_artistic_director' });
    const sg = makeActor({ id: 2, globalRole: 'secretary_general' });
    const sgMemberships: EntityMembershipLite[] = [
      { entitySlug: 'sanatsahnede', roleKey: 'operations', status: 'active' },
      { entitySlug: 'oyunekipman', roleKey: 'operations', status: 'active' },
    ];

    assert.equal(canAccessVenture(founder, 'sanatsahnede', []), true);
    assert.equal(canAccessVenture(founder, 'brand-new-venture', []), true);

    assert.equal(canAccessVenture(sg, 'sanatsahnede', sgMemberships), true);
    assert.equal(canAccessVenture(sg, 'oyunekipman', sgMemberships), true);
    assert.equal(canAccessVenture(sg, 'brand-new-venture', sgMemberships), false);
    assert.equal(canAccessVenture(sg, 'sanatsahnede', []), false);
  });

  it('prevents non-Founder actors from assigning the venture "founder" role', () => {
    const founder = makeActor({ id: 1, globalRole: 'general_artistic_director' });
    const sg = makeActor({ id: 2, globalRole: 'secretary_general' });
    const ventureLead = makeActor({ id: 35, globalRole: 'member' });
    const leadMemberships: EntityMembershipLite[] = [
      { entitySlug: 'sanatsahnede', roleKey: 'lead', status: 'active' },
    ];

    assert.equal(canAssignVentureRole(founder, 'founder', 'sanatsahnede', []).allowed, true);
    assert.equal(canAssignVentureRole(sg, 'founder', 'sanatsahnede', leadMemberships).allowed, false);
    assert.equal(canAssignVentureRole(ventureLead, 'founder', 'sanatsahnede', leadMemberships).allowed, false);
    assert.equal(canAssignVentureRole(ventureLead, 'operations', 'sanatsahnede', leadMemberships).allowed, true);
    assert.equal(canAssignVentureRole(ventureLead, 'project', 'sanatsahnede', leadMemberships).allowed, true);
    assert.equal(canAssignVentureRole(ventureLead, 'operations', 'oyunekipman', leadMemberships).allowed, false);
  });
});
