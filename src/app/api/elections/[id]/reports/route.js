import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionReport from '@/app/models/ElectionReport';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  canManageElection,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';
import { calculateElectionResults } from '@/lib/electionResults';
import { safeFileName } from '@/lib/electionWorkbookExports';
import { addPdfBranding } from '@/lib/pdfBranding';
import { reportVotingTimes } from '@/lib/electionReportTimes';

async function loadClosedElection(id) {
  const election = await Election.findById(id)
    .select(
      'electionName cooperativeName electionDate openedAt closedAt status votingStatus paymentStatus packageSnapshot electionSuperAdminId electionSuperAdminEmail branches posts voters.branch voters.votedPosts voters.abstainedPosts voters.ballotOpenedAt'
    )
    .lean();
  if (
    !election ||
    election.status !== 'activated' ||
    election.votingStatus !== 'closed'
  ) {
    return null;
  }
  return election;
}

function makeReportPdf(election, results, version, generatedAt, verificationCode) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 42;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentHashLabel = verificationCode;
  const votingTimes = reportVotingTimes(election);

  pdf.setFontSize(11);
  pdf.text(election.cooperativeName, margin, 120, {
    maxWidth: pageWidth - margin * 2,
  });
  pdf.setFontSize(24);
  pdf.text(election.electionName, margin, 170, {
    maxWidth: pageWidth - margin * 2,
  });
  pdf.setFontSize(16);
  pdf.text('OFFICIAL RESULTS REPORT', margin, 218);
  pdf.setFontSize(11);
  pdf.text(
    `Voting opened: ${votingTimes.opened}`,
    margin,
    260
  );
  pdf.text(`Voting closed: ${votingTimes.closed}`, margin, 282);
  pdf.text(`Generated: ${generatedAt.toISOString()}`, margin, 304);
  pdf.text(`Election ID: ${String(election._id)}`, margin, 326);
  pdf.text(`Report version: ${version}`, margin, 348);
  pdf.text(`Verification code: ${verificationCode}`, margin, 370);

  pdf.addPage();
  pdf.setFontSize(18);
  pdf.text('Election Summary', margin, 92);
  autoTable(pdf, {
    startY: 108,
    head: [['Measure', 'Result']],
    body: [
      ['Total branches', String(results.summary.totalBranches)],
      ['Total eligible voters', String(results.summary.totalEligible)],
      ['Total voted', String(results.summary.totalVoted)],
      ['Total not voted', String(results.summary.totalNotVoted)],
      ['Overall turnout', `${results.summary.turnoutPercentage}%`],
      ['Total posts contested', String(results.summary.totalPosts)],
      ['Total votes cast', String(results.summary.totalVotesCast)],
      ['Total abstained responses', String(results.summary.totalAbstained)],
    ],
    styles: { fontSize: 10, cellPadding: 6 },
    headStyles: { fillColor: [30, 64, 105] },
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    margin: { top: 82, bottom: 48, left: margin, right: margin },
  });

  for (const post of results.posts) {
    pdf.addPage();
    pdf.setFontSize(16);
    pdf.text(post.name, margin, 92);
    const body = [];
    for (const branch of results.branches) {
      const branchPost = branch.posts.find(
        (branchResult) => branchResult.postId === post.postId
      );
      if (!branchPost) continue;
      for (const candidate of branchPost.candidates) {
        body.push([
          candidate.name,
          branch.branch,
          String(candidate.votes),
          `${candidate.percentage}%`,
        ]);
      }
    }
    autoTable(pdf, {
      startY: 108,
      head: [['Candidate Name', 'Branch', 'Votes Received', '% of Votes']],
      body,
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [30, 64, 105] },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      margin: { top: 82, bottom: 48, left: margin, right: margin },
    });
    let endY = pdf.lastAutoTable.finalY + 22;
    if (endY + 80 > pageHeight - 48) {
      pdf.addPage();
      endY = 92;
    }
    pdf.setFontSize(10);
    pdf.text(`Total eligible for post: ${post.totalEligible}`, margin, endY);
    pdf.text(`Total voted for post: ${post.totalVoted}`, margin, endY + 16);
    pdf.text(`Total abstained for post: ${post.totalAbstained}`, margin, endY + 32);
    pdf.text(`Did not vote: ${post.totalDidNotVote}`, margin, endY + 48);
    const winnerText =
      post.winner.status === 'tie'
        ? `TIE - board decision or re-run required (${post.winner.tiedCandidates.join(', ')})`
        : post.winner.status === 'winner'
          ? `WINNER: ${post.winner.name}`
          : 'NO VOTES RECORDED';
    pdf.setFontSize(12);
    pdf.text(winnerText, margin, endY + 72, {
      maxWidth: pageWidth - margin * 2,
    });
  }

  pdf.addPage();
  pdf.setFontSize(16);
  pdf.text('Turnout Per Branch', margin, 92);
  autoTable(pdf, {
    startY: 108,
    head: [['Branch', 'Eligible', 'Voted', 'Not Voted', 'Turnout %']],
    body: results.branches.map((branch) => [
      branch.branch,
      String(branch.totalEligible),
      String(branch.totalVoted),
      String(branch.totalNotVoted),
      `${branch.turnoutPercentage}%`,
    ]),
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [30, 64, 105] },
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    margin: { top: 82, bottom: 48, left: margin, right: margin },
  });

  pdf.addPage();
  pdf.setFontSize(18);
  pdf.text('Official Sign-Off', margin, 92);
  const signatories = [
    'Election Super Admin Name: ______________________________',
    'Signature: ______________________________    Date: ______________',
    '',
    'Observer 1 Name: _________________________________________',
    'Signature: ______________________________    Date: ______________',
    '',
    'Observer 2 Name: _________________________________________',
    'Signature: ______________________________    Date: ______________',
    '',
    'Platform Owner (System Provider): __________________________',
    'Date: ______________',
  ];
  pdf.setFontSize(11);
  signatories.forEach((line, index) => {
    pdf.text(line, margin, 136 + index * 30);
  });
  pdf.setFontSize(9);
  pdf.text(`Verification code: ${contentHashLabel}`, margin, 520);
  pdf.text(`Report version: ${version}`, margin, 536);
  addPdfBranding(pdf, `${election.electionName} - Official Results Report`);
  return Buffer.from(pdf.output('arraybuffer'));
}

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }
    await connect();
    const election = await loadClosedElection(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Public reports unlock after the election closes.' },
        { status: 423 }
      );
    }
    const session = await auth();
    if (
      election.packageSnapshot?.packageId &&
      election.paymentStatus !== 'paid' &&
      !isPlatformOwner(session?.user)
    ) {
      return NextResponse.json(
        {
          success: false,
          locked: true,
          message: 'Official results and reports are locked until hosting payment is confirmed.',
        },
        { status: 423 }
      );
    }

    const url = new URL(req.url);
    if (url.searchParams.get('versions') === '1') {
      const versions = await ElectionReport.find({ electionId: id })
        .select('version generatedAt generatedByEmail verificationCode contentHash fileHash')
        .sort({ version: -1 })
        .lean();
      return NextResponse.json(
        { success: true, versions },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const requestedVersion = Number(url.searchParams.get('version'));
    const query = { electionId: id };
    if (Number.isInteger(requestedVersion) && requestedVersion > 0) {
      query.version = requestedVersion;
    }
    const report = await ElectionReport.findOne(query)
      .select('+pdf')
      .sort({ version: -1 });
    if (!report) {
      return NextResponse.json(
        { success: false, message: 'No official PDF report has been generated yet.' },
        { status: 404 }
      );
    }
    return new NextResponse(report.pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeFileName(election.electionName)}-results-v${report.version}.pdf"`,
        'Cache-Control': 'no-store',
        'X-Report-SHA256': report.fileHash,
        'X-Report-Verification-Code': report.verificationCode,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to retrieve official report.' },
      { status: 500 }
    );
  }
}

