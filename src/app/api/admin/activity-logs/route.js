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
    const q = String(searchParams.get('q') || '').trim().slice(0, 100);
    const from = normalizeDate(searchParams.get('from'));
    const to = normalizeDate(searchParams.get('to'));
    const dateFilter = {};
    if (from) dateFilter.$gte = from;
    if (to) dateFilter.$lte = to;

    const escapedQuery = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const centralFilter = {};
    if (category !== 'all') centralFilter.category = category;
    if (Object.keys(dateFilter).length) centralFilter.createdAt = dateFilter;
    if (q) {
      centralFilter.$or = [
        { action: { $regex: escapedQuery, $options: 'i' } },
        { actorName: { $regex: escapedQuery, $options: 'i' } },
        { actorEmail: { $regex: escapedQuery, $options: 'i' } },
        { actorRole: { $regex: escapedQuery, $options: 'i' } },
        { targetLabel: { $regex: escapedQuery, $options: 'i' } },
        { details: { $regex: escapedQuery, $options: 'i' } },
        { ipAddress: { $regex: escapedQuery, $options: 'i' } },
      ];
    }

    const searchFields = [
      'action',
      'actorName',
      'actorEmail',
      'actorRole',
      'targetLabel',
      'details',
      'ipAddress',
    ];
    const searchStage = q
      ? [
          {
            $match: {
              $or: searchFields.map((field) => ({
                [field]: { $regex: escapedQuery, $options: 'i' },
              })),
            },
          },
        ]
      : [];
    const skip = (page - 1) * limit;
    const pipeline = [
      { $match: centralFilter },
      {
        $project: {
          _id: 0,
          id: { $toString: '$_id' },
          createdAt: 1,
          category: { $ifNull: ['$category', 'system'] },
          actorName: { $ifNull: ['$actorName', ''] },
          actorEmail: { $ifNull: ['$actorEmail', ''] },
          actorRole: { $ifNull: ['$actorRole', ''] },
          action: 1,
          targetType: { $ifNull: ['$targetType', ''] },
          targetLabel: { $ifNull: ['$targetLabel', ''] },
          details: { $ifNull: ['$details', ''] },
          outcome: { $ifNull: ['$outcome', 'succeeded'] },
          ipAddress: { $ifNull: ['$ipAddress', ''] },
          location: { $ifNull: ['$location', 'Location not known'] },
        },
      },
    ];
    if (category === 'all' || category === 'elections') {
      pipeline.push({
        $unionWith: {
          coll: ElectionAuditLog.collection.name,
          pipeline: [
            ...(Object.keys(dateFilter).length
              ? [{ $match: { createdAt: dateFilter } }]
              : []),
            {
              $lookup: {
                from: Election.collection.name,
                localField: 'electionId',
                foreignField: '_id',
                as: 'election',
              },
            },
            {
              $project: {
                _id: 0,
                id: { $toString: '$_id' },
                createdAt: 1,
                category: { $literal: 'elections' },
                actorName: { $literal: '' },
                actorEmail: { $ifNull: ['$actorEmail', ''] },
                actorRole: { $ifNull: ['$actorRole', ''] },
                action: 1,
                targetType: { $literal: 'Election' },
                targetLabel: {
                  $ifNull: [
                    { $arrayElemAt: ['$election.electionName', 0] },
                    'Election',
                  ],
                },
                details: { $ifNull: ['$details', ''] },
                outcome: { $ifNull: ['$metadata.outcome', 'succeeded'] },
                ipAddress: { $ifNull: ['$ipAddress', ''] },
                location: { $ifNull: ['$location', 'Location not known'] },
              },
            },
            ...searchStage,
          ],
        },
      });
    }
    if (category === 'all' || category === 'tickets') {
      pipeline.push({
        $unionWith: {
          coll: TicketVerificationAudit.collection.name,
          pipeline: [
            ...(Object.keys(dateFilter).length
              ? [{ $match: { checkedAt: dateFilter } }]
              : []),
            {
              $lookup: {
                from: Organizer.collection.name,
                localField: 'organizerId',
                foreignField: '_id',
                as: 'organizer',
              },
            },
            {
              $project: {
                _id: 0,
                id: { $toString: '$_id' },
                createdAt: { $ifNull: ['$checkedAt', '$createdAt'] },
                category: { $literal: 'tickets' },
                actorName: { $literal: '' },
                actorEmail: { $ifNull: ['$verifier', ''] },
                actorRole: { $literal: 'ticket verifier' },
                action: {
                  $concat: ['ticket_', { $ifNull: ['$outcome', 'checked'] }],
                },
                targetType: { $literal: 'Ticket' },
                targetLabel: {
                  $ifNull: [
                    '$eventTitle',
                    {
                      $ifNull: [
                        { $arrayElemAt: ['$organizer.organizationName', 0] },
                        { $ifNull: ['$ticketCode', ''] },
                      ],
                    },
                  ],
                },
                details: { $ifNull: ['$message', ''] },
                outcome: { $ifNull: ['$outcome', 'succeeded'] },
                ipAddress: { $ifNull: ['$ipAddress', ''] },
                location: { $literal: 'Location not known' },
              },
            },
            ...searchStage,
          ],
        },
      });
    }
    pipeline.push(
      { $sort: { createdAt: -1, id: -1 } },
      {
        $facet: {
          logs: [{ $skip: skip }, { $limit: limit }],
          total: [{ $count: 'count' }],
        },
      }
    );

    const [result = { logs: [], total: [] }] = await ActivityLog.aggregate(
      pipeline
    );
    const total = result.total[0]?.count || 0;
    const logs = result.logs || [];
    const calculatedTotalPages = Math.max(1, Math.ceil(total / limit));

    return NextResponse.json({
      success: true,
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: calculatedTotalPages,
        hasNextPage: page < calculatedTotalPages,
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
