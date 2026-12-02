import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import ElectionPackage from '@/app/models/ElectionPackage';
import { isPlatformOwner } from '@/lib/elections';
import { normalizeElectionPackage } from '@/lib/electionPackages';

function packageAccessError(session) {
  if (!session?.user) return { status: 401, message: 'Authentication required.' };
  if (!isPlatformOwner(session.user)) {
    return { status: 403, message: 'Only the System Owner can manage packages.' };
  }
  return null;
}

export async function GET() {
  try {
    const session = await auth();
    await connect();
    const query = isPlatformOwner(session?.user) ? {} : { isActive: true };
    const packages = await ElectionPackage.find(query)
      .sort({ category: 1, name: 1 })
      .lean();
    return NextResponse.json({ success: true, packages });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load election packages.' },
      { status: 500 }
    );
  }
}

export async function POST(req) {
  try {
    const session = await auth();
    const accessError = packageAccessError(session);
    if (accessError) {
      return NextResponse.json(
        { success: false, message: accessError.message },
        { status: accessError.status }
      );
    }

    const normalized = normalizeElectionPackage(await req.json());
    if (normalized.error) {
      return NextResponse.json(
        { success: false, message: normalized.error },
        { status: 400 }
      );
    }

    await connect();
    const electionPackage = await ElectionPackage.create(normalized.data);
    return NextResponse.json(
      { success: true, package: electionPackage },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to create election package.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req) {
  try {
    const session = await auth();
    const accessError = packageAccessError(session);
    if (accessError) {
      return NextResponse.json(
        { success: false, message: accessError.message },
        { status: accessError.status }
      );
    }

    const body = await req.json();
    const packageId = String(body?.packageId || '');
    if (!mongoose.Types.ObjectId.isValid(packageId)) {
      return NextResponse.json(
        { success: false, message: 'A valid package ID is required.' },
        { status: 400 }
      );
    }
    const normalized = normalizeElectionPackage(body);
    if (normalized.error) {
      return NextResponse.json(
        { success: false, message: normalized.error },
        { status: 400 }
      );
    }

    await connect();
    const electionPackage = await ElectionPackage.findByIdAndUpdate(
      packageId,
      { $set: normalized.data },
      { new: true, runValidators: true }
    );
    if (!electionPackage) {
      return NextResponse.json(
        { success: false, message: 'Election package not found.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, package: electionPackage });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update election package.' },
      { status: 500 }
    );
  }
}
