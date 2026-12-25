import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canViewDispute, nextDisputeStage } from './electionDisputeWorkflow.js';

const election = { _id: 'election-1', electionSuperAdminId: 'organizer-1' };
const observer = { role: 'branch_observer', electionId: 'election-1', branchName: 'North' };
const branch = { role: 'branch_admin', electionId: 'election-1', branchName: 'north' };
const organizer = { role: 'election_superadmin', id: 'organizer-1' };
const owner = { role: 'superadmin' };

describe('dispute escalation permissions', () => {
  it('only exposes each dispute once forwarded and preserves access for earlier participants', () => {
    const dispute = { workflowStage: 'observer', branchName: 'North' };
    assert.equal(canViewDispute(observer, election, dispute), true);
    assert.equal(canViewDispute(branch, election, dispute), false);
    assert.equal(canViewDispute(organizer, election, dispute), false);
    assert.equal(canViewDispute(owner, election, dispute), false);
    assert.equal(nextDisputeStage(observer, election, dispute), 'branch_admin');
    dispute.workflowStage = 'branch_admin';
    assert.equal(canViewDispute(observer, election, dispute), true);
    assert.equal(nextDisputeStage(branch, election, dispute), 'organizer');
    assert.equal(nextDisputeStage(observer, election, dispute), null);
    dispute.workflowStage = 'organizer';
    assert.equal(nextDisputeStage(organizer, election, dispute), 'superadmin');
    dispute.workflowStage = 'superadmin';
    assert.equal(canViewDispute(owner, election, dispute), true);
    assert.equal(nextDisputeStage(owner, election, dispute), null);
  });

  it('rejects other branches and elections and preserves legacy organizer cases', () => {
    const dispute = { workflowStage: 'superadmin', branchName: 'North' };
    assert.equal(canViewDispute({ ...branch, branchName: 'South' }, election, dispute), false);
    assert.equal(canViewDispute({ ...observer, electionId: 'other' }, election, dispute), false);
    assert.equal(canViewDispute({ ...organizer, id: 'other' }, election, dispute), false);
    assert.equal(canViewDispute(branch, election, {}), false);
    assert.equal(canViewDispute(organizer, election, {}), true);
    assert.equal(canViewDispute(owner, election, {}), true);
  });

  it('keeps a branch-created case and its evidence within the escalation workflow', () => {
    const dispute = { workflowStage: 'branch_admin', branchName: 'North' };
    assert.equal(canViewDispute(branch, election, dispute), true);
    assert.equal(canViewDispute(organizer, election, dispute), false);
    assert.equal(canViewDispute({ ...branch, branchName: 'South' }, election, dispute), false);
    assert.equal(nextDisputeStage(branch, election, dispute), 'organizer');
    dispute.workflowStage = 'organizer';
    assert.equal(canViewDispute(organizer, election, dispute), true);
  });
});
