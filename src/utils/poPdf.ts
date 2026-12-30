import { jsPDF } from 'jspdf';
import { getPoLines, type Company, type PurchaseOrder, type Vendor } from '../types/erp';

function formatMoney(value: number, currency = 'USD'): string {
  return `${currency} ${(Number(value) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function generatePurchaseOrderPdf(params: {
  po: PurchaseOrder;
  company: Company | null;
  vendor?: Vendor | null;
  ccEmail?: string;
}): void {
  const { po, company, vendor, ccEmail } = params;
  const currency = po.currency || company?.currency || 'USD';
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 48;
  const rightX = pageWidth - margin;

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 88, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(company?.name || 'ForgeLine Manufacturing', margin, 40);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const compSub = [
    company?.registrationNo ? `Reg No: ${company.registrationNo}` : '',
    [company?.city, company?.country].filter(Boolean).join(', '),
    company?.contactEmail || '',
    company?.contactPhone || '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (compSub) {
    doc.text(compSub, margin, 58);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('PURCHASE ORDER', rightX, 38, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(po.poNumber, rightX, 56, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(`Status: ${po.status.toUpperCase()}`, rightX, 72, { align: 'right' });

  // Vendor & Order Details
  let y = 120;
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('SUPPLIER / VENDOR', margin, y);
  doc.text('ORDER DETAILS', pageWidth / 2 + 12, y);

  y += 16;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(po.vendorName || vendor?.companyName || '-', margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const detailLines = [
    ['Expected Delivery:', po.expectedDate || '-'],
    ['Currency:', currency],
    ['Payment Terms:', vendor?.paymentTerms || 'Net 30'],
    ['Linked PR:', po.linkedPrNumber || '-'],
    ['Linked WO:', po.linkedWoNumber || '-'],
  ];
  let detailY = y;
  for (const [label, val] of detailLines) {
    doc.setTextColor(100, 116, 139);
    doc.text(label, pageWidth / 2 + 12, detailY);
    doc.setTextColor(15, 23, 42);
    doc.text(val, rightX, detailY, { align: 'right' });
    detailY += 15;
  }

  let vendorY = y + 15;
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  if (vendor?.contactPerson) {
    doc.text(`Attn: ${vendor.contactPerson}`, margin, vendorY);
    vendorY += 14;
  }
  const supplierEmail = po.vendorEmail || vendor?.email || '';
  if (supplierEmail) {
    doc.text(`Email: ${supplierEmail}`, margin, vendorY);
    vendorY += 14;
  }
  if (vendor?.phone) {
    doc.text(`Tel: ${vendor.phone}`, margin, vendorY);
    vendorY += 14;
  }
  if (ccEmail || po.ccEmail) {
    doc.text(`Internal CC: ${ccEmail || po.ccEmail}`, margin, vendorY);
    vendorY += 14;
  }

  // Line items table
  y = Math.max(detailY, vendorY) + 28;
  const pageHeight = doc.internal.pageSize.getHeight();
  const drawTableHeader = (topY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, topY, pageWidth - margin * 2, 26, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, topY, rightX, topY);
    doc.line(margin, topY + 26, rightX, topY + 26);

    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('#', margin + 8, topY + 17);
    doc.text('DESCRIPTION', margin + 28, topY + 17);
    doc.text('QTY', rightX - 205, topY + 17, { align: 'right' });
    doc.text('UNIT PRICE', rightX - 105, topY + 17, { align: 'right' });
    doc.text('AMOUNT', rightX - 10, topY + 17, { align: 'right' });
  };

  drawTableHeader(y);
  y += 26;

  const lines = getPoLines(po);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const label =
      line.itemCode && !line.materialDesc.toUpperCase().includes(line.itemCode.toUpperCase())
        ? `${line.itemCode} — ${line.materialDesc}`
        : line.materialDesc || line.itemCode || '-';
    const descLines = doc.splitTextToSize(label, pageWidth - margin * 2 - 280);
    const noteLines = line.notes
      ? doc.splitTextToSize(`Spec: ${line.notes}`, pageWidth - margin * 2 - 280)
      : [];
    const rowHeight = Math.max(30, (descLines.length + noteLines.length) * 13 + 14);

    if (y + rowHeight > pageHeight - 130) {
      doc.addPage();
      y = 48;
      drawTableHeader(y);
      y += 26;
    }

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(9);
    doc.text(String(line.lineNo || i + 1), margin + 8, y + 18);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9.5);
    doc.text(descLines, margin + 28, y + 18);
    if (noteLines.length > 0) {
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8);
      doc.text(noteLines, margin + 28, y + 18 + descLines.length * 13);
    }

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9.5);
    const qtyLabel = line.uom ? `${line.quantity} ${line.uom}` : String(line.quantity);
    doc.text(qtyLabel, rightX - 205, y + 18, { align: 'right' });
    doc.text(formatMoney(line.unitPrice, currency), rightX - 105, y + 18, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    const lineAmount = Number.isFinite(line.lineTotal) ? line.lineTotal : line.quantity * line.unitPrice;
    doc.text(formatMoney(lineAmount, currency), rightX - 10, y + 18, { align: 'right' });

    y += rowHeight;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, rightX, y);
  }

  // Ensure enough room for Total + Approval box
  if (y + 180 > pageHeight - 50) {
    doc.addPage();
    y = 48;
  }

  // Total Box
  y += 22;
  doc.setFillColor(248, 250, 252);
  doc.rect(rightX - 230, y, 230, 38, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.rect(rightX - 230, y, 230, 38, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`TOTAL (${lines.length} line${lines.length === 1 ? '' : 's'})`, rightX - 216, y + 23);
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoney(po.totalAmount, currency), rightX - 12, y + 23, { align: 'right' });

  // Notes
  y += 64;
  if (po.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('NOTES / INSTRUCTIONS', margin, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.setFontSize(9.5);
    const noteLines = doc.splitTextToSize(po.notes, pageWidth - margin * 2);
    doc.text(noteLines, margin, y);
    y += noteLines.length * 14 + 18;
  }

  // Authorization & Approval Stamp
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 74, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(22, 101, 52);
  doc.text('AUTHORIZATION & APPROVAL RECORD', margin + 14, y + 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Approved By: ${po.approvedBy || 'Pending'}`, margin + 14, y + 40);
  doc.text(`Approval Level: ${po.approvedLevel || '-'}`, margin + 14, y + 57);
  doc.text(
    `Approved Date: ${po.approvedAt ? po.approvedAt.slice(0, 10) : '-'}`,
    pageWidth / 2 + 12,
    y + 40,
  );
  doc.text(
    `Submitted By: ${po.submittedBy || '-'}`,
    pageWidth / 2 + 12,
    y + 57,
  );

  // Footer
  const footerY = doc.internal.pageSize.getHeight() - 36;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, footerY - 12, rightX, footerY - 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    'This is an electronically authorized Purchase Order. Please acknowledge receipt and confirm expected delivery date.',
    margin,
    footerY,
  );
  doc.text(`Generated ${new Date().toISOString().slice(0, 10)}`, rightX, footerY, {
    align: 'right',
  });

  const safeFile = po.poNumber.replace(/[^a-zA-Z0-9_-]/g, '_') || 'purchase-order';
  doc.save(`${safeFile}.pdf`);
}

function sanitizeEmailField(raw: string): string {
  return raw.replace(/[\r\n]/g, '').trim();
}

export function buildPoMailtoUrl(params: {
  to: string;
  cc: string;
  subject: string;
  body: string;
}): string {
  const to = sanitizeEmailField(params.to);
  const cc = sanitizeEmailField(params.cc);
  const query: string[] = [];
  if (cc) query.push(`cc=${encodeURIComponent(cc)}`);
  query.push(`subject=${encodeURIComponent(params.subject.replace(/[\r\n]/g, ' ').trim())}`);
  query.push(`body=${encodeURIComponent(params.body)}`);
  return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?${query.join('&')}`;
}
