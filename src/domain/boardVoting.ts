/**
 * Stage 4B & 4C — Pure Domain Logic for Configurable Executive Board Voting & Execution Tracking.
 *
 * Institutional Governance Rules:
 * 1. Never hardcode unratified quorum, majority, weight, or tie-break rules.
 *    Until authorized officers explicitly configure `voting_policy_json` (`configured: true`),
 *    the board may record proposals & preliminary votes, but CANNOT mark a proposal as a binding adopted decision.
 * 2. Never grant automatic veto authority to the General Artistic Director (or any single officer).
 * 3. Resolution decision history (`status`) and implementation tracking (`executionStatus`) are strictly separated:
 *    completing linked tasks updates execution progress without mutating the historical decision record.
 */

export type BoardVoteChoice = 'approve' | 'reject' | 'abstain';

export type QuorumMode = 'percentage_of_members' | 'minimum_count';
export type MajorityMode = 'simple_of_votes_cast' | 'absolute_of_all_members' | 'qualified_percentage';
export type AbstainPolicy = 'exclude_from_denominator' | 'include_in_denominator';
export type TieBreakerPolicy = 'reject_on_tie' | 'chair_tiebreaker' | 'defer_for_revote';

export interface BoardVotingPolicy {
  configured: boolean;
  quorumMode?: QuorumMode;
  quorumValue?: number; // e.g., 50 (for percentage) or 3 (for count) — ONLY set by authorized config
  majorityMode?: MajorityMode;
  majorityPercent?: number; // e.g., 50.01 or 66.67 when qualified_percentage
  abstainPolicy?: AbstainPolicy;
  allowVoteWeight?: boolean;
  tieBreakerPolicy?: TieBreakerPolicy;
  policyNote?: string;
  configuredBy?: number | null;
  configuredAt?: string | null;
}

export interface BoardBallot {
  voterId: number;
  vote: BoardVoteChoice;
  weight?: number;
}

export interface VotingEvaluationResult {
  policyConfigured: boolean;
  canFinalize: boolean;
  blockReason?: string;
  eligibleMemberCount: number;
  totalVotesCast: number;
  approveCount: number;
  rejectCount: number;
  abstainCount: number;
  approveWeight: number;
  rejectWeight: number;
  abstainWeight: number;
  quorumMet: boolean;
  quorumRequired: number;
  outcome: 'policy_unconfigured' | 'quorum_not_met' | 'adopted' | 'rejected' | 'deferred_tie';
  outcomeLabel: string;
}

export function parseBoardVotingPolicy(raw: unknown): BoardVotingPolicy {
  if (!raw) return { configured: false };
  let parsed: any = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { configured: false };
    }
  }
  if (!parsed || typeof parsed !== 'object') return { configured: false };

  const hasRequiredFields =
    Boolean(parsed.configured) &&
    (parsed.quorumMode === 'percentage_of_members' || parsed.quorumMode === 'minimum_count') &&
    typeof parsed.quorumValue === 'number' &&
    parsed.quorumValue > 0 &&
    (parsed.majorityMode === 'simple_of_votes_cast' ||
      parsed.majorityMode === 'absolute_of_all_members' ||
      parsed.majorityMode === 'qualified_percentage') &&
    (parsed.abstainPolicy === 'exclude_from_denominator' || parsed.abstainPolicy === 'include_in_denominator') &&
    (parsed.tieBreakerPolicy === 'reject_on_tie' ||
      parsed.tieBreakerPolicy === 'chair_tiebreaker' ||
      parsed.tieBreakerPolicy === 'defer_for_revote');

  if (!hasRequiredFields) {
    return {
      configured: false,
      policyNote: typeof parsed.policyNote === 'string' ? parsed.policyNote : '',
    };
  }

  return {
    configured: true,
    quorumMode: parsed.quorumMode,
    quorumValue: Number(parsed.quorumValue),
    majorityMode: parsed.majorityMode,
    majorityPercent: parsed.majorityPercent !== undefined ? Number(parsed.majorityPercent) : undefined,
    abstainPolicy: parsed.abstainPolicy,
    allowVoteWeight: Boolean(parsed.allowVoteWeight),
    tieBreakerPolicy: parsed.tieBreakerPolicy,
    policyNote: typeof parsed.policyNote === 'string' ? parsed.policyNote : '',
    configuredBy: parsed.configuredBy ? Number(parsed.configuredBy) : null,
    configuredAt: typeof parsed.configuredAt === 'string' ? parsed.configuredAt : null,
  };
}

