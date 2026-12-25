import mongoose from 'mongoose';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditChain from '@/app/models/ElectionAuditChain';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import User from '@/app/models/User';
import Organizer from '@/app/models/Organizer';
import { auditActorName } from '@/lib/electionAuditNames';
import { verifyElectionAuditChain } from '@/lib/electionAuditChain';
import { addPdfBranding } from '@/lib/pdfBranding';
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
    const chainHead = await ElectionAuditChain.findById(election._id).lean();
    const integrity = verifyElectionAuditChain(entries, chainHead);
    const accountIds = [...new Set(entries
      .filter((entry) => !entry.metadata?.actorName && mongoose.isValidObjectId(entry.actorId))
      .map((entry) => entry.actorId))];
    const [users, organizers] = accountIds.length ? await Promise.all([
      User.find({ _id: { $in: accountIds } }).select('name firstName lastName username').lean(),
      Organizer.find({ _id: { $in: accountIds } }).select('organizationName contactName').lean(),
    ]) : [[], []];
    const accountNames = new Map([
      ...users.map((user) => [String(user._id), user.name || [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username]),
      ...organizers.map((organizer) => [String(organizer._id), organizer.organizationName || organizer.contactName]),
    ]);
    const voterNames = new Map((election.voters || []).map((voter) => [
      String(voter.membershipId), voter.name,
    ]));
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
            actorName: auditActorName(entry, voterNames, accountNames),
            actorEmail: entry.actorEmail,
            actorRole: entry.actorRole,
            action: entry.action,
            details: entry.details,
            metadata: entry.metadata || {},
            userAgent: entry.userAgent || '',
            ipAddress: entry.ipAddress || 'Not available',
            browserId: entry.browserId || 'Not available',
            sessionIdHash: entry.sessionIdHash || 'Not available',
            location: entry.location || 'Location not known',
            chainSequence: entry.chainSequence || null,
            previousHash: entry.previousHash || '',
            entryHash: entry.entryHash || '',
            chainStatus: entry.chainSequence
              ? integrity.status
              : 'legacy-unverified',
          })),
          integrity,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const rows = entries.map((entry) => [
      entry.createdAt.toISOString(),
      auditActorName(entry, voterNames, accountNames) || 'Not recorded',
      entry.actorEmail,
      entry.actorRole,
      entry.action,
      entry.details,
      entry.ipAddress || 'Not available',
      entry.browserId || 'Not available',
      entry.sessionIdHash || 'Not available',
      entry.location || 'Location not known',
      entry.chainSequence || 'Legacy',
      entry.previousHash || 'Not available',
      entry.entryHash || 'Not available',
      entry.chainSequence ? integrity.status : 'Legacy - not chained',
      entry.userAgent || '',
      JSON.stringify(entry.metadata || {}),
    ]);

    const fileName = `${safeFileName(election.electionName)}-audit-log`;
    if (format === 'pdf') {
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a2' });
      pdf.setFontSize(9);
      pdf.text(
        `${election.electionName} - Audit Log - Chain ${integrity.status}; ${integrity.chainedEntries} chained, ${integrity.legacyEntries} legacy`,
        42,
        88,
        { maxWidth: pdf.internal.pageSize.getWidth() - 84 }
      );
      autoTable(pdf, {
        startY: 100,
        head: [[
          'Timestamp (UTC)',
          'Actor name',
          'Actor account',
          'Role',
          'Action',
          'Details',
          'IP address',
          'Browser ID',
          'Session hash',
          'Location',
          'Sequence',
          'Previous hash',
          'Entry hash',
          'Chain status',
          'User agent',
          'Metadata',
        ]],
        body: rows,
        styles: { fontSize: 6, cellPadding: 3, overflow: 'linebreak' },
        headStyles: { fillColor: [30, 64, 105] },
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        margin: { top: 78, bottom: 48, left: 42, right: 42 },
        columnStyles: {
          0: { cellWidth: 80 },
          1: { cellWidth: 80 },
          2: { cellWidth: 80 },
          3: { cellWidth: 40 },
          4: { cellWidth: 80 },
          5: { cellWidth: 130 },
          6: { cellWidth: 60 },
          7: { cellWidth: 55 },
          8: { cellWidth: 65 },
          9: { cellWidth: 60 },
          10: { cellWidth: 35 },
          11: { cellWidth: 85 },
          12: { cellWidth: 85 },
          13: { cellWidth: 65 },
          14: { cellWidth: 110 },
          15: { cellWidth: 130 },
        },
      });
      pdf.addPage();
      pdf.setFontSize(18);
      pdf.text('Audit Trail Sign-Off', 42, 100);
      pdf.setFontSize(11);
      pdf.text(`Election: ${election.electionName}`, 42, 136);
      pdf.text(`Chain integrity: ${integrity.status}`, 42, 160);
      pdf.text(
        `Chained entries: ${integrity.chainedEntries}; legacy entries not verifiable: ${integrity.legacyEntries}`,
        42,
        184,
        { maxWidth: pdf.internal.pageSize.getWidth() - 84 }
      );
      pdf.text('Prepared by: __________________________________________', 42, 248);
      pdf.text('Signature: __________________________  Date: ___________', 42, 276);
      pdf.text('Reviewed by: __________________________________________', 42, 330);
      pdf.text('Signature: __________________________  Date: ___________', 42, 358);
      addPdfBranding(pdf, `${election.electionName} - Audit Log`);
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
        { header: 'Actor name', key: 'actorName', width: 32 },
        { header: 'Actor account', key: 'actor', width: 32 },
        { header: 'Role', key: 'role', width: 22 },
        { header: 'Action', key: 'action', width: 28 },
        { header: 'Details', key: 'details', width: 60 },
        { header: 'IP address', key: 'ipAddress', width: 24 },
        { header: 'Browser ID', key: 'browserId', width: 38 },
        { header: 'Session hash', key: 'sessionHash', width: 38 },
        { header: 'Location', key: 'location', width: 34 },
        { header: 'Chain sequence', key: 'sequence', width: 16 },
        { header: 'Previous hash', key: 'previousHash', width: 64 },
        { header: 'Entry hash', key: 'entryHash', width: 64 },
        { header: 'Chain status', key: 'chainStatus', width: 24 },
        { header: 'User agent', key: 'userAgent', width: 60 },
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
