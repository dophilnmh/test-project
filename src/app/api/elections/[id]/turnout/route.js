import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import {
  canViewElection,
  isPlatformOwner,
  isElectionSuperAdmin,
  hasSubmittedBallot,
} from '@/lib/elections';
import { syncElectionSchedule } from '@/lib/electionSchedule';

export async function GET(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id)
      .select(
        'electionName electionDate electionStartAt electionEndAt status lifecycleStatus openedAt closedAt votingStatus electionSuperAdminId electionSuperAdminEmail voters.name voters.membershipId voters.branch voters.votedPosts voters.abstainedPosts voters.ballotOpenedAt'
      );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (!canViewElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot access this election.' },
        { status: 403 }
      );
    }
    await syncElectionSchedule(election);

    const branchObserver = session.user.role === 'branch_observer';
    const branchAdmin = session.user.role === 'branch_admin';
    const branchScoped = branchAdmin || branchObserver;
    const branchName = String(session.user.branchName || '').trim();
    const allVoters = election.voters;
    const scopedVoters =
      branchScoped
        ? allVoters.filter(
            (voter) => voter.branch === branchName
          )
        : allVoters;
    const summarize = (voters) => {
      const voted = voters.filter(hasSubmittedBallot).length;
      return {
        totalVoters: voters.length,
        voted,
        notVoted: voters.length - voted,
        percentage: voters.length
          ? Number(((voted / voters.length) * 100).toFixed(2))
          : 0,
      };
    };

    const branchMap = new Map();
    const branchNames = branchScoped
      ? branchName
        ? [branchName]
        : []
      : Array.isArray(election.branches)
        ? election.branches
        : [];
    for (const branch of branchNames) {
      branchMap.set(branch, { branch, total: 0, voted: 0 });
    }
    const branchVoters = branchScoped ? scopedVoters : allVoters;
    for (const voter of branchVoters) {
      const branch = voter.branch || 'Unassigned';
      const record = branchMap.get(branch) || { branch, total: 0, voted: 0 };
      record.total += 1;
      if (hasSubmittedBallot(voter)) record.voted += 1;
      branchMap.set(branch, record);
    }

    const response = {
      electionName: election.electionName,
      votingStatus: election.votingStatus,
      ...summarize(scopedVoters),
      branches: [...branchMap.values()].map((branch) => ({
        ...branch,
        notVoted: branch.total - branch.voted,
        percentage: branch.total
          ? Number(((branch.voted / branch.total) * 100).toFixed(2))
          : 0,
      })),
    };

    if (
      isPlatformOwner(session.user) ||
      isElectionSuperAdmin(session.user, election)
    ) {
      response.roster = scopedVoters.map((voter) => ({
        name: voter.name,
        membershipId: voter.membershipId,
        branch: voter.branch,
        hasVoted: hasSubmittedBallot(voter),
        votedPostCount: (voter.votedPosts || []).length,
      }));
    }

    return NextResponse.json({ success: true, turnout: response });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load turnout' },
      { status: 500 }
    );
  }
}
