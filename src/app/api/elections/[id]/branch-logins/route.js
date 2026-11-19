import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import User from '@/app/models/User';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { canManageElection, normalizeEmail } from '@/lib/elections';
import { decryptElectionSecret } from '@/lib/electionSecurity';
import {
  makeWorkbookResponse,
  safeFileName,
} from '@/lib/electionWorkbookExports';

export async function GET(req, { params }) {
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
    const election = await Election.findById(id).lean();
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot download branch credentials.' },
        { status: 403 }
      );
    }

    const accounts = await User.find({
      electionId: election._id,
      role: { $in: ['branch_admin', 'branch_observer'] },
    })
      .select('branchName branchRoleLabel username +encryptedLoginCode')
      .sort({ branchName: 1, branchRoleLabel: 1 })
      .lean();

    const rows = accounts.map((account) => [
      account.branchName,
      account.branchRoleLabel,
      account.username,
      decryptElectionSecret(account.encryptedLoginCode),
    ]);
    const fileName = `${safeFileName(election.electionName)}-branch-logins`;
    const format = new URL(req.url).searchParams.get('format');
    let response;
    if (format === 'pdf') {
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      pdf.setFontSize(16);
      pdf.text(`${election.electionName} - Branch Logins`, 32, 32);
      pdf.setFontSize(9);
      pdf.text('Confidential: distribute login details securely.', 32, 48);
      autoTable(pdf, {
        startY: 60,
        head: [['Branch', 'Role', 'Username', '6-digit login code']],
        body: rows,
        styles: { fontSize: 9, cellPadding: 5 },
        headStyles: { fillColor: [30, 64, 105] },
      });
      response = new NextResponse(Buffer.from(pdf.output('arraybuffer')), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${fileName}.pdf"`,
          'Cache-Control': 'no-store',
        },
      });
    } else {
      response = makeWorkbookResponse(
        `${fileName}.xlsx`,
        [
          { header: 'Branch', key: 'branch', width: 28 },
          { header: 'Role', key: 'role', width: 18 },
          { header: 'Username', key: 'username', width: 30 },
          { header: '6-digit login code', key: 'code', width: 20 },
        ],
        rows
      );
    }

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'branch_credentials_exported',
      details: `Exported credentials for ${accounts.length} branch accounts.`,
      metadata: { accountCount: accounts.length },
    });

    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to export branch logins' },
      { status: 500 }
    );
  }
}
