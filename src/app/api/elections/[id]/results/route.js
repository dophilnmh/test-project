import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import { canViewElection, isPlatformOwner } from '@/lib/elections';
import { calculateElectionResults } from '@/lib/electionResults';

export async function GET(_, { params }) {
  try {
    const session = await auth();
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
        'electionName cooperativeName electionDate status votingStatus paymentStatus packageSnapshot electionSuperAdminId electionSuperAdminEmail branches posts voters.branch voters.votedPosts voters.abstainedPosts voters.ballotOpenedAt'
      )
      .lean();
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (session?.user && !canViewElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot view this election.' },
        { status: 403 }
      );
    }
    const branchObserver = session?.user?.role === 'branch_observer';
    if (
      election.status !== 'activated' ||
      (election.votingStatus !== 'closed' && !branchObserver)
    ) {
      return NextResponse.json(
        { success: false, message: 'Results unlock after the election closes.' },
        { status: 423 }
      );
    }
    if (
      election.packageSnapshot?.packageId &&
      election.paymentStatus !== 'paid' &&
      !isPlatformOwner(session?.user)
    ) {
      return NextResponse.json(
        {
          success: false,
          locked: true,
          message: 'Results are locked until the election hosting payment is confirmed.',
        },
        { status: 423 }
      );
    }

    const groupedVotes = await ElectionVote.aggregate([
      { $match: { electionId: new mongoose.Types.ObjectId(id) } },
      {
        $group: {
          _id: {
            branch: '$branch',
            postId: '$postId',
            candidateId: '$candidateId',
          },
          votes: { $sum: 1 },
        },
      },
    ]);
    const branchName = ['branch_admin', 'branch_observer'].includes(
      session?.user?.role
    )
      ? String(session.user.branchName || '').trim()
      : null;
    const results = calculateElectionResults(
      election,
      groupedVotes,
      branchName
    );

    return NextResponse.json({ success: true, ...results });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load results' },
      { status: 500 }
    );
  }
}
