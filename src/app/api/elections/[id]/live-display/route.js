import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { normalizeEmail } from '@/lib/elections';
import { buildLiveDisplay, liveDisplayScope } from '@/lib/electionLiveDisplay';
import { syncElectionSchedule } from '@/lib/electionSchedule';

const TOKEN_OPTIONS = { issuer: 'nimblypolls', audience: 'election-live-display' };

function secret() {
  if (!process.env.AUTH_SECRET) throw new Error('AUTH_SECRET is required for display links.');
  return process.env.AUTH_SECRET;
}

export async function POST(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) return NextResponse.json({ success: false, message: 'Invalid election ID.' }, { status: 400 });
    await connect();
    const election = await Election.findById(id).select('_id electionSuperAdminId electionSuperAdminEmail packageSnapshot paymentStatus status');
    if (!election) return NextResponse.json({ success: false, message: 'Election not found.' }, { status: 404 });
    const scope = liveDisplayScope(session.user, election);
    if (!scope) return NextResponse.json({ success: false, message: 'You cannot create a display link for this election.' }, { status: 403 });
    if (election.status !== 'activated' || (election.packageSnapshot?.packageId && election.paymentStatus !== 'paid')) {
      return NextResponse.json({ success: false, message: 'The election must be activated and its hosting payment confirmed.' }, { status: 409 });
    }
    const token = jwt.sign({ electionId: id, branch: scope.branch }, secret(), {
      ...TOKEN_OPTIONS,
      algorithm: 'HS256',
      expiresIn: '7d',
    });
    return NextResponse.json({ success: true, token }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message || 'Unable to create the display link.' }, { status: 500 });
  }
}

// The venue is display-only, so it can be set or corrected at any election stage.
export async function PATCH(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) return NextResponse.json({ success: false, message: 'Invalid election ID.' }, { status: 400 });
    const body = await request.json().catch(() => null);
    const venue = typeof body?.venue === 'string' ? body.venue.trim() : null;
    if (venue === null || venue.length > 120) {
      return NextResponse.json({ success: false, message: 'Enter a venue of up to 120 characters.' }, { status: 400 });
    }
    await connect();
    const election = await Election.findById(id).select('_id electionSuperAdminId electionSuperAdminEmail');
    if (!election) return NextResponse.json({ success: false, message: 'Election not found.' }, { status: 404 });
    const scope = liveDisplayScope(session.user, election);
    if (!scope || scope.branch) return NextResponse.json({ success: false, message: 'You cannot change the venue of this election.' }, { status: 403 });
    await Election.updateOne({ _id: election._id }, { $set: { venue } });
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_venue_updated',
      details: venue ? `Election venue set to "${venue}".` : 'Election venue cleared.',
    });
    return NextResponse.json({ success: true, venue });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message || 'Unable to save the venue.' }, { status: 500 });
  }
}

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) return NextResponse.json({ success: false, message: 'Invalid election ID.' }, { status: 400 });
    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
    let claims;
    try {
      claims = jwt.verify(token, secret(), { ...TOKEN_OPTIONS, algorithms: ['HS256'] });
    } catch (error) {
      if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
        return NextResponse.json({ success: false, message: 'Display link is invalid or expired. Request a new link.' }, { status: 401 });
      }
      throw error;
    }
    if (typeof claims !== 'object' || claims.electionId !== id ||
        !(claims.branch === null || (typeof claims.branch === 'string' && claims.branch.trim()))) {
      return NextResponse.json({ success: false, message: 'Invalid display link.' }, { status: 403 });
    }
    await connect();
    const election = await Election.findById(id).select('electionName cooperativeName venue electionDate electionStartAt electionEndAt status lifecycleStatus openedAt closedAt votingStatus paymentStatus packageSnapshot posts voters.branch voters.votedPosts voters.abstainedPosts');
    if (!election) return NextResponse.json({ success: false, message: 'Election not found.' }, { status: 404 });
    if (election.status !== 'activated' || (election.packageSnapshot?.packageId && election.paymentStatus !== 'paid')) {
      return NextResponse.json({ success: false, message: 'This display is not available.' }, { status: 403 });
    }
    await syncElectionSchedule(election);
    const match = { electionId: new mongoose.Types.ObjectId(id) };
    if (claims.branch) match.branch = claims.branch;
    const votes = await ElectionVote.aggregate([
      { $match: match },
      { $group: { _id: { postId: '$postId', candidateId: '$candidateId' }, votes: { $sum: 1 } } },
    ]);
    return NextResponse.json(
      { success: true, display: buildLiveDisplay(election, votes, claims.branch) },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message || 'Unable to load the live display.' }, { status: 500 });
  }
}
