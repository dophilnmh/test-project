import { jsPDF } from 'jspdf';
import { formatKsh } from './currency';
import { addPdfBranding } from './pdfBranding';

export function createFundReceiptPdf(request) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 42;
  const receiptNumber =
    String(request._id || '')
      .slice(-8)
      .toUpperCase() || 'N/A';
  const approvedAt = request.emailApprovalCompletedAt || request.updatedAt;

  doc.setFontSize(18);
  doc.text('Fund Approval Receipt', margin, 100);
  doc.setDrawColor(210, 210, 210);
  doc.line(margin, 112, doc.internal.pageSize.getWidth() - margin, 112);

  doc.setFontSize(11);
  const rows = [
    ['Receipt number', receiptNumber],
    ['Organizer', String(request.organizerName || '-')],
    ['Email', String(request.organizerEmail || '-')],
    ['M-PESA number', String(request.mpesaNumber || '-')],
    ['Account name', String(request.accountName || '-')],
    ['Amount', formatKsh(Number(request.amount || 0))],
    ['Purpose', String(request.requestPurpose || '-')],
    ['Status', 'APPROVED'],
    ['Approved on', approvedAt ? new Date(approvedAt).toLocaleString() : '-'],
  ];

  let y = 146;
  rows.forEach(([label, value]) => {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(value).slice(0, 120), margin + 130, y, {
      maxWidth: doc.internal.pageSize.getWidth() - margin * 2 - 130,
    });
    y += 24;
  });

  doc.setDrawColor(210, 210, 210);
  doc.line(margin, y + 2, doc.internal.pageSize.getWidth() - margin, y + 2);
  doc.setFontSize(9);
  doc.text('This receipt confirms approval for payout processing.', margin, y + 18);
  addPdfBranding(doc, 'Fund Approval Receipt');

  return Buffer.from(doc.output('arraybuffer'));
}
