import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const logoData = `data:image/jpeg;base64,${readFileSync(
  join(process.cwd(), 'public', 'logo.jpeg')
).toString('base64')}`;

export function addPdfBranding(pdf, documentLabel) {
  const pageCount = pdf.internal.getNumberOfPages();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = pageWidth < 700 ? 36 : 42;

  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.addImage(logoData, 'JPEG', margin, 13, 30, 30);
    pdf.setTextColor(14, 23, 55);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text('NimblyPolls', margin + 38, 24);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text(documentLabel, margin + 38, 37);
    pdf.text(
      'Info@nimblypolls.com | +254 759 673 053 | nimblypolls.com',
      margin,
      54
    );
    pdf.setFontSize(7);
    pdf.text(
      'Nairobi: West End Towers, Waiyaki Way | Kisumu: Mega Plaza, Oginga Odinga Street',
      margin,
      64,
      { maxWidth: pageWidth - margin * 2 }
    );
    pdf.setDrawColor(44, 229, 216);
    pdf.line(margin, 71, pageWidth - margin, 71);
    pdf.setDrawColor(190, 198, 210);
    pdf.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    pdf.setFontSize(7);
    pdf.text(
      'West End Towers, Waiyaki Way, Nairobi | Mega Plaza, Oginga Odinga Street, Kisumu',
      margin,
      pageHeight - 22,
      { maxWidth: pageWidth - margin * 2 - 90 }
    );
    pdf.text(
      `Page ${page} of ${pageCount}`,
      pageWidth - margin,
      pageHeight - 22,
      { align: 'right' }
    );
  }
}
