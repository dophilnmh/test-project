import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import SystemSettings from '@/app/models/SystemSettings';
import { getSMSBalance } from '@/lib/smsBalance';

export async function GET() {
  const session = await auth();
  if (session?.user?.role !== 'superadmin') {
    return NextResponse.json(
      { success: false, message: 'Superadmin access required.' },
      { status: session?.user ? 403 : 401 }
    );
  }

  try {
    await connect();
    const settings = await SystemSettings.findOne({ key: 'global' }).lean();
    const topUp = {
      paybill: settings?.smsTopUpPaybill || '4093753',
      account: settings?.smsTopUpAccount || 'Emmat',
    };

    let balance;
    try {
      balance = await getSMSBalance();
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          message: error.message || 'Unable to retrieve SMS balance.',
          topUp,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      balance,
      checkedAt: new Date().toISOString(),
      topUp,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Unable to retrieve SMS balance.',
      },
      { status: 502 }
    );
  }
}
