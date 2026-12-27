import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionPayment from '@/app/models/ElectionPayment';
import { isElectionSuperAdmin } from '@/lib/elections';
import { confirmElectionPayment, finalizeElectionPaystackPayment } from '@/lib/electionPayment';

export async function GET(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election ID.' },
        { status: 400 }
      );
    }
    await connect();
    let election = await Election.findById(id)
      .select(
        'electionName cooperativeName electionSuperAdminId electionSuperAdminEmail organizerPhone packageSnapshot paymentStatus status lifecycleStatus'
      )
      .lean();
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (!isElectionSuperAdmin(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot manage this election payment.' },
        { status: 403 }
      );
    }
    if (
      election.packageSnapshot?.packageId &&
      !['approved', 'activated', 'completed'].includes(election.status)
    ) {
      return NextResponse.json(
        { success: false, message: 'Payment details are available after election approval.' },
        { status: 409 }
      );
    }
    if (election.paymentStatus !== 'paid') {
      const confirmed = await ElectionPayment.findOne({ electionId: election._id, status: 'paid' });
      if (confirmed) {
        await confirmElectionPayment(confirmed, {
          actorRole: confirmed.method,
          metadata: { provider: confirmed.method, reconciled: true },
        });
        election = await Election.findById(id)
          .select('electionName cooperativeName electionSuperAdminEmail organizerPhone packageSnapshot paymentStatus status lifecycleStatus')
          .lean();
      }
    }
    if (
      new URL(request.url).searchParams.get('verifyPaystack') === 'true'
    ) {
      const payment = await ElectionPayment.findOne({
        electionId: election._id,
        method: 'paystack',
        status: { $in: ['pending', 'paid'] },
      })
        .sort({ createdAt: -1 })
        .select('reference');
      if (payment) {
        await finalizeElectionPaystackPayment(payment.reference);
        election = await Election.findById(id)
          .select(
            'electionName cooperativeName electionSuperAdminEmail organizerPhone packageSnapshot paymentStatus status lifecycleStatus'
          )
          .lean();
      }
    }
    const payments = await ElectionPayment.find({ electionId: election._id })
      .select('method status amount currency reference checkoutRequestId resultDesc createdAt paidAt')
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json({
      success: true,
      election,
      payments,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load payment details.' },
      { status: 500 }
    );
  }
}