export async function POST(_, { params }) {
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
    const election = await loadClosedElection(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Reports can only be generated after close.' },
        { status: 409 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'Only the Platform Owner or Election Super Admin can generate reports.' },
        { status: 403 }
      );
    }

    const groupedVotes = await ElectionVote.aggregate([
      { $match: { electionId: new mongoose.Types.ObjectId(id) } },
      {
        $group: {
          _id: {
            branch: '$branch',
            postId: '$postId',
            candidateId: '$candidateId',
          },
          votes: { $sum: 1 },
        },
      },
    ]);
    const results = calculateElectionResults(election, groupedVotes, null);
    const latest = await ElectionReport.findOne({ electionId: election._id })
      .sort({ version: -1 })
      .select('version')
      .lean();
    const version = (latest?.version || 0) + 1;
    const generatedAt = new Date();
    const reportSnapshot = {
      electionId: String(election._id),
      cooperativeName: election.cooperativeName,
      electionName: election.electionName,
      electionDate: election.electionDate,
      openedAt: election.openedAt || null,
      closedAt: election.closedAt || null,
      generatedAt: generatedAt.toISOString(),
      version,
      summary: results.summary,
      posts: results.posts,
      branches: results.branches,
    };
    const contentHash = createHash('sha256')
      .update(JSON.stringify(reportSnapshot))
      .digest('hex');
    const branchCode =
      election.cooperativeName
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'EMS';
    const verificationCode =
      `VER-${new Date(election.electionDate).getFullYear()}-${branchCode}-${contentHash.slice(0, 8).toUpperCase()}`;
    const pdf = makeReportPdf(
      election,
      results,
      version,
      generatedAt,
      verificationCode
    );
    const fileHash = createHash('sha256').update(pdf).digest('hex');

    const report = await ElectionReport.create({
      electionId: election._id,
      version,
      generatedAt,
      generatedById: String(session.user.id || ''),
      generatedByEmail: normalizeEmail(session.user.email),
      generatedByRole: String(session.user.role || ''),
      verificationCode,
      contentHash,
      fileHash,
      pdf,
    });
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'results_report_generated',
      details: `Generated official results PDF version ${version}.`,
      metadata: {
        version,
        verificationCode,
        contentHash,
        fileHash,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Official results PDF version ${version} generated.`,
      report: {
        id: String(report._id),
        version,
        generatedAt,
        verificationCode,
        contentHash,
        fileHash,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to generate official report.' },
      { status: 500 }
    );
  }
}
