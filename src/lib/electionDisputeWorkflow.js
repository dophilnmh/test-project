import { isElectionSuperAdmin, isPlatformOwner } from './elections.js';

const STAGES = ['observer', 'branch_admin', 'organizer', 'superadmin'];

export function disputeRole(user, election) {
  if (isPlatformOwner(user)) return 'superadmin';
  if (
    ['election_superadmin', 'organizer'].includes(user?.role) &&
    isElectionSuperAdmin(user, election)
  ) return 'organizer';
  if (
    ['branch_admin', 'branch_observer'].includes(user?.role) &&
    String(user.electionId || '') === String(election?._id || '') &&
    String(user.branchName || '').trim()
  ) return user.role === 'branch_observer' ? 'observer' : 'branch_admin';
  return null;
}

export function canViewDispute(user, election, dispute) {
  const role = disputeRole(user, election);
  if (!role) return false;
  const stage = dispute.workflowStage;
  if (!stage) return role === 'organizer' || role === 'superadmin';
  const stageIndex = STAGES.indexOf(stage);
  const roleIndex = STAGES.indexOf(role);
  if (stageIndex < 0 || roleIndex > stageIndex) return false;
  if (roleIndex <= 1) {
    return String(dispute.branchName || '').trim().toLowerCase() ===
      String(user.branchName || '').trim().toLowerCase();
  }
  return true;
}

export function nextDisputeStage(user, election, dispute) {
  const role = disputeRole(user, election);
  if (!dispute.workflowStage || role !== dispute.workflowStage ||
      !canViewDispute(user, election, dispute)) return null;
  const index = STAGES.indexOf(role);
  return STAGES[index + 1] || null;
}
