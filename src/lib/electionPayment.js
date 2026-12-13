import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionPayment from '@/app/models/ElectionPayment';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { normalizeEmail } from '@/lib/elections';

export async function confirmElectionPayment(
  payment,
  { actorId = '', actorEmail = '', actorRole = 'payment_gateway', metadata = {} } = {}
) {
  await connect();
  const paidAt = new Date();
  const updatedPayment = await ElectionPayment.findOneAndUpdate(
    { _id: payment._id, status: { $ne: 'paid' } },
    {
      $set: {
        status: 'paid',
        paidAt,
        confirmedAt: paidAt,
        confirmedBy: normalizeEmail(actorEmail),
        verificationMetadata: metadata,
        resultDesc: 'Payment verified and confirmed.',
      },
    },
    { new: true }
  );
  const confirmedPayment =
    updatedPayment || (await ElectionPayment.findById(payment._id));
  if (!confirmedPayment || confirmedPayment.status !== 'paid') return null;

  const electionUpdate = await Election.updateOne(
    { _id: confirmedPayment.electionId, paymentStatus: { $ne: 'paid' } },
    { $set: { paymentStatus: 'paid' } }
  );
  if (electionUpdate.modifiedCount) {
    await ElectionAuditLog.create({
      electionId: confirmedPayment.electionId,
      actorId: String(actorId || ''),
      actorEmail: normalizeEmail(actorEmail),
      actorRole,
      action: 'election_payment_confirmed',
      details: 'Election hosting payment was verified and results access unlocked.',
      metadata: {
        paymentId: String(confirmedPayment._id),
        reference: confirmedPayment.reference,
        method: confirmedPayment.method,
        amount: confirmedPayment.amount,
        ...metadata,
      },
    });
    await ElectionAuditLog.create({
      electionId: confirmedPayment.electionId,
      actorId: String(actorId || ''),
      actorEmail: normalizeEmail(actorEmail),
      actorRole,
      action: 'election_results_unlocked',
      details: 'Final election results were unlocked after payment confirmation.',
      metadata: { paymentId: String(confirmedPayment._id) },
    });
  }
  return confirmedPayment;
}

export async function finalizeElectionPaystackPayment(reference) {
  const payment = await ElectionPayment.findOne({
    reference: String(reference || '').trim(),
    method: 'paystack',
  });
  if (!payment) return null;
  if (payment.status === 'paid') {
    return confirmElectionPayment(payment, {
      actorRole: 'paystack',
      metadata: { provider: 'paystack', reconciled: true },
    });
  }

  const secretKey = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!secretKey) {
    throw new Error('Missing required environment variable: PAYSTACK_SECRET_KEY');
  }
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.reference)}`,
    {
      headers: { Authorization: `Bearer ${secretKey}` },
      cache: 'no-store',
    }
  );
  const verification = await response.json();
  const transaction = verification?.data;
  if (!response.ok || !verification?.status || !transaction) {
    throw new Error('Paystack could not verify this election payment.');
  }
  if (transaction.status !== 'success') {
    if (
      payment.status === 'pending' &&
      ['failed', 'abandoned'].includes(transaction.status)
    ) {
      payment.status = 'failed';
      payment.resultDesc =
        transaction.gateway_response || 'Card payment was not completed.';
      await payment.save();
    }
    return payment;
  }

  const expectedAmount = Math.round(Number(payment.amount) * 100);
  if (
    transaction.reference !== payment.reference ||
    String(transaction.currency || '').toUpperCase() !== payment.currency ||
    Number(transaction.amount) !== expectedAmount
  ) {
    throw new Error('Verified Paystack payment details did not match the election charge.');
  }

  return confirmElectionPayment(payment, {
    actorRole: 'paystack',
    metadata: {
      provider: 'paystack',
      transactionId: String(transaction.id || ''),
      channel: String(transaction.channel || ''),
      paidAt: transaction.paid_at || '',
    },
  });
}