export function validateVotingPolicyInput(input: Partial<BoardVotingPolicy>): { ok: boolean; error?: string; policy?: BoardVotingPolicy } {
  const validQuorumModes: QuorumMode[] = ['percentage_of_members', 'minimum_count'];
  const validMajorityModes: MajorityMode[] = ['simple_of_votes_cast', 'absolute_of_all_members', 'qualified_percentage'];
  const validAbstainPolicies: AbstainPolicy[] = ['exclude_from_denominator', 'include_in_denominator'];
  const validTieBreakers: TieBreakerPolicy[] = ['reject_on_tie', 'chair_tiebreaker', 'defer_for_revote'];

  if (!input.quorumMode || !validQuorumModes.includes(input.quorumMode)) {
    return { ok: false, error: 'Geçerli bir yeter sayı yöntemi seçilmelidir.' };
  }
  const qVal = Number(input.quorumValue);
  if (!Number.isFinite(qVal) || qVal <= 0) {
    return { ok: false, error: 'Yeter sayı değeri sıfırdan büyük olmalıdır.' };
  }
  if (input.quorumMode === 'percentage_of_members' && qVal > 100) {
    return { ok: false, error: 'Yeter sayı yüzdesi 100’ü aşamaz.' };
  }
  if (!input.majorityMode || !validMajorityModes.includes(input.majorityMode)) {
    return { ok: false, error: 'Geçerli bir karar çoğunluğu yöntemi seçilmelidir.' };
  }
  let majorityPercent: number | undefined;
  if (input.majorityMode === 'qualified_percentage') {
    const mp = Number(input.majorityPercent);
    if (!Number.isFinite(mp) || mp <= 0 || mp > 100) {
      return { ok: false, error: 'Nitelikli çoğunluk yüzdesi 1 ile 100 arasında olmalıdır.' };
    }
    majorityPercent = mp;
  }
  if (!input.abstainPolicy || !validAbstainPolicies.includes(input.abstainPolicy)) {
    return { ok: false, error: 'Çekimser oyların hesaplama kuralı belirtilmelidir.' };
  }
  if (!input.tieBreakerPolicy || !validTieBreakers.includes(input.tieBreakerPolicy)) {
    return { ok: false, error: 'Eşitlik durumu kuralı belirtilmelidir.' };
  }

  return {
    ok: true,
    policy: {
      configured: true,
      quorumMode: input.quorumMode,
      quorumValue: qVal,
      majorityMode: input.majorityMode,
      majorityPercent,
      abstainPolicy: input.abstainPolicy,
      allowVoteWeight: Boolean(input.allowVoteWeight),
      tieBreakerPolicy: input.tieBreakerPolicy,
      policyNote: String(input.policyNote || '').trim(),
    },
  };
}

/**
 * Evaluates recorded ballots strictly according to the explicitly configured institutional voting policy.
 * Never invents default quorum/majority rules and never applies automatic veto privileges.
 */
