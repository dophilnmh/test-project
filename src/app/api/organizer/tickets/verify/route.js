import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connect from '@/app/utils/db';
import { auth } from '@/app/auth';
import Organizer from '@/app/models/Organizer';
import TicketOrder from '@/app/models/TicketOrder';
import TicketVerificationAudit from '@/app/models/TicketVerificationAudit';
import { getRequestMetadata } from '@/lib/activityLog';

function normalizeText(value) {
  return String(value || '').trim();
}

function createAuditPayload({ outcome, sessionEmail, ticketCode }) {
  return {
    outcome,
    checkedAt: new Date().toISOString(),
    verifier: String(sessionEmail || '').toLowerCase(),
    ticketCode: String(ticketCode || '').toUpperCase(),
  };
}

async function persistAudit({
  organizerId,
  verifier,
  ticketCode,
  outcome,
  checkedAt,
  eventTitle = '',
  tierName = '',
  quantity = 0,
  message = '',
  requestSource = 'unknown',
  req,
  session,
}) {
  if (!organizerId || !ticketCode || !outcome) return;

  const record = {
    organizerId,
    verifier: String(verifier || '').toLowerCase(),
    ticketCode: String(ticketCode || '').toUpperCase(),
    outcome,
    checkedAt: checkedAt ? new Date(checkedAt) : new Date(),
    eventTitle: String(eventTitle || ''),
    tierName: String(tierName || ''),
    quantity: Math.max(0, Number(quantity || 0)),
    message: String(message || ''),
    requestSource: ['manual', 'scan'].includes(requestSource)
      ? requestSource
      : 'unknown',
    ...getRequestMetadata(req),
  };
  if (session) {
    await TicketVerificationAudit.create([record], { session });
  } else {
    await TicketVerificationAudit.create(record);
  }
}

export async function POST(req) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }

    await connect();

    const organizer = await Organizer.findOne({
      email: String(session.user.email).toLowerCase(),
    }).lean();

    if (!organizer) {
      return NextResponse.json(
        { success: false, message: 'Organizer account not found' },
        { status: 404 }
      );
    }

    const body = await req.json();
    const ticketCode = normalizeText(body?.ticketCode).toUpperCase();
    const entryCode = normalizeText(body?.entryCode);
    const requestSource = normalizeText(body?.source).toLowerCase();

    if (!ticketCode || !entryCode) {
      const audit = createAuditPayload({
        outcome: 'missing_fields',
        sessionEmail: session.user.email,
        ticketCode,
      });

      await persistAudit({
        organizerId: organizer._id,
        verifier: audit.verifier,
        ticketCode: audit.ticketCode,
        outcome: audit.outcome,
        checkedAt: audit.checkedAt,
        message: 'Ticket code and entry code are required',
        requestSource,
        req,
      });

      return NextResponse.json(
        {
          success: false,
          errorCode: 'MISSING_FIELDS',
          message: 'Ticket code and entry code are required',
          audit,
        },
        { status: 400 }
      );
    }

    const order = await TicketOrder.findOne({
      organizerId: organizer._id,
      ticketCode,
      entryCode,
      status: 'paid',
    });

    if (!order) {
      const audit = createAuditPayload({
        outcome: 'invalid_ticket',
        sessionEmail: session.user.email,
        ticketCode,
      });

      await persistAudit({
        organizerId: organizer._id,
        verifier: audit.verifier,
        ticketCode: audit.ticketCode,
        outcome: audit.outcome,
        checkedAt: audit.checkedAt,
        message: 'Ticket not found for this organizer or code mismatch',
        requestSource,
        req,
      });

      return NextResponse.json(
        {
          success: false,
          errorCode: 'INVALID_TICKET',
          message: 'Ticket not found for this organizer or code mismatch',
          audit,
        },
        { status: 404 }
      );
    }

    if (order.entryStatus === 'verified') {
      const audit = createAuditPayload({
        outcome: 'already_used',
        sessionEmail: session.user.email,
        ticketCode: order.ticketCode,
      });

      await persistAudit({
        organizerId: organizer._id,
        verifier: audit.verifier,
        ticketCode: audit.ticketCode,
        outcome: audit.outcome,
        checkedAt: audit.checkedAt,
        eventTitle: order.eventTitle,
        tierName: order.tierName,
        quantity: Number(order.quantity || 0),
        message: 'Ticket already verified and used',
        requestSource,
        req,
      });

      return NextResponse.json(
        {
          success: false,
          errorCode: 'ALREADY_USED',
          message: 'Ticket already verified and used',
          audit,
          ticket: {
            ticketCode: order.ticketCode,
            eventTitle: order.eventTitle,
            tierName: order.tierName,
            quantity: Number(order.quantity || 0),
            verifiedAt: order.entryVerifiedAt,
          },
        },
        { status: 409 }
      );
    }

    const audit = createAuditPayload({
      outcome: 'verified',
      sessionEmail: session.user.email,
      ticketCode: order.ticketCode,
    });

    const verifiedAt = new Date(audit.checkedAt);
    const dbSession = await mongoose.startSession();
    let updated = false;
    try {
      await dbSession.withTransaction(async () => {
        updated = false;
        const result = await TicketOrder.updateOne(
          { _id: order._id, entryStatus: { $ne: 'verified' } },
          {
            $set: {
              entryStatus: 'verified',
              entryVerifiedAt: verifiedAt,
              entryVerifiedBy: String(session.user.email || '').toLowerCase(),
            },
          },
          { session: dbSession }
        );
        if (!result.modifiedCount) return;
        updated = true;
        await persistAudit({
          organizerId: organizer._id,
          verifier: audit.verifier,
          ticketCode: audit.ticketCode,
          outcome: audit.outcome,
          checkedAt: audit.checkedAt,
          eventTitle: order.eventTitle,
          tierName: order.tierName,
          quantity: Number(order.quantity || 0),
          message: 'Ticket verified successfully',
          requestSource,
          req,
          session: dbSession,
        });
      });
    } finally {
      await dbSession.endSession();
    }

    if (!updated) {
      await persistAudit({
        organizerId: organizer._id,
        verifier: audit.verifier,
        ticketCode: audit.ticketCode,
        outcome: 'already_used',
        checkedAt: audit.checkedAt,
        eventTitle: order.eventTitle,
        tierName: order.tierName,
        quantity: Number(order.quantity || 0),
        message: 'Ticket was verified by another request.',
        requestSource,
        req,
      });
      return NextResponse.json(
        {
          success: false,
          errorCode: 'ALREADY_USED',
          message: 'Ticket has already been used',
          audit: { ...audit, outcome: 'already_used' },
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Ticket verified successfully',
      audit,
      ticket: {
        ticketCode: order.ticketCode,
        eventTitle: order.eventTitle,
        tierName: order.tierName,
        quantity: Number(order.quantity || 0),
        paidAt: order.paidAt,
        verifiedAt,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Unable to verify ticket',
      },
      { status: 500 }
    );
  }
}
