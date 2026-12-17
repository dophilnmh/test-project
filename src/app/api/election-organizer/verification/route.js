import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Organizer from '@/app/models/Organizer';
import User from '@/app/models/User';

export async function GET() {
  try {
    const session = await auth();
    if (
      !session?.user?.id ||
      !['election_superadmin', 'organizer'].includes(session.user.role)
    ) {
      return NextResponse.json(
        { success: false, message: 'Election organiser authentication required.' },
        { status: session?.user ? 403 : 401 }
      );
    }

    await connect();
    const accountModel =
      session.user.role === 'election_superadmin' ? User : Organizer;
    const user = await accountModel
      .findOne({
        _id: session.user.id,
        ...(session.user.role === 'election_superadmin'
          ? { role: 'election_superadmin' }
          : {}),
      })
      .select(
        'electionOrganizerVerificationStatus electionOrganizerVerificationNote electionOrganizerVerifiedAt electionOrganizerVerifiedBy'
      )
      .lean();
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Election organiser account not found.' },
        { status: 404 }
      );
    }

    const response = NextResponse.json({
      success: true,
      verification: {
        status: user.electionOrganizerVerificationStatus || 'pending',
        note: user.electionOrganizerVerificationNote || '',
        reviewedAt: user.electionOrganizerVerifiedAt || null,
        reviewedBy: user.electionOrganizerVerifiedBy || '',
      },
    });
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Unable to load organiser verification status.',
      },
      { status: 500 }
    );
  }
}
