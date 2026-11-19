import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { isPlatformOwner, normalizeEmail } from '@/lib/elections';

async function authorizeAuditEdit(session, electionId, entryId) {
  if (!session?.user) {
    return { error: 'Authentication required', status: 401 };
  }
  if (!isPlatformOwner(session.user)) {
    return { error: 'Only the Platform Owner can edit or delete audit entries.', status: 403 };
  }
  if (
    !mongoose.Types.ObjectId.isValid(electionId) ||
    !mongoose.Types.ObjectId.isValid(entryId)
  ) {
    return { error: 'Invalid election or audit entry id.', status: 400 };
  }
  const election = await Election.findById(electionId).select('_id');
  if (!election) return { error: 'Election not found.', status: 404 };
  const entry = await ElectionAuditLog.findOne({
    _id: entryId,
    electionId: election._id,
  });
  if (!entry) return { error: 'Audit entry not found.', status: 404 };
  return { election, entry };
}

export async function PATCH(req, { params }) {
  try {
    const session = await auth();
    const { id, entryId } = await params;
    await connect();
    const access = await authorizeAuditEdit(session, id, entryId);
    if (access.error) {
      return NextResponse.json(
        { success: false, message: access.error },
        { status: access.status }
      );
    }

    const body = await req.json();
    if (
      typeof body?.details !== 'string' ||
      body.details.length > 2000 ||
      (body.metadata !== undefined &&
        (!body.metadata ||
          typeof body.metadata !== 'object' ||
          Array.isArray(body.metadata)))
    ) {
      return NextResponse.json(
        { success: false, message: 'Enter valid audit details and metadata.' },
        { status: 400 }
      );
    }

    const previousAction = access.entry.action;
    access.entry.details = body.details.trim();
    if (body.metadata !== undefined) access.entry.metadata = body.metadata;
    await access.entry.save();
    await ElectionAuditLog.create({
      electionId: access.election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'audit_entry_updated',
      details: `Platform Owner edited audit entry ${entryId}.`,
      metadata: { entryId, originalAction: previousAction },
    });

    return NextResponse.json({
      success: true,
      message: 'Audit entry updated.',
      entry: access.entry,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to edit audit entry.' },
      { status: 500 }
    );
  }
}

export async function DELETE(_, { params }) {
  try {
    const session = await auth();
    const { id, entryId } = await params;
    await connect();
    const access = await authorizeAuditEdit(session, id, entryId);
    if (access.error) {
      return NextResponse.json(
        { success: false, message: access.error },
        { status: access.status }
      );
    }

    const deletedAction = access.entry.action;
    await access.entry.deleteOne();
    await ElectionAuditLog.create({
      electionId: access.election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'audit_entry_deleted',
      details: `Platform Owner deleted audit entry ${entryId}.`,
      metadata: { entryId, deletedAction },
    });
    return NextResponse.json({
      success: true,
      message: 'Audit entry deleted.',
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to delete audit entry.' },
      { status: 500 }
    );
  }
}
