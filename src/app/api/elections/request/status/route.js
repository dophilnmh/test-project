import { createHash, timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import { normalizeEmail } from '@/lib/elections';

export async function POST(req) {
  try {
    const body = await req.json();
    const electionId = String(body?.electionId || '');
    const email = normalizeEmail(body?.email);
    const token = String(body?.accessToken || '');
    if (
      !mongoose.Types.ObjectId.isValid(electionId) ||
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      token.length < 32
    ) {
      return NextResponse.json(
        { success: false, message: 'Enter the request reference, organizer email, and private status token.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findOne({
      _id: electionId,
      ...(email ? { createdByEmail: email } : {}),
    })
      .select(
        'electionName electionDate electionStartAt electionEndAt lifecycleStatus status rejectionReason packageSnapshot paymentStatus'
      )
      .lean();
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Request not found. Check your details and try again.' },
        { status: 404 }
      );
    }

    const storedHashDoc = await Election.findById(electionId)
      .select('+requestAccessTokenHash')
      .lean();
    const suppliedHash = createHash('sha256').update(token).digest();
    const storedHash = Buffer.from(storedHashDoc?.requestAccessTokenHash || '', 'hex');
    if (
      storedHash.length !== suppliedHash.length ||
      !timingSafeEqual(storedHash, suppliedHash)
    ) {
      return NextResponse.json(
        { success: false, message: 'Request not found. Check your details and try again.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      request: {
        id: String(election._id),
        electionName: election.electionName,
        electionDate: election.electionDate,
        electionStartAt: election.electionStartAt || election.electionDate,
        electionEndAt: election.electionEndAt,
        status: election.lifecycleStatus || election.status,
        rejectionReason: election.rejectionReason || '',
        package: election.packageSnapshot,
        paymentStatus: election.paymentStatus,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to check request status.' },
      { status: 500 }
    );
  }
}
