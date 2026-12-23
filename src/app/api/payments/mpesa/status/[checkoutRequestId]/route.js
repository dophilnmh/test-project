import { after, NextResponse } from 'next/server';
import { getCheckoutStatus } from '@/lib/mpesaStatusStore';
import connect from '@/app/utils/db';
import TicketOrder from '@/app/models/TicketOrder';
import MerchOrder from '@/app/models/MerchOrder';
import VotingTransaction from '@/app/models/VotingTransaction';
import CompetitionVoteTransaction from '@/app/models/CompetitionVoteTransaction';
import ElectionPayment from '@/app/models/ElectionPayment';
import { confirmElectionPayment } from '@/lib/electionPayment';
import { mpesaQueryOutcome, queryMpesaCheckout } from '@/lib/mpesaCheckoutQuery';
import { POST as processMpesaCallback } from '../../callback/route';

const queryTimes = new Map();

function shouldQueryCheckout(checkoutRequestId) {
  const now = Date.now();
  const previousQuery = queryTimes.get(checkoutRequestId) || 0;
  if (now - previousQuery < 15000) return false;
  queryTimes.set(checkoutRequestId, now);
  if (queryTimes.size > 1000) {
    for (const [id, queriedAt] of queryTimes) {
      if (now - queriedAt > 10 * 60 * 1000) queryTimes.delete(id);
    }
  }

  return true;
}

async function resolveStatusFromDb(checkoutRequestId) {
  await connect();

  const [ticketOrder, voteTx, competitionVoteTx, merchOrder, electionPayment] =
    await Promise.all([
      TicketOrder.findOne({ checkoutRequestId }).lean(),
      VotingTransaction.findOne({ checkoutRequestId }).lean(),
      CompetitionVoteTransaction.findOne({ checkoutRequestId }).lean(),
      MerchOrder.findOne({ checkoutRequestId }).lean(),
      ElectionPayment.findOne({ checkoutRequestId }).lean(),
    ]);

  if (electionPayment) {
    return {
      paymentType: 'election_hosting',
      status: String(electionPayment.status || 'pending').toLowerCase(),
      resultDesc: electionPayment.resultDesc || 'Election hosting payment pending',
      mpesaReceiptNumber: electionPayment.providerReceipt || '',
      paidAt: electionPayment.paidAt || null,
      amount: Number(electionPayment.amount || 0),
      customerPhone: electionPayment.payerPhone || '',
      customerEmail: electionPayment.payerEmail || '',
      createdAt: electionPayment.createdAt || null,
    };
  }

  if (ticketOrder) {
    return {
      paymentType: 'ticket',
      status: String(ticketOrder.status || 'pending').toLowerCase(),
      resultCode: ticketOrder.resultCode,
      resultDesc:
        ticketOrder.resultDesc ||
        (ticketOrder.status === 'paid'
          ? 'Ticket payment confirmed'
          : 'Ticket payment pending'),
      mpesaReceiptNumber: ticketOrder.mpesaReceiptNumber || '',
      paidAt: ticketOrder.paidAt || null,
      ticketCode: ticketOrder.ticketCode || '',
      entryCode: ticketOrder.entryCode || '',
      ticketGenerated: Boolean(ticketOrder.ticketCode && ticketOrder.entryCode),
      eventTitle: ticketOrder.eventTitle || '',
      amount: Number(ticketOrder.totalAmount || 0),
      customerPhone: ticketOrder.customerPhone || '',
      customerEmail: ticketOrder.customerEmail || '',
      createdAt: ticketOrder.createdAt || null,
    };
  }

  if (merchOrder) {
    return {
      paymentType: 'merchandise',
      status: String(merchOrder.paymentStatus || 'pending').toLowerCase(),
      resultCode: merchOrder.resultCode,
      resultDesc:
        merchOrder.resultDesc ||
        (merchOrder.paymentStatus === 'paid'
          ? 'Merchandise payment confirmed'
          : 'Merchandise payment pending'),
      mpesaReceiptNumber: merchOrder.mpesaReceiptNumber || '',
      paidAt: merchOrder.paidAt || null,
      productName: merchOrder.productName || '',
      quantity: Number(merchOrder.quantity || 0),
      amount: Number(merchOrder.totalAmount || 0),
      customerPhone: merchOrder.buyerPhone || '',
      customerEmail: merchOrder.buyerEmail || '',
      createdAt: merchOrder.createdAt || null,
    };
  }

  if (voteTx) {
    return {
      paymentType: 'vote',
      status: String(voteTx.status || 'pending').toLowerCase(),
      resultCode: voteTx.resultCode,
      resultDesc: voteTx.resultDesc || 'Vote payment pending',
      mpesaReceiptNumber: voteTx.mpesaReceiptNumber || '',
      paidAt: voteTx.paidAt || null,
      votes: Number(voteTx.votes || 0),
      campaignTitle: voteTx.campaignTitle || '',
      contestantName: voteTx.contestantName || '',
      amount: Number(voteTx.totalAmount || 0),
      createdAt: voteTx.createdAt || null,
    };
  }

  if (competitionVoteTx) {
    return {
      paymentType: 'competition_vote',
      status: String(competitionVoteTx.status || 'pending').toLowerCase(),
      resultCode: competitionVoteTx.resultCode,
      resultDesc: competitionVoteTx.resultDesc || 'Vote payment pending',
      mpesaReceiptNumber: competitionVoteTx.mpesaReceiptNumber || '',
      paidAt: competitionVoteTx.paidAt || null,
      votes: Number(competitionVoteTx.votes || 0),
      eventTitle: competitionVoteTx.eventTitle || '',
      contestantName: competitionVoteTx.contestantName || '',
      amount: Number(competitionVoteTx.totalAmount || 0),
      createdAt: competitionVoteTx.createdAt || null,
    };
  }

  return null;
}

