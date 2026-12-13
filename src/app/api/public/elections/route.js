import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import { syncElectionSchedule } from '@/lib/electionSchedule';

export async function GET() {
  try {
    await connect();
    const elections = await Election.find({
      status: 'activated',
    })
      .select(
        'electionName cooperativeName electionDate electionStartAt electionEndAt status votingStatus lifecycleStatus openedAt closedAt'
      )
      .sort({ electionDate: 1 });

    for (const election of elections) {
      await syncElectionSchedule(election);
    }

    return NextResponse.json({
      success: true,
      elections: elections
        .filter((election) => election.votingStatus === 'open')
        .map((election) => ({
          _id: String(election._id),
          electionName: election.electionName,
          cooperativeName: election.cooperativeName,
          electionDate: election.electionDate,
        })),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load public elections.' },
      { status: 500 }
    );
  }
}
