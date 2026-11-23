import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import ActivityLog from '@/app/models/ActivityLog';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import Election from '@/app/models/Election';
import TicketVerificationAudit from '@/app/models/TicketVerificationAudit';
import Organizer from '@/app/models/Organizer';

export const runtime = 'nodejs';

function normalizePage(value) {
  const parsed = Number.parseInt(String(value || '1'), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function normalizeLimit(value) {
  const parsed = Number.parseInt(String(value || '50'), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 50;
  return Math.min(parsed, 100);
}

function normalizeDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function GET(req) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!['admin', 'superadmin'].includes(session.user.role)) {
      return NextResponse.json(
        { success: false, message: 'Admin access required' },
        { status: 403 }
      );
    }

    await connect();

    const { searchParams } = new URL(req.url);
    const page = normalizePage(searchParams.get('page'));
    const limit = normalizeLimit(searchParams.get('limit'));
    const category = String(searchParams.get('category') || 'all').trim();
    const q = String(searchParams.get('q') || '').trim();
    const from = normalizeDate(searchParams.get('from'));
    const to = normalizeDate(searchParams.get('to'));
    const dateFilter = {};
    if (from) dateFilter.$gte = from;
    if (to) dateFilter.$lte = to;

    const centralFilter = {};
    if (category !== 'all') centralFilter.category = category;
    if (Object.keys(dateFilter).length) centralFilter.createdAt = dateFilter;
    if (q) {
      centralFilter.$or = [
        { action: { $regex: q, $options: 'i' } },
        { actorName: { $regex: q, $options: 'i' } },
        { actorEmail: { $regex: q, $options: 'i' } },
        { targetLabel: { $regex: q, $options: 'i' } },
        { details: { $regex: q, $options: 'i' } },
      ];
    }

    const centralLimit = 500;
    const [central, electionEntries, ticketEntries] = await Promise.all([
      ActivityLog.find(centralFilter)
        .sort({ createdAt: -1 })
        .limit(centralLimit)
        .lean(),
      category === 'all' || category === 'elections'
        ? ElectionAuditLog.find(
            Object.keys(dateFilter).length ? { createdAt: dateFilter } : {}
          )
            .sort({ createdAt: -1 })
            .limit(500)
            .lean()
        : [],
      category === 'all' || category === 'tickets'
        ? TicketVerificationAudit.find(
            Object.keys(dateFilter).length ? { checkedAt: dateFilter } : {}
          )
            .sort({ checkedAt: -1 })
            .limit(500)
            .lean()
        : [],
    ]);

    const electionIds = [
      ...new Set(electionEntries.map((entry) => String(entry.electionId || ''))),
    ].filter(Boolean);
    const organizerIds = [
      ...new Set(ticketEntries.map((entry) => String(entry.organizerId || ''))),
    ].filter(Boolean);
    const [elections, organizers] = await Promise.all([
      Election.find({ _id: { $in: electionIds } })
        .select('electionName')
        .lean(),
      Organizer.find({ _id: { $in: organizerIds } })
        .select('organizationName')
        .lean(),
    ]);
    const electionNames = new Map(
      elections.map((item) => [String(item._id), item.electionName])
    );
    const organizerNames = new Map(
      organizers.map((item) => [String(item._id), item.organizationName])
    );

    const qLower = q.toLowerCase();
    const rows = [
      ...central.map((entry) => ({
        id: String(entry._id),
        createdAt: entry.createdAt,
        category: entry.category || 'system',
        actorName: entry.actorName || '',
        actorEmail: entry.actorEmail || '',
        actorRole: entry.actorRole || '',
        action: entry.action,
        targetType: entry.targetType || '',
        targetLabel: entry.targetLabel || '',
        details: entry.details || '',
        ipAddress: entry.ipAddress || '',
      })),
      ...electionEntries.map((entry) => {
        const electionName =
          electionNames.get(String(entry.electionId)) || 'Election';
        return {
          id: String(entry._id),
          createdAt: entry.createdAt,
          category: 'elections',
          actorName: '',
          actorEmail: entry.actorEmail || '',
          actorRole: entry.actorRole || '',
          action: entry.action,
          targetType: 'Election',
          targetLabel: electionName,
          details: entry.details || '',
          ipAddress: '',
        };
      }),
      ...ticketEntries.map((entry) => ({
        id: String(entry._id),
        createdAt: entry.checkedAt || entry.createdAt,
        category: 'tickets',
        actorName: '',
        actorEmail: entry.verifier || '',
        actorRole: 'ticket verifier',
        action: `ticket_${entry.outcome || 'checked'}`,
        targetType: 'Ticket',
        targetLabel:
          entry.eventTitle ||
          organizerNames.get(String(entry.organizerId)) ||
          entry.ticketCode ||
          '',
        details: entry.message || '',
        ipAddress: '',
      })),
    ].filter((row) => {
      if (!q) return true;
      return [
        row.action,
        row.actorName,
        row.actorEmail,
        row.actorRole,
        row.targetLabel,
        row.details,
      ].some((value) => String(value || '').toLowerCase().includes(qLower));
    });

    rows.sort(
      (a, b) =>
        new Date(b.createdAt || 0).getTime() -
        new Date(a.createdAt || 0).getTime()
    );

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const skip = (page - 1) * limit;
    const paged = rows.slice(skip, skip + limit);

    return NextResponse.json({
      success: true,
      logs: paged,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load activity logs' },
      { status: 500 }
    );
  }
}
