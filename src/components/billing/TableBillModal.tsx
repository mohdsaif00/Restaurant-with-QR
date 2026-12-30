import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Download, Printer, Receipt, X } from 'lucide-react';
import { apiFetch, makeIdempotencyKey } from '../../lib/api.ts';
import { downloadThermalReceiptPdf } from '../../lib/receiptPdf.ts';
import { dispatchThermalPrint } from '../../lib/thermalPrinter.ts';
import {
  formatCurrency,
  InvoiceStatus,
  PaymentMethod,
  PaymentStatus,
  type BillingSettings,
  type DiningTable,
  type Invoice,
  type PrinterConfig,
  type TableBillPreview,
  type ThermalPaperWidth,
} from '../../types/restaurant.ts';
import { ThermalReceipt } from './ThermalReceipt.tsx';

interface TableBillModalProps {
  table: DiningTable;
  restaurantQs?: string;
  symbol: string;
  onClose: () => void;
  onUpdated: () => void;
  onToast: (msg: string) => void;
}

export function TableBillModal({
  table,
  restaurantQs = '',
  symbol,
  onClose,
  onUpdated,
  onToast,
}: TableBillModalProps) {
  const [preview, setPreview] = useState<TableBillPreview | null>(null);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [printer, setPrinter] = useState<PrinterConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [discountPercent, setDiscountPercent] = useState('0');
  const [discountLabel, setDiscountLabel] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [confirmUpiReceived, setConfirmUpiReceived] = useState(false);
  const [payRef, setPayRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [issuedInvoice, setIssuedInvoice] = useState<Invoice | null>(null);
  const [paperWidth, setPaperWidth] = useState<ThermalPaperWidth>('80mm');
  const [printTarget, setPrintTarget] = useState<{ invoice: Invoice; width: ThermalPaperWidth; isReprint: boolean } | null>(null);
  const [error, setError] = useState('');

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const pct = Math.max(0, Math.min(100, Number(discountPercent) || 0));
      const extra = pct > 0 ? `&discountPercent=${encodeURIComponent(String(pct))}` : '';
      const sep = restaurantQs ? `${restaurantQs}${extra}` : extra ? `?${extra.slice(1)}` : '';
      const [prevRes, printerRes] = await Promise.all([
        apiFetch<{ preview: TableBillPreview; settings: BillingSettings }>(
          `/api/billing/tables/${table.id}/preview${sep}`
        ),
        apiFetch<{ printer: PrinterConfig }>(`/api/billing/printer${restaurantQs}`).catch(() => null),
      ]);
      setPreview(prevRes.preview);
      setSettings(prevRes.settings);
      setPaperWidth(prevRes.settings.paperWidth);
      if (printerRes) setPrinter(printerRes.printer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load table bill.');
    } finally {
      setLoading(false);
    }
  }, [table.id, discountPercent, restaurantQs]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const handleConfirmPayment = async () => {
    if (!preview || !preview.eligibleOrderIds.length) return;
    setBusy(true);
    setError('');
    try {
      const pct = Math.max(0, Math.min(100, Number(discountPercent) || 0));
      const res = await apiFetch<{ paymentStatus: PaymentStatus }>(
        `/api/billing/tables/${table.id}/confirm-payment${restaurantQs}`,
        {
          method: 'POST',
          body: JSON.stringify({
            method: payMethod,
            reference: payRef.trim() || undefined,
            confirmReceived: payMethod === PaymentMethod.UPI ? confirmUpiReceived : true,
            discountPercent: pct > 0 ? pct : undefined,
            discountLabel: discountLabel.trim() || undefined,
            idempotencyKey: makeIdempotencyKey('tblpay'),
          }),
        }
      );
      onToast(
        res.paymentStatus === PaymentStatus.PAID
          ? `Payment confirmed for ${table.label} (${payMethod}). You can now generate the final invoice.`
          : `UPI payment marked PENDING for ${table.label}. Confirm receipt once settled.`
      );
      await loadPreview();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateInvoice = async () => {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const pct = Math.max(0, Math.min(100, Number(discountPercent) || 0));
      const res = await apiFetch<{ invoice: Invoice; duplicate: boolean }>(
        `/api/billing/invoices${restaurantQs}`,
        {
          method: 'POST',
          body: JSON.stringify({
            tableId: table.id,
            discountPercent: pct > 0 ? pct : undefined,
            discountLabel: discountLabel.trim() || undefined,
            idempotencyKey: makeIdempotencyKey('inv'),
          }),
        }
      );
      setIssuedInvoice(res.invoice);
      onToast(`Invoice ${res.invoice.invoiceNumber} generated.`);
      onUpdated();

      if (settings?.autoPrintOnPayment && printer) {
        await handlePrint(res.invoice, paperWidth);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate invoice.');
    } finally {
      setBusy(false);
    }
  };

  const draftPreviewInvoice = useMemo<Invoice | null>(() => {
    if (!preview || preview.orders.length === 0) return null;
    const nowIso = new Date().toISOString();
    const halfTax = Math.round((preview.taxTotal / 2) * 100) / 100;
    return {
      id: 'inv_draft_preview',
      restaurantId: table.restaurantId,
      invoiceNumber: `BILL-T${table.number}`,
      sequenceNumber: 0,
      fiscalYear: String(new Date().getFullYear()),
      status: InvoiceStatus.FINALIZED,
      isProforma: !preview.allPaid,
      isTableSessionBill: preview.orders.length > 1,
      tableId: table.id,
      tableNumber: table.number,
      tableLabel: table.label,
      orderIds: preview.orders.map((o) => o.id),
      orderNumbers: preview.orders.map((o) => o.orderNumber),
      items: preview.items,
      subtotal: preview.subtotal,
      discountAmount: preview.discountAmount,
      discountLabel: discountLabel.trim() || undefined,
      taxableAmount: preview.taxableAmount,
      serviceCharge: preview.serviceCharge,
      cgst: settings?.splitGst ?? true ? halfTax : 0,
      sgst: settings?.splitGst ?? true ? Math.round((preview.taxTotal - halfTax) * 100) / 100 : 0,
      taxTotal: preview.taxTotal,
      taxRate: preview.taxRate,
      taxInclusive: preview.taxInclusive,
      roundingAdjustment: preview.roundingAdjustment,
      grandTotal: preview.grandTotal,
      paymentMethod: preview.orders[0]?.paymentMethod,
      paymentStatus: preview.allPaid ? PaymentStatus.PAID : PaymentStatus.UNPAID,
      snapshot: {
        legalName: settings?.legalName || table.label,
        displayName: settings?.legalName || table.label,
        address: settings?.address || '',
        phone: settings?.phone || '',
        email: settings?.email,
        gstin: settings?.gstin,
        logoDataUrl: settings?.logoDataUrl,
        footerMessage: preview.allPaid
          ? settings?.footerMessage || 'Thank you for dining with us!'
          : 'Estimate / Unpaid check — NOT a tax invoice.',
        paperWidth,
        taxLabel: settings?.taxLabel || 'GST',
        splitGst: settings?.splitGst ?? true,
        showLogo: settings?.showLogo ?? true,
        showGstin: settings?.showGstin ?? true,
        showOrderRefs: settings?.showOrderRefs ?? true,
        showTaxBreakdown: settings?.showTaxBreakdown ?? true,
        showPaymentDetails: settings?.showPaymentDetails ?? true,
        compactMode: settings?.compactMode ?? false,
        currencySymbol: symbol,
      },
      printCount: 0,
      issuedBy: 'Preview',
      issuedAt: nowIso,
      updatedAt: nowIso,
    };
  }, [preview, settings, table, discountLabel, paperWidth, symbol]);

  const handlePrint = async (inv: Invoice, width: ThermalPaperWidth) => {
    const isDraft = inv.id === 'inv_draft_preview';
    const isReprint = !isDraft && inv.printCount > 0;
    setPrintTarget({ invoice: inv, width, isReprint });

    // Wait for portal DOM to mount before triggering window.print()
    await new Promise((resolve) => window.setTimeout(resolve, 60));

    try {
      const cfg: PrinterConfig = printer || {
        restaurantId: inv.restaurantId,
        printerName: 'Browser Thermal',
        connectionType: 'BROWSER',
        paperWidth: width,
        encoding: 'UTF-8',
        printDensity: 8,
        autoPrint: false,
        cutPaper: true,
        openCashDrawer: false,
        copies: 1,
        updatedAt: new Date().toISOString(),
      };
      const printRes = await dispatchThermalPrint(inv, { ...cfg, paperWidth: width }, {
        isReprint,
        widthOverride: width,
      });
      if (!isDraft) {
        const updated = await apiFetch<{ invoice: Invoice }>(
          `/api/billing/invoices/${inv.id}/print${restaurantQs}`,
          { method: 'POST', body: JSON.stringify({ method: printRes.method }) }
        );
        setIssuedInvoice(updated.invoice);
      }
      onToast(printRes.message);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Print failed.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Receipt className="w-5 h-5 text-orange-600" />
            <div>
              <h3 className="font-display text-base font-bold">
                Table Bill — {table.label} (#{table.number})
              </h3>
              <p className="text-xs text-zinc-500">
                Server-calculated session total · Payment and invoice steps are kept separate
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close table bill"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {issuedInvoice ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-3.5 text-sm">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{issuedInvoice.invoiceNumber} ready</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={paperWidth}
                    onChange={(e) => setPaperWidth(e.target.value as ThermalPaperWidth)}
                    aria-label="Paper width"
                    className="h-8 px-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-zinc-900 text-xs font-mono"
                  >
                    <option value="58mm">58mm</option>
                    <option value="80mm">80mm</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handlePrint(issuedInvoice, paperWidth)}
                    className="h-8 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {issuedInvoice.printCount > 0 ? 'Reprint' : 'Print'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadThermalReceiptPdf(issuedInvoice, paperWidth, {
                        isReprint: issuedInvoice.printCount > 0,
                      })
                    }
                    className="h-8 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </button>
                </div>
              </div>
              <div className="bg-zinc-100 dark:bg-zinc-950 rounded-xl p-4 overflow-x-auto">
                <ThermalReceipt invoice={issuedInvoice} paperWidthOverride={paperWidth} />
              </div>
            </div>
          ) : loading ? (
            <p className="py-10 text-center text-sm text-zinc-500">Calculating table bill...</p>
          ) : !preview || preview.orders.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No un-invoiced orders for this table.
              </p>
              {preview && preview.alreadyInvoicedOrderIds.length > 0 && (
                <p className="text-xs text-zinc-500">
                  {preview.alreadyInvoicedOrderIds.length} order(s) already invoiced — duplicate charging prevented.
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2.5 bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3">
                <div className="text-xs text-zinc-600 dark:text-zinc-400">
                  <span>
                    Combining <strong className="text-zinc-900 dark:text-zinc-100">{preview.orders.length}</strong>{' '}
                    order(s): <span className="font-mono">{preview.orders.map((o) => o.orderNumber).join(', ')}</span>
                  </span>
                  <span className={`ml-2 font-semibold ${preview.allPaid ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}`}>
                    {preview.allPaid ? '· PAID' : '· Unpaid check'}
                  </span>
                </div>
                {draftPreviewInvoice && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={paperWidth}
                      onChange={(e) => setPaperWidth(e.target.value as ThermalPaperWidth)}
                      aria-label="Receipt paper width"
                      className="h-8 px-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                    >
                      <option value="58mm">58mm</option>
                      <option value="80mm">80mm</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void handlePrint(draftPreviewInvoice, paperWidth)}
                      className="h-8 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print Bill
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadThermalReceiptPdf(draftPreviewInvoice, paperWidth)}
                      className="h-8 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </button>
                  </div>
                )}
              </div>

              <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2 px-3 font-medium">Item</th>
                      <th className="py-2 px-3 font-medium">Order</th>
                      <th className="py-2 px-3 font-medium text-right">Qty</th>
                      <th className="py-2 px-3 font-medium text-right">Rate</th>
                      <th className="py-2 px-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {preview.items.map((line, i) => (
                      <tr key={i}>
                        <td className="py-2 px-3 font-medium">{line.name}</td>
                        <td className="py-2 px-3 font-mono text-zinc-500">{line.orderNumber}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{line.quantity}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(line.unitPrice, symbol)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">
                          {formatCurrency(line.lineTotal, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-2.5 bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 text-xs">
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200">Optional discount</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="1"
                      value={discountPercent}
                      onChange={(e) => setDiscountPercent(e.target.value)}
                      placeholder="%"
                      aria-label="Discount percent"
                      className="h-9 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 font-mono"
                    />
                    <input
                      type="text"
                      value={discountLabel}
                      onChange={(e) => setDiscountLabel(e.target.value)}
                      placeholder="Label (optional)"
                      aria-label="Discount label"
                      className="h-9 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700"
                    />
                  </div>
                </div>

                <div className="space-y-1 text-xs bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Subtotal</span>
                    <span className="font-mono">{formatCurrency(preview.subtotal, symbol)}</span>
                  </div>
                  {preview.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>Discount</span>
                      <span className="font-mono">-{formatCurrency(preview.discountAmount, symbol)}</span>
                    </div>
                  )}
                  {preview.serviceCharge > 0 && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Service charge</span>
                      <span className="font-mono">{formatCurrency(preview.serviceCharge, symbol)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-zinc-500">
                      {settings?.taxLabel || 'GST'} ({preview.taxRate}%)
                    </span>
                    <span className="font-mono">{formatCurrency(preview.taxTotal, symbol)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm pt-1.5 mt-1 border-t border-zinc-200 dark:border-zinc-800">
                    <span>Grand Total</span>
                    <span className="font-mono">{formatCurrency(preview.grandTotal, symbol)}</span>
                  </div>
                </div>
              </div>

              {/* Step 1: Payment confirmation (separate from invoice generation) */}
              {!preview.allPaid && (
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                    Step 1 · Confirm Payment
                  </p>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <select
                      value={payMethod}
                      onChange={(e) => {
                        setPayMethod(e.target.value as PaymentMethod);
                        if (e.target.value !== PaymentMethod.UPI) setConfirmUpiReceived(true);
                        else setConfirmUpiReceived(false);
                      }}
                      aria-label="Payment method"
                      className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
                    >
                      <option value={PaymentMethod.CASH}>Cash</option>
                      <option value={PaymentMethod.UPI}>UPI</option>
                      <option value={PaymentMethod.CARD}>Card</option>
                      <option value={PaymentMethod.ONLINE}>Online</option>
                    </select>
                    <input
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder="Txn / slip ref (optional)"
                      className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs font-mono"
                    />
                  </div>
                  {payMethod === PaymentMethod.UPI && (
                    <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={confirmUpiReceived}
                        onChange={(e) => setConfirmUpiReceived(e.target.checked)}
                      />
                      I confirm the UPI transfer has been received (otherwise stays PENDING)
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmPayment()}
                    className="h-10 px-4 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy ? 'Confirming...' : `Confirm ${payMethod} payment (${formatCurrency(preview.grandTotal, symbol)})`}
                  </button>
                </div>
              )}

              {/* Step 2: Generate Final Invoice */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <p className="text-xs text-zinc-500">
                  {preview.allPaid
                    ? 'Step 2 · Ready to issue sequential tax invoice'
                    : settings?.invoiceWorkflowMode === 'ALLOW_UNPAID_PROFORMA'
                    ? 'Proforma bills are enabled (marked UNPAID, not a tax invoice)'
                    : 'Final tax invoice requires confirmed payment first.'}
                </p>
                <button
                  type="button"
                  disabled={
                    busy ||
                    (!preview.allPaid && settings?.invoiceWorkflowMode !== 'ALLOW_UNPAID_PROFORMA')
                  }
                  onClick={() => void handleGenerateInvoice()}
                  className="h-10 px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold disabled:opacity-40"
                >
                  {preview.allPaid ? 'Generate Tax Invoice' : 'Generate Proforma Bill'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {printTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="thermal-print-portal" className="hidden print-only">
            <div id="thermal-print-root">
              <ThermalReceipt
                invoice={printTarget.invoice}
                paperWidthOverride={printTarget.width}
                isReprint={printTarget.isReprint}
                forPrint
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
