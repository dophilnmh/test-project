import mongoose from 'mongoose';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  isElectionSuperAdmin,
  isPlatformOwner,
} from '@/lib/elections';
import {
  makeWorkbookResponse,
  safeFileName,
} from '@/lib/electionWorkbookExports';

export async function GET(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return Response.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).lean();
    if (!election) {
      return Response.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    const owner = isPlatformOwner(session.user);
    const electionAdmin = isElectionSuperAdmin(session.user, election);
    if (!owner && !electionAdmin) {
      return Response.json(
        { success: false, message: 'You cannot view this audit log.' },
        { status: 403 }
      );
    }
    if (!owner && election.votingStatus !== 'closed') {
      return Response.json(
        { success: false, message: 'The Election Super Admin can access the audit log after close.' },
        { status: 423 }
      );
    }

    const entries = await ElectionAuditLog.find({ electionId: election._id })
      .sort({ createdAt: 1 })
      .lean();
    const url = new URL(req.url);
    const format = url.searchParams.get('format');
    if (format === 'json') {
      return Response.json(
        {
          success: true,
          entries: entries.map((entry) => ({
            _id: String(entry._id),
            createdAt: entry.createdAt,
            actorId: entry.actorId,
            actorEmail: entry.actorEmail,
            actorRole: entry.actorRole,
            action: entry.action,
            details: entry.details,
            metadata: entry.metadata || {},
            ipAddress: entry.ipAddress || '',
          })),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const rows = entries.map((entry) => [
      entry.createdAt.toISOString(),
      entry.actorEmail,
      entry.actorRole,
      entry.action,
      entry.details,
      entry.ipAddress || '',
      JSON.stringify(entry.metadata || {}),
    ]);

    const fileName = `${safeFileName(election.electionName)}-audit-log`;
    if (format === 'pdf') {
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      pdf.setFontSize(15);
      pdf.text(`${election.electionName} - Audit Log`, 32, 32);
      autoTable(pdf, {
        startY: 48,
        head: [['Timestamp (UTC)', 'Actor', 'Role', 'Action', 'Details', 'IP address', 'Metadata']],
        body: rows,
        styles: { fontSize: 7, cellPadding: 4, overflow: 'linebreak' },
        headStyles: { fillColor: [30, 64, 105] },
        columnStyles: {
          0: { cellWidth: 105 },
          1: { cellWidth: 95 },
          2: { cellWidth: 75 },
          3: { cellWidth: 100 },
          4: { cellWidth: 190 },
          5: { cellWidth: 100 },
          6: { cellWidth: 190 },
        },
      });
      return new Response(Buffer.from(pdf.output('arraybuffer')), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${fileName}.pdf"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return makeWorkbookResponse(
      `${fileName}.xlsx`,
      [
        { header: 'Timestamp (UTC)', key: 'timestamp', width: 28 },
        { header: 'Actor', key: 'actor', width: 32 },
        { header: 'Role', key: 'role', width: 22 },
        { header: 'Action', key: 'action', width: 28 },
        { header: 'Details', key: 'details', width: 60 },
        { header: 'IP address', key: 'ipAddress', width: 24 },
        { header: 'Metadata', key: 'metadata', width: 60 },
      ],
      rows
    );
  } catch (error) {
    return Response.json(
      { success: false, message: error.message || 'Unable to export audit log' },
      { status: 500 }
    );
  }
}
