import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionDispute from '@/app/models/ElectionDispute';
import { isPlatformOwner } from '@/lib/elections';

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user || !isPlatformOwner(session.user)) {
      return NextResponse.json({ success: false, message: 'Super Admin access required.' }, { status: session?.user ? 403 : 401 });
    }
    await connect();
    const disputes = await ElectionDispute.find({ workflowStage: 'superadmin', forwardedAt: { $ne: null } })
      .select('electionId title forwardedAt')
      .sort({ forwardedAt: -1 })
      .limit(30)
      .lean();
    const elections = await Election.find({ _id: { $in: disputes.map((item) => item.electionId) } })
      .select('electionName').lean();
    const names = new Map(elections.map((election) => [String(election._id), election.electionName]));
    return NextResponse.json({
      success: true,
      notifications: disputes.map((dispute) => ({
        id: dispute._id,
        electionId: dispute.electionId,
        electionName: names.get(String(dispute.electionId)) || 'Election',
        forwardedAt: dispute.forwardedAt,
      })),
    }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message || 'Unable to load dispute notifications.' }, { status: 500 });
  }
}
