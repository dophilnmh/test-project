import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import { canManageElection } from '@/lib/elections';
import { safeFileName } from '@/lib/electionWorkbookExports';

export async function GET(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      'electionName electionSuperAdminId electionSuperAdminEmail'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot download this voter template.' },
        { status: 403 }
      );
    }

    const workbook = new ExcelJS.Workbook();
    const votersSheet = workbook.addWorksheet('Voters');
    votersSheet.columns = [
      { header: 'Name', key: 'name', width: 30 },
      { header: 'Member No', key: 'memberNo', width: 20 },
      { header: 'Branch', key: 'branch', width: 24 },
      { header: 'Email', key: 'email', width: 32 },
      { header: 'Phone', key: 'phone', width: 20 },
    ];
    votersSheet.addRow(['', '', '', '', '']);
    votersSheet.getRow(1).font = { bold: true };
    votersSheet.getRow(2).height = 20;
    votersSheet.views = [{ state: 'frozen', ySplit: 1 }];
    votersSheet.autoFilter = 'A1:E1';
    for (const column of votersSheet.columns) {
      column.numFmt = '@';
    }

    const instructionsSheet = workbook.addWorksheet('Instructions');
    instructionsSheet.addRows([
      ['Voter workbook instructions'],
      ['Enter one voter per row on the Voters sheet, starting at row 2.'],
      ['Keep the column headings exactly as provided.'],
      ['Name, Member No, and Branch are required for every voter.'],
      ['Full names and Member No values must be unique within this workbook.'],
      ['Email addresses and phone numbers must also be unique when supplied.'],
      ['Email and Phone may be required by the election hosting package.'],
      ['When supplied, Email and Phone must use valid formats.'],
      ['Do not add sample voter data; the downloaded Voters sheet is blank.'],
    ]);
    instructionsSheet.getColumn(1).width = 95;
    instructionsSheet.getRow(1).font = { bold: true, size: 14 };

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const fileName = `${safeFileName(election.electionName)}-voter-upload-template.xlsx`;
    return new NextResponse(buffer, {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to create voter template' },
      { status: 500 }
    );
  }
}