export async function GET(req, context) {
  try {
    const params = await context?.params;
    const checkoutRequestId = params?.checkoutRequestId;

    if (!checkoutRequestId) {
      return NextResponse.json(
        { success: false, message: 'Missing checkout request id' },
        { status: 400 }
      );
    }

    const memoryStatus = getCheckoutStatus(checkoutRequestId);
    let dbStatus = await resolveStatusFromDb(checkoutRequestId);
    let verificationWarning = '';
    let queryConfirmedPaid = false;

    if (dbStatus?.paymentType === 'election_hosting' && dbStatus.status === 'paid') {
      const payment = await ElectionPayment.findOne({ checkoutRequestId, status: 'paid' });
      if (payment) await confirmElectionPayment(payment, { actorRole: 'mpesa', metadata: { provider: 'mpesa', reconciled: true } });
    }

    const checkoutAge = dbStatus?.createdAt
      ? Date.now() - new Date(dbStatus.createdAt).getTime()
      : 0;
    if (dbStatus?.status === 'pending' && checkoutAge >= 20000 && shouldQueryCheckout(checkoutRequestId)) {
      try {
        const queryResult = await queryMpesaCheckout(checkoutRequestId);
        const outcome = mpesaQueryOutcome(queryResult);
        if (outcome === 'paid') {
          if (dbStatus.paymentType === 'election_hosting') {
            const payment = await ElectionPayment.findOne({
              checkoutRequestId,
              status: 'pending',
            });
            if (payment) {
              await confirmElectionPayment(payment, {
                actorRole: 'mpesa',
                metadata: {
                  provider: 'mpesa',
                  checkoutRequestId,
                  confirmedByStatusQuery: true,
                },
              });
              dbStatus = await resolveStatusFromDb(checkoutRequestId);
            }
          }
          if (dbStatus.paymentType !== 'election_hosting') {
            queryConfirmedPaid = true;
            const callbackPayload = {
              Body: {
                stkCallback: {
                  CheckoutRequestID: checkoutRequestId,
                  ResultCode: 0,
                  ResultDesc:
                    queryResult.ResultDesc ||
                    'Payment confirmed by M-Pesa status query.',
                  CallbackMetadata: {
                    Item: [
                      {
                        Name: 'Amount',
                        Value: Number(dbStatus?.amount || 0),
                      },
                    ],
                  },
                },
              },
            };
            after(async () => {
              const callbackRequest = new Request(
                new URL('/api/payments/mpesa/callback', req.url),
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(callbackPayload),
                }
              );
              await processMpesaCallback(callbackRequest);
            });
          }
        } else if (outcome === 'failed' && dbStatus.paymentType === 'election_hosting') {
          await ElectionPayment.updateOne(
            { checkoutRequestId, status: 'pending' },
            { $set: { status: 'failed', resultDesc: queryResult.ResultDesc || 'M-Pesa payment was not completed.' } }
          );
          dbStatus = await resolveStatusFromDb(checkoutRequestId);
        }
      } catch (error) {
        console.error('M-Pesa checkout status query failed:', error);
        verificationWarning = 'Unable to verify with M-Pesa right now. Confirmation will be retried.';
      }
    }

    const merged = {
      ...(memoryStatus || {}),
      ...(dbStatus || {}),
      checkoutRequestId,
    };
    if (queryConfirmedPaid) {
      merged.status = 'paid';
      merged.resultCode = 0;
      merged.resultDesc = 'Payment confirmed by M-Pesa.';
    }

    if (!memoryStatus && !dbStatus) {
      return NextResponse.json(
        {
          success: false,
          found: false,
          message: 'No checkout record found for this request id',
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      found: true,
      data: merged,
      ...(verificationWarning ? { verificationWarning } : {}),
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Unable to load checkout status',
      },
      { status: 500 }
    );
  }
}
