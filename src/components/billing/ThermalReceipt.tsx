import { InvoiceStatus, type Invoice, type ThermalPaperWidth } from '../../types/restaurant.ts';

interface ThermalReceiptProps {
  invoice: Invoice;
  paperWidthOverride?: ThermalPaperWidth;
  isReprint?: boolean;
  forPrint?: boolean;
}

function money(val: number, symbol: string): string {
  const neg = val < 0 ? '-' : '';
  return `${neg}${symbol}${Math.abs(Number(val) || 0).toFixed(2)}`;
}

export function ThermalReceipt({
  invoice,
  paperWidthOverride,
  isReprint = false,
  forPrint = false,
}: ThermalReceiptProps) {
  const snap = invoice.snapshot;
  const width = paperWidthOverride || snap.paperWidth || '80mm';
  const is58 = width === '58mm';
  const sym = snap.currencySymbol || '₹';

  const safeLogo =
    snap.showLogo &&
    snap.logoDataUrl &&
    (/^data:image\/(png|jpeg|webp);base64,/.test(snap.logoDataUrl) ||
      /^https?:\/\//.test(snap.logoDataUrl))
      ? snap.logoDataUrl
      : '';

  const docHeading =
    invoice.status === InvoiceStatus.CREDIT_NOTE
      ? 'CREDIT NOTE'
      : invoice.status === InvoiceStatus.VOIDED
      ? 'VOIDED INVOICE'
      : invoice.isProforma
      ? 'PROFORMA BILL (UNPAID)'
      : 'TAX INVOICE';

  const widthClass = forPrint
    ? is58
      ? 'thermal-receipt-58mm'
      : 'thermal-receipt-80mm'
    : is58
    ? 'thermal-receipt-screen-58mm p-3 shadow-sm border border-zinc-200'
    : 'thermal-receipt-screen-80mm p-4 shadow-sm border border-zinc-200';

  const textSize = is58
    ? snap.compactMode
      ? 'text-[9.5px] leading-[1.3]'
      : 'text-[10px] leading-[1.35]'
    : snap.compactMode
    ? 'text-[10.5px] leading-[1.35]'
    : 'text-[11px] leading-[1.4]';

  return (
    <div
      className={`bg-white text-black font-mono mx-auto select-text break-words ${widthClass} ${textSize}`}
    >
      {/* Header */}
      <div className="thermal-section text-center space-y-0.5 pb-2 border-b border-dashed border-black">
        {safeLogo && (
          <img
            src={safeLogo}
            alt={snap.displayName}
            className={`${is58 ? 'h-10' : 'h-12'} w-auto max-w-[70%] object-contain mx-auto mb-1 grayscale`}
          />
        )}
        <p className={`${is58 ? 'text-[13px]' : 'text-[15px]'} font-bold uppercase tracking-wide`}>
          {snap.displayName}
        </p>
        {snap.legalName && snap.legalName !== snap.displayName && (
          <p className="font-medium">{snap.legalName}</p>
        )}
        <p className="text-[0.92em]">{snap.address}</p>
        {snap.phone && <p className="text-[0.92em]">Ph: {snap.phone}</p>}
        {snap.showGstin && snap.gstin && (
          <p className="font-semibold text-[0.92em]">GSTIN: {snap.gstin}</p>
        )}
      </div>

      {/* Document Title */}
      <div className="thermal-section text-center py-1.5 border-b border-dashed border-black">
        <p className="font-bold tracking-wider">{docHeading}</p>
        {(isReprint || invoice.printCount > 0) && (
          <p className="text-[0.88em] font-semibold">DUPLICATE COPY</p>
        )}
      </div>

      {/* Metadata */}
      <div className="thermal-section py-1.5 border-b border-dashed border-black space-y-0.5">
        <div className="flex justify-between gap-2 font-semibold">
          <span className="truncate">Inv: {invoice.invoiceNumber}</span>
          <span className="shrink-0">Tbl {invoice.tableNumber}</span>
        </div>
        <div className="flex justify-between gap-2 text-[0.92em]">
          <span>{new Date(invoice.issuedAt).toLocaleDateString('en-IN')}</span>
          <span>{new Date(invoice.issuedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        {snap.showOrderRefs && invoice.orderNumbers.length > 0 && (
          <p className="text-[0.9em]">
            Orders: {invoice.orderNumbers.join(', ')}
          </p>
        )}
        {invoice.creditNoteInvoiceNumber && invoice.status === InvoiceStatus.CREDIT_NOTE && (
          <p className="text-[0.9em] font-semibold">
            Ref Invoice: {invoice.creditNoteInvoiceNumber}
          </p>
        )}
        {invoice.creditNoteInvoiceNumber && invoice.status === InvoiceStatus.VOIDED && (
          <p className="text-[0.9em] font-semibold">
            Credit Note: {invoice.creditNoteInvoiceNumber}
          </p>
        )}
      </div>

      {/* Items */}
      <div className="py-1.5 border-b border-dashed border-black">
        {is58 ? (
          <div className="flex justify-between font-bold pb-1 mb-1 border-b border-dotted border-black">
            <span>ITEM</span>
            <span>AMT</span>
          </div>
        ) : (
          <div className="grid grid-cols-12 gap-1 font-bold pb-1 mb-1 border-b border-dotted border-black">
            <span className="col-span-6">ITEM</span>
            <span className="col-span-2 text-center">QTY</span>
            <span className="col-span-2 text-right">RATE</span>
            <span className="col-span-2 text-right">AMT</span>
          </div>
        )}

        <div className="space-y-1">
          {invoice.items.map((line, idx) =>
            is58 ? (
              <div key={idx} className="thermal-line-item">
                <p className="font-medium leading-tight">{line.name}</p>
                <div className="flex justify-between text-[0.92em] tabular-nums">
                  <span>
                    {line.quantity} × {line.unitPrice.toFixed(2)}
                  </span>
                  <span className="font-semibold">{money(line.lineTotal, sym)}</span>
                </div>
              </div>
            ) : (
              <div
                key={idx}
                className="thermal-line-item grid grid-cols-12 gap-1 items-start tabular-nums"
              >
                <span className="col-span-6 leading-tight">{line.name}</span>
                <span className="col-span-2 text-center">{line.quantity}</span>
                <span className="col-span-2 text-right">{line.unitPrice.toFixed(0)}</span>
                <span className="col-span-2 text-right font-medium">
                  {line.lineTotal.toFixed(2)}
                </span>
              </div>
            )
          )}
        </div>
      </div>

      {/* Totals */}
      <div className="thermal-section py-1.5 border-b border-black space-y-0.5 tabular-nums">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{money(invoice.subtotal, sym)}</span>
        </div>
        {invoice.discountAmount !== 0 && (
          <div className="flex justify-between">
            <span>
              Discount{invoice.discountLabel ? ` (${invoice.discountLabel})` : ''}
            </span>
            <span>-{money(Math.abs(invoice.discountAmount), sym)}</span>
          </div>
        )}
        {invoice.serviceCharge !== 0 && (
          <div className="flex justify-between">
            <span>Service Charge</span>
            <span>{money(invoice.serviceCharge, sym)}</span>
          </div>
        )}
        {snap.showTaxBreakdown && (
          <>
            {invoice.discountAmount !== 0 && (
              <div className="flex justify-between text-[0.92em]">
                <span>Taxable Value</span>
                <span>{money(invoice.taxableAmount, sym)}</span>
              </div>
            )}
            {snap.splitGst ? (
              <>
                <div className="flex justify-between text-[0.92em]">
                  <span>CGST ({(invoice.taxRate / 2).toFixed(1)}%)</span>
                  <span>{money(invoice.cgst, sym)}</span>
                </div>
                <div className="flex justify-between text-[0.92em]">
                  <span>SGST ({(invoice.taxRate / 2).toFixed(1)}%)</span>
                  <span>{money(invoice.sgst, sym)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-[0.92em]">
                <span>
                  {snap.taxLabel} ({invoice.taxRate}%{invoice.taxInclusive ? ' incl.' : ''})
                </span>
                <span>{money(invoice.taxTotal, sym)}</span>
              </div>
            )}
          </>
        )}
        <div className="flex justify-between font-bold text-[1.15em] pt-1 mt-1 border-t border-black">
          <span>TOTAL</span>
          <span>{money(invoice.grandTotal, sym)}</span>
        </div>
      </div>

      {/* Payment Info */}
      {snap.showPaymentDetails && (
        <div className="thermal-section py-1.5 border-b border-dashed border-black space-y-0.5">
          <div className="flex justify-between font-semibold">
            <span>Pay: {invoice.paymentMethod || 'Pending'}</span>
            <span>{invoice.paymentStatus}</span>
          </div>
          {invoice.paymentReference && (
            <p className="text-[0.88em]">Ref: {invoice.paymentReference}</p>
          )}
        </div>
      )}

      {invoice.voidReason && (
        <div className="thermal-section py-1 border-b border-dashed border-black text-[0.9em] italic">
          Reason: {invoice.voidReason}
        </div>
      )}

      {/* Footer */}
      <div className="thermal-section pt-2 text-center space-y-1">
        <p className="text-[0.94em]">{snap.footerMessage || 'Thank you for dining with us!'}</p>
        <p className="text-[0.82em] opacity-75">
          Issued by {invoice.issuedBy} · {width}
        </p>
      </div>
    </div>
  );
}
