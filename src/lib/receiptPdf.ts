import { jsPDF } from 'jspdf';
import { InvoiceStatus, type Invoice, type ThermalPaperWidth } from '../types/restaurant.ts';

/**
 * Formats an amount safely for standard built-in Helvetica/Courier PDF fonts
 * (replaces the ₹ glyph with 'Rs.' so PDF readers never render garbled symbols).
 */
function pdfMoney(amount: number, symbol: string): string {
  const safeSym = symbol === '₹' ? 'Rs.' : symbol;
  const neg = amount < 0 ? '-' : '';
  return `${neg}${safeSym}${Math.abs(Number(amount) || 0).toFixed(2)}`;
}

export function generateThermalReceiptPdf(
  invoice: Invoice,
  paperWidthOverride?: ThermalPaperWidth,
  options: { isReprint?: boolean } = {}
): jsPDF {
  const paperWidth = paperWidthOverride || invoice.snapshot.paperWidth || '80mm';
  const widthMm = paperWidth === '58mm' ? 58 : 80;
  const margin = paperWidth === '58mm' ? 3 : 4;
  const contentW = widthMm - margin * 2;
  const baseFont = paperWidth === '58mm' ? 7 : 8.5;
  const lineH = paperWidth === '58mm' ? 3.2 : 3.8;

  // Estimate height generously first; we re-render cleanly on exact computed height
  const renderPass = (heightMm: number): { doc: jsPDF; finalY: number } => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [widthMm, Math.max(90, heightMm)],
    });

    const snap = invoice.snapshot;
    const sym = snap.currencySymbol || '₹';
    let y = margin + 2;

    const hr = (dashed = true) => {
      doc.setDrawColor(40, 40, 40);
      doc.setLineWidth(0.2);
      if (dashed) doc.setLineDashPattern([0.8, 0.8], 0);
      else doc.setLineDashPattern([], 0);
      doc.line(margin, y, widthMm - margin, y);
      doc.setLineDashPattern([], 0);
      y += lineH * 0.75;
    };

    const row = (left: string, right: string, bold = false, fontSize = baseFont) => {
      doc.setFont('courier', bold ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      doc.text(left, margin, y);
      doc.text(right, widthMm - margin, y, { align: 'right' });
      y += lineH;
    };

    // Optional restaurant logo (PNG/JPEG/WebP safe data URL only)
    if (
      snap.showLogo &&
      snap.logoDataUrl &&
      /^data:image\/(png|jpeg|webp);base64,/.test(snap.logoDataUrl)
    ) {
      try {
        const format = snap.logoDataUrl.includes('image/jpeg')
          ? 'JPEG'
          : snap.logoDataUrl.includes('image/webp')
          ? 'WEBP'
          : 'PNG';
        const logoSize = paperWidth === '58mm' ? 12 : 16;
        doc.addImage(
          snap.logoDataUrl,
          format,
          (widthMm - logoSize) / 2,
          y,
          logoSize,
          logoSize,
          undefined,
          'FAST'
        );
        y += logoSize + 2;
      } catch {
        // Ignore logo decode error without failing PDF export
      }
    }

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(paperWidth === '58mm' ? 10 : 12);
    doc.text(snap.displayName.toUpperCase(), widthMm / 2, y, { align: 'center' });
    y += lineH * 1.15;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(baseFont - 0.5);
    if (snap.legalName && snap.legalName !== snap.displayName) {
      const legalLines = doc.splitTextToSize(snap.legalName, contentW) as string[];
      doc.text(legalLines, widthMm / 2, y, { align: 'center' });
      y += legalLines.length * (lineH - 0.4);
    }
    const addrLines = doc.splitTextToSize(snap.address, contentW) as string[];
    doc.text(addrLines, widthMm / 2, y, { align: 'center' });
    y += addrLines.length * (lineH - 0.4);

    if (snap.phone) {
      doc.text(`Ph: ${snap.phone}`, widthMm / 2, y, { align: 'center' });
      y += lineH - 0.3;
    }
    if (snap.showGstin && snap.gstin) {
      doc.text(`GSTIN: ${snap.gstin}`, widthMm / 2, y, { align: 'center' });
      y += lineH;
    }

    y += 1;
    hr(true);

    const docLabel =
      invoice.status === InvoiceStatus.CREDIT_NOTE
        ? 'CREDIT NOTE'
        : invoice.status === InvoiceStatus.VOIDED
        ? 'VOIDED INVOICE'
        : invoice.isProforma
        ? 'PROFORMA BILL (UNPAID)'
        : 'TAX INVOICE';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(baseFont + 0.5);
    doc.text(docLabel, widthMm / 2, y, { align: 'center' });
    y += lineH;

    if (options.isReprint || invoice.printCount > 0) {
      doc.setFontSize(baseFont - 1);
      doc.text('DUPLICATE COPY', widthMm / 2, y, { align: 'center' });
      y += lineH - 0.3;
    }

    hr(true);

    // Metadata
    row(`Inv: ${invoice.invoiceNumber}`, `Tbl ${invoice.tableNumber}`, true, baseFont - 0.5);
    doc.setFont('courier', 'normal');
    doc.setFontSize(baseFont - 0.6);
    doc.text(`Date: ${new Date(invoice.issuedAt).toLocaleString('en-IN')}`, margin, y);
    y += lineH;
    if (snap.showOrderRefs && invoice.orderNumbers.length) {
      const refLines = doc.splitTextToSize(`Orders: ${invoice.orderNumbers.join(', ')}`, contentW) as string[];
      doc.text(refLines, margin, y);
      y += refLines.length * (lineH - 0.3);
    }
    if (invoice.creditNoteInvoiceNumber && invoice.status === InvoiceStatus.CREDIT_NOTE) {
      doc.text(`Orig Inv: ${invoice.creditNoteInvoiceNumber}`, margin, y);
      y += lineH - 0.2;
    }

    hr(true);

    // Column Header
    row('ITEM (QTY x RATE)', 'AMOUNT', true, baseFont - 0.5);
    hr(true);

    // Line items
    doc.setFont('courier', 'normal');
    doc.setFontSize(baseFont - 0.3);
    for (const item of invoice.items) {
      const nameLines = doc.splitTextToSize(
        paperWidth === '58mm' ? item.name : `${item.name}`,
        paperWidth === '58mm' ? contentW : contentW * 0.62
      ) as string[];
      if (paperWidth === '58mm') {
        doc.text(nameLines, margin, y);
        y += nameLines.length * (lineH - 0.35);
        row(`  ${item.quantity} x ${item.unitPrice.toFixed(2)}`, pdfMoney(item.lineTotal, sym), false, baseFont - 0.5);
      } else {
        const firstY = y;
        doc.text(nameLines, margin, y);
        doc.text(
          `${item.quantity}x${item.unitPrice.toFixed(0)}`,
          widthMm - margin - 20,
          firstY,
          { align: 'right' }
        );
        doc.text(pdfMoney(item.lineTotal, sym), widthMm - margin, firstY, { align: 'right' });
        y += Math.max(lineH, nameLines.length * (lineH - 0.25));
      }
    }

    hr(true);

    // Totals
    row('Subtotal', pdfMoney(invoice.subtotal, sym));
    if (invoice.discountAmount !== 0) {
      row(
        invoice.discountLabel ? `Discount (${invoice.discountLabel})` : 'Discount',
        `-${pdfMoney(Math.abs(invoice.discountAmount), sym)}`
      );
    }
    if (invoice.serviceCharge !== 0) {
      row('Service Charge', pdfMoney(invoice.serviceCharge, sym));
    }
    if (snap.showTaxBreakdown) {
      if (snap.splitGst) {
        const half = (invoice.taxRate / 2).toFixed(1);
        row(`CGST (${half}%)`, pdfMoney(invoice.cgst, sym));
        row(`SGST (${half}%)`, pdfMoney(invoice.sgst, sym));
      } else {
        row(`${snap.taxLabel} (${invoice.taxRate}%)`, pdfMoney(invoice.taxTotal, sym));
      }
    }

    hr(false);
    row('GRAND TOTAL', pdfMoney(invoice.grandTotal, sym), true, baseFont + 1.2);
    hr(false);

    if (snap.showPaymentDetails) {
      row(`Method: ${invoice.paymentMethod || 'Pending'}`, invoice.paymentStatus, true, baseFont - 0.4);
      if (invoice.paymentReference) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(baseFont - 0.8);
        doc.text(`Ref: ${invoice.paymentReference}`, margin, y);
        y += lineH;
      }
    }

    if (invoice.voidReason) {
      y += 1;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(baseFont - 0.7);
      const reasonLines = doc.splitTextToSize(`Reason: ${invoice.voidReason}`, contentW) as string[];
      doc.text(reasonLines, margin, y);
      y += reasonLines.length * (lineH - 0.3);
    }

    y += 1.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(baseFont - 0.5);
    const footerLines = doc.splitTextToSize(snap.footerMessage || 'Thank you for dining with us!', contentW) as string[];
    doc.text(footerLines, widthMm / 2, y, { align: 'center' });
    y += footerLines.length * lineH + margin + 3;

    return { doc, finalY: y };
  };

  // Pass 1 calculates exact content height; Pass 2 renders tightly fitted thermal roll PDF
  const measured = renderPass(Math.max(160, 80 + invoice.items.length * 10));
  const finalDoc = renderPass(measured.finalY);
  return finalDoc.doc;
}

export function downloadThermalReceiptPdf(
  invoice: Invoice,
  paperWidthOverride?: ThermalPaperWidth,
  options: { isReprint?: boolean } = {}
): void {
  const width = paperWidthOverride || invoice.snapshot.paperWidth || '80mm';
  const doc = generateThermalReceiptPdf(invoice, width, options);
  const safeName = invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${safeName}_${width}.pdf`);
}
