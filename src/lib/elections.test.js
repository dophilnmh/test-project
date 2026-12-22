import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canReviewCandidateApplication,
  candidateApplicationsForBranch,
  getNextUnansweredPostIndex,
  normalizeElectionPayload,
} from './elections.js';
import {
  electionRegistrationClosedMessage,
  getElectionVotingWindow,
  isCandidateRegistrationClosed,
  syncElectionSchedule,
  votingUnavailableMessage,
  votingWindowFilter,
} from './electionSchedule.js';

describe('getNextUnansweredPostIndex', () => {
  const posts = [
    { _id: 'chair' },
    { _id: 'secretary' },
    { _id: 'treasurer' },
    { _id: 'organizer' },
  ];

  it('uses the configured post order and resumes at the first unanswered post', () => {
    assert.equal(
      getNextUnansweredPostIndex(
        posts,
        ['chair', 'secretary'],
        []
      ),
      2
    );
  });

  describe('election schedule', () => {
    it('uses the election date when a start time is not configured', () => {
      const window = getElectionVotingWindow({
        electionDate: '2027-01-10T09:00:00.000Z',
      });

      assert.equal(window.startAt.toISOString(), '2027-01-10T09:00:00.000Z');
      assert.equal(window.endAt, null);
    });

    it('closes candidate registration at the scheduled start time', () => {
      const election = {
        electionStartAt: '2027-01-10T09:00:00.000Z',
        votingStatus: 'closed',
      };

      assert.equal(
        isCandidateRegistrationClosed(
          election,
          new Date('2027-01-10T09:00:00.000Z')
        ),
        true
      );
      assert.equal(
        isCandidateRegistrationClosed(
          election,
          new Date('2027-01-10T08:59:59.999Z')
        ),
        false
      );
    });

    it('keeps registration closed after a manually started or ended election', () => {
      assert.equal(isCandidateRegistrationClosed({ openedAt: new Date() }), true);
      assert.equal(isCandidateRegistrationClosed({ lifecycleStatus: 'completed' }), true);
      assert.equal(isCandidateRegistrationClosed({ votingStatus: 'open' }), true);
    });

    it('distinguishes an ended election from one that has not opened', () => {
      const now = new Date('2027-01-10T10:00:00Z');
      assert.equal(votingUnavailableMessage({ lifecycleStatus: 'completed' }, now), 'Election ended');
      assert.equal(votingUnavailableMessage({ electionEndAt: now }, now), 'Election ended');
      assert.equal(votingUnavailableMessage({ closedAt: now }, now), 'Election ended');
      assert.equal(votingUnavailableMessage({ votingStatus: 'closed' }, now), 'This election is not open for voting.');
    });

    it('reports the correct registration state before, during and after voting', () => {
      const election = {
        electionStartAt: '2027-01-10T09:00:00Z',
        electionEndAt: '2027-01-10T10:00:00Z',
      };
      assert.equal(isCandidateRegistrationClosed(election, new Date('2027-01-10T08:59:59Z')), false);
      assert.equal(electionRegistrationClosedMessage(election, new Date('2027-01-10T09:30:00Z')), 'Election ongoing, Cant register');
      assert.equal(electionRegistrationClosedMessage(election, new Date('2027-01-10T10:00:00Z')), 'Election ended, cannot register.');
      assert.equal(electionRegistrationClosedMessage({ ...election, closedAt: '2027-01-10T09:30:00Z' }, new Date('2027-01-10T09:30:00Z')), 'Election ended, cannot register.');
    });

    it('guards vote writes with the configured start and end times', () => {
      const filter = votingWindowFilter();

      assert.equal(filter.$expr.$and.length, 2);
      assert.deepEqual(filter.$expr.$and[0].$lte, [
        { $ifNull: ['$electionStartAt', '$electionDate'] },
        '$$NOW',
      ]);
      assert.deepEqual(filter.$expr.$and[1].$or[1].$gt, [
        '$electionEndAt',
        '$$NOW',
      ]);
    });

    it('opens voting at its scheduled start and closes it at the scheduled end', async () => {
      let saves = 0;
      const election = {
        status: 'activated',
        votingStatus: 'closed',
        lifecycleStatus: 'approved',
        electionStartAt: new Date('2027-01-10T09:00:00.000Z'),
        electionEndAt: new Date('2027-01-10T17:00:00.000Z'),
        save: async () => {
          saves += 1;
        },
      };

      await syncElectionSchedule(election, new Date('2027-01-10T09:00:00.000Z'));
      assert.equal(election.votingStatus, 'open');
      assert.equal(election.lifecycleStatus, 'active');
      assert.equal(election.openedAt.toISOString(), '2027-01-10T09:00:00.000Z');

      await syncElectionSchedule(election, new Date('2027-01-10T17:00:00.000Z'));
      assert.equal(election.votingStatus, 'closed');
      assert.equal(election.lifecycleStatus, 'completed');
      assert.equal(election.closedAt.toISOString(), '2027-01-10T17:00:00.000Z');
      assert.equal(saves, 2);
    });

    it('does not reopen an election that was manually completed', async () => {
      const election = {
        status: 'activated',
        votingStatus: 'closed',
        lifecycleStatus: 'completed',
        electionStartAt: new Date('2027-01-10T09:00:00.000Z'),
        save: async () => {
          throw new Error('A completed election should not be saved.');
        },
      };

      await syncElectionSchedule(election, new Date('2027-01-10T10:00:00.000Z'));
      assert.equal(election.votingStatus, 'closed');
    });
  });

  describe('branch candidate application permissions', () => {
    const election = { _id: 'election-1', electionSuperAdminId: 'organizer-1' };
    const application = { _id: 'application-1', branch: 'North' };

    it('lets a Branch Admin review only applications in their assigned branch', () => {
      const branchAdmin = {
        role: 'branch_admin',
        electionId: 'election-1',
        branchName: ' north ',
      };

      assert.equal(
        canReviewCandidateApplication(branchAdmin, election, application),
        true
      );
      assert.equal(
        canReviewCandidateApplication(branchAdmin, election, {
          ...application,
          branch: 'South',
        }),
        false
      );
      assert.equal(
        canReviewCandidateApplication(
          { ...branchAdmin, electionId: 'another-election' },
          election,
          application
        ),
        false
      );
    });

    it('keeps observers read-only and filters candidate summaries to their branch', () => {
      const observer = {
        role: 'branch_observer',
        electionId: 'election-1',
        branchName: 'North',
      };
      const applications = [
        application,
        { _id: 'application-2', branch: 'South' },
      ];

      assert.equal(
        canReviewCandidateApplication(observer, election, application),
        false
      );
      assert.deepEqual(
        candidateApplicationsForBranch(applications, 'north').map(
          (item) => item._id
        ),
        ['application-1']
      );
    });
  });

  describe('normalizeElectionPayload schedule', () => {
    const payload = {
      electionName: 'Annual Election',
      cooperativeName: 'Example Cooperative',
      electionDate: '2027-01-10T09:00:00.000Z',
      electionStartAt: '2027-01-10T09:00:00.000Z',
      electionEndAt: '2027-01-10T17:00:00.000Z',
      electionSuperAdminEmail: 'organizer@example.com',
    };

    it('accepts a schedule with an end later than its start', () => {
      const result = normalizeElectionPayload(payload);

      assert.equal(result.error, undefined);
      assert.equal(result.data.electionStartAt.toISOString(), payload.electionStartAt);
      assert.equal(result.data.electionEndAt.toISOString(), payload.electionEndAt);
    });

    it('interprets local election schedule inputs as East Africa Time', async () => {
      const result = normalizeElectionPayload({
        ...payload,
        electionDate: '2027-01-10',
        electionStartAt: '2027-01-10T09:00',
        electionEndAt: '2027-01-10T17:00',
      });
      assert.equal(result.data.electionDate.toISOString(), '2027-01-09T21:00:00.000Z');
      assert.equal(result.data.electionStartAt.toISOString(), '2027-01-10T06:00:00.000Z');
      assert.equal(result.data.electionEndAt.toISOString(), '2027-01-10T14:00:00.000Z');

      const election = {
        ...result.data,
        status: 'activated',
        votingStatus: 'closed',
        lifecycleStatus: 'approved',
        save: async () => {},
      };
      await syncElectionSchedule(election, new Date('2027-01-10T05:59:59Z'));
      assert.equal(election.votingStatus, 'closed');
      await syncElectionSchedule(election, new Date('2027-01-10T06:00:00Z'));
      assert.equal(election.votingStatus, 'open');
      await syncElectionSchedule(election, new Date('2027-01-10T14:00:00Z'));
      assert.equal(election.votingStatus, 'closed');
    });

    it('rejects a schedule whose end is not after its start', () => {
      const result = normalizeElectionPayload({
        ...payload,
        electionEndAt: payload.electionStartAt,
      });

      assert.equal(
        result.error,
        'Election end date/time must be after its start date/time.'
      );
    });

    it('rejects a schedule missing either endpoint', () => {
      const result = normalizeElectionPayload({
        ...payload,
        electionEndAt: '',
      });

      assert.equal(result.error, 'Enter both the election start and end date/time.');
    });
  });

  it('treats abstained posts as completed for sequential progress', () => {
    assert.equal(
      getNextUnansweredPostIndex(posts, ['chair'], ['secretary', 'treasurer']),
      3
    );
  });

  it('returns -1 once all posts are voted or abstained', () => {
    assert.equal(
      getNextUnansweredPostIndex(
        posts,
        ['chair', 'treasurer'],
        ['secretary', 'organizer']
      ),
      -1
    );
  });

  it('moves past skipped posts but returns to them when other posts are addressed', () => {
    assert.equal(getNextUnansweredPostIndex(posts, [], [], ['chair']), 1);
    assert.equal(
      getNextUnansweredPostIndex(posts, ['secretary', 'treasurer'], ['organizer'], ['chair']),
      0
    );
    assert.equal(
      getNextUnansweredPostIndex(posts, ['chair', 'secretary', 'treasurer'], ['organizer'], ['chair']),
      -1
    );
  });
});