export function evaluateBoardVoting(params: {
  policy: BoardVotingPolicy;
  eligibleMemberCount: number;
  ballots: BoardBallot[];
  chairpersonUserId?: number | null;
}): VotingEvaluationResult {
  const { policy, eligibleMemberCount, ballots, chairpersonUserId = null } = params;

  let approveCount = 0;
  let rejectCount = 0;
  let abstainCount = 0;
  let approveWeight = 0;
  let rejectWeight = 0;
  let abstainWeight = 0;

  for (const b of ballots) {
    const w = policy.allowVoteWeight && b.weight && b.weight > 0 ? Number(b.weight) : 1;
    if (b.vote === 'approve') {
      approveCount++;
      approveWeight += w;
    } else if (b.vote === 'reject') {
      rejectCount++;
      rejectWeight += w;
    } else {
      abstainCount++;
      abstainWeight += w;
    }
  }

  const totalVotesCast = approveCount + rejectCount + abstainCount;

  if (!policy.configured) {
    return {
      policyConfigured: false,
      canFinalize: false,
      blockReason:
        'Kurul yeter sayı ve karar çoğunluğu kuralları henüz yapılandırılmadığı için öneri kesinleşmiş karar olarak onaylanamaz.',
      eligibleMemberCount,
      totalVotesCast,
      approveCount,
      rejectCount,
      abstainCount,
      approveWeight,
      rejectWeight,
      abstainWeight,
      quorumMet: false,
      quorumRequired: 0,
      outcome: 'policy_unconfigured',
      outcomeLabel: 'Oylama Kuralı Tanımlanmadı',
    };
  }

  const quorumRequired =
    policy.quorumMode === 'percentage_of_members'
      ? Math.max(1, Math.ceil((eligibleMemberCount * (policy.quorumValue || 0)) / 100))
      : Math.max(1, Math.ceil(policy.quorumValue || 1));

  const quorumMet = totalVotesCast >= quorumRequired;
  if (!quorumMet) {
    return {
      policyConfigured: true,
      canFinalize: true,
      eligibleMemberCount,
      totalVotesCast,
      approveCount,
      rejectCount,
      abstainCount,
      approveWeight,
      rejectWeight,
      abstainWeight,
      quorumMet: false,
      quorumRequired,
      outcome: 'quorum_not_met',
      outcomeLabel: `Yeter Sayı Sağlanmadı (${totalVotesCast}/${quorumRequired})`,
    };
  }

  const totalWeightCast = approveWeight + rejectWeight + abstainWeight;
  const effectiveDenominator =
    policy.majorityMode === 'absolute_of_all_members'
      ? Math.max(1, eligibleMemberCount)
      : policy.abstainPolicy === 'include_in_denominator'
        ? Math.max(1, totalWeightCast)
        : Math.max(1, approveWeight + rejectWeight);

  let outcome: VotingEvaluationResult['outcome'] = 'rejected';

  if (policy.majorityMode === 'qualified_percentage') {
    const reqPct = policy.majorityPercent || 50;
    const actualPct = (approveWeight / effectiveDenominator) * 100;
    outcome = actualPct >= reqPct ? 'adopted' : 'rejected';
  } else if (policy.majorityMode === 'absolute_of_all_members') {
    outcome = approveWeight > eligibleMemberCount / 2 ? 'adopted' : 'rejected';
  } else {
    // simple_of_votes_cast
    const opposingWeight =
      policy.abstainPolicy === 'include_in_denominator' ? rejectWeight + abstainWeight : rejectWeight;
    if (approveWeight > opposingWeight) {
      outcome = 'adopted';
    } else if (approveWeight < opposingWeight) {
      outcome = 'rejected';
    } else {
      // Exact tie -> follow configured tieBreakerPolicy
      if (policy.tieBreakerPolicy === 'chair_tiebreaker' && chairpersonUserId) {
        const chairBallot = ballots.find((b) => b.voterId === chairpersonUserId);
        if (chairBallot?.vote === 'approve') outcome = 'adopted';
        else if (chairBallot?.vote === 'reject') outcome = 'rejected';
        else outcome = 'deferred_tie';
      } else if (policy.tieBreakerPolicy === 'defer_for_revote') {
        outcome = 'deferred_tie';
      } else {
        outcome = 'rejected';
      }
    }
  }

  const outcomeLabels: Record<VotingEvaluationResult['outcome'], string> = {
    policy_unconfigured: 'Oylama Kuralı Tanımlanmadı',
    quorum_not_met: 'Yeter Sayı Sağlanmadı',
    adopted: 'Kabul Edildi',
    rejected: 'Reddedildi',
    deferred_tie: 'Eşitlik — Yeniden Görüşmeye Ertelendi',
  };

  return {
    policyConfigured: true,
    canFinalize: true,
    eligibleMemberCount,
    totalVotesCast,
    approveCount,
    rejectCount,
    abstainCount,
    approveWeight,
    rejectWeight,
    abstainWeight,
    quorumMet: true,
    quorumRequired,
    outcome,
    outcomeLabel: outcomeLabels[outcome],
  };
}

/**
 * Computes execution progress for a resolution from its linked tasks WITHOUT changing decision status.
 */
export function computeResolutionExecutionSummary(tasks: { status: string }[]): {
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  executionStatus: 'not_started' | 'in_progress' | 'completed';
  progressPct: number;
} {
  const active = tasks.filter((t) => t.status !== 'cancelled');
  const totalTasks = active.length;
  if (totalTasks === 0) {
    return {
      totalTasks: 0,
      completedTasks: 0,
      inProgressTasks: 0,
      executionStatus: 'not_started',
      progressPct: 0,
    };
  }
  const completedTasks = active.filter((t) => t.status === 'completed').length;
  const inProgressTasks = active.filter((t) => ['in_progress', 'in_review'].includes(t.status)).length;
  const progressPct = Math.round((completedTasks / totalTasks) * 100);
  const executionStatus =
    completedTasks === totalTasks
      ? 'completed'
      : completedTasks > 0 || inProgressTasks > 0
        ? 'in_progress'
        : 'not_started';
  return { totalTasks, completedTasks, inProgressTasks, executionStatus, progressPct };
}
