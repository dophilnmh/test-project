import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';

export async function GET() {
  try {
    await connect();
    const elections = await Election.find({
      status: 'activated',
      votingStatus: 'open',
    })
      .select('electionName cooperativeName electionDate')
      .sort({ electionDate: 1 })
      .lean();

    return NextResponse.json({
      success: true,
      elections: elections.map((election) => ({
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
