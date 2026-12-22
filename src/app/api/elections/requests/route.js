import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionDispute from '@/app/models/ElectionDispute';
import ElectionPayment from '@/app/models/ElectionPayment';
import { isPlatformOwner } from '@/lib/elections';
import { syncElectionSchedule } from '@/lib/electionSchedule';

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }
    if (!isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'System Owner access is required.' },
        { status: 403 }
      );
    }

    await connect();
    const [electionRecords, payments, disputes] = await Promise.all([
      Election.find({})
        .select(
          'electionName cooperativeName electionDate electionStartAt electionEndAt electionCategory organizerName organizerPhone organizerOrganization electionSuperAdminEmail status lifecycleStatus openedAt closedAt paymentStatus packageSnapshot expectedCandidateCount expectedVoterCount voters posts branches createdAt approvedAt activatedAt votingStatus endTimeAdjustmentRequests'
        )
        .sort({ createdAt: -1 }),
      ElectionPayment.find({})
        .select(
          'electionId method status amount currency reference checkoutRequestId payerEmail payerPhone providerReceipt resultDesc paidAt confirmedAt confirmedBy createdAt'
        )
        .sort({ createdAt: -1 })
        .lean(),
      ElectionDispute.find({ workflowStage: { $in: [null, 'superadmin'] } })
        .sort({ createdAt: -1 })
        .lean(),
    ]);
    for (const election of electionRecords) {
      await syncElectionSchedule(election);
    }
    const elections = electionRecords.map((election) => election.toObject());

    return NextResponse.json({
      success: true,
      elections: elections.map((election) => ({
        ...election,
        voterCount: election.voters?.length || 0,
        candidateCount: (election.posts || []).reduce(
          (count, post) => count + (post.candidates?.length || 0),
          0
        ),
        branches: election.branches || [],
        postNames: (election.posts || []).map((post) => post.name),
        voters: undefined,
        posts: undefined,
      })),
      payments,
      disputes: disputes.map((dispute) => ({
        ...dispute,
        evidence: (dispute.evidence || []).map((item) => ({
          ...item,
          evidenceId: String(item.evidenceId),
        })),
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load election requests.' },
      { status: 500 }
    );
  }
}
