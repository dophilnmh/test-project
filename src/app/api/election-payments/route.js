import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionPayment from '@/app/models/ElectionPayment';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { isPlatformOwner, normalizeEmail } from '@/lib/elections';
import { confirmElectionPayment } from '@/lib/electionPayment';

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
    const payments = await ElectionPayment.find({})
      .sort({ createdAt: -1 })
      .lean();
    const electionIds = [...new Set(payments.map((payment) => String(payment.electionId)))];
    const elections = await Election.find({ _id: { $in: electionIds } })
      .select('electionName cooperativeName electionSuperAdminEmail')
      .lean();
    const electionById = new Map(
      elections.map((election) => [String(election._id), election])
    );
    return NextResponse.json({
      success: true,
      payments: payments.map((payment) => ({
        ...payment,
        election: electionById.get(String(payment.electionId)) || null,
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load election payments.' },
      { status: 500 }
    );
  }
}

export async function POST(req) {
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
    const body = await req.json();
    const paymentId = String(body?.paymentId || '');
    const verificationNote = String(body?.verificationNote || '').trim();
    if (!mongoose.Types.ObjectId.isValid(paymentId) || verificationNote.length < 5) {
      return NextResponse.json(
        { success: false, message: 'Select a payment and provide a verification note.' },
        { status: 400 }
      );
    }

    await connect();
    const payment = await ElectionPayment.findById(paymentId);
    if (!payment) {
      return NextResponse.json(
        { success: false, message: 'Payment record not found.' },
        { status: 404 }
      );
    }
    if (payment.status === 'paid') {
      return NextResponse.json(
        { success: false, message: 'This payment is already confirmed.' },
        { status: 409 }
      );
    }
    const election = await Election.findById(payment.electionId);
    if (!election || Number(election.packageSnapshot?.amount) !== Number(payment.amount)) {
      return NextResponse.json(
        { success: false, message: 'Payment amount does not match the election package amount.' },
        { status: 409 }
      );
    }

    const confirmedPayment = await confirmElectionPayment(payment, {
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || 'superadmin'),
      metadata: {
        manual: true,
        verificationNote,
      },
    });
    if (!confirmedPayment) {
      return NextResponse.json(
        { success: false, message: 'Unable to confirm payment.' },
        { status: 409 }
      );
    }
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_payment_manually_verified',
      details: verificationNote,
      metadata: {
        paymentId: String(payment._id),
        reference: payment.reference,
        amount: payment.amount,
      },
    });
    return NextResponse.json({
      success: true,
      message: 'Payment confirmed and results unlocked.',
      payment: confirmedPayment,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to confirm payment.' },
      { status: 500 }
    );
  }
}
