import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  Download,
  Eye,
  FilePlus2,
  Printer,
  Receipt,
  Search,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, makeIdempotencyKey } from '../../lib/api.ts';
import { downloadThermalReceiptPdf } from '../../lib/receiptPdf.ts';
import {
  detectPrinterCapabilities,
  dispatchThermalPrint,
} from '../../lib/thermalPrinter.ts';
import {
  formatCurrency,
  InvoiceStatus,
  OrderStatus,
  PaymentStatus,
  UserRole,
  type BillingSettings,
  type BillingSummary,
  type DiningTable,
  type Invoice,
  type Order,
  type PrinterConfig,
  type PrinterConnectionType,
  type PrinterEncoding,
  type Restaurant,
  type ThermalPaperWidth,
} from '../../types/restaurant.ts';
import { TableBillModal } from './TableBillModal.tsx';
import { ThermalReceipt } from './ThermalReceipt.tsx';

type BillingTab = 'invoices' | 'tables' | 'settings' | 'printer';

interface BillingDashboardSectionProps {
  restaurant: Restaurant;
  tables: DiningTable[];
  orders: Order[];
  userRole: UserRole;
  restaurantQs: string;
  initialTab?: BillingTab;
  onRefreshParent: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function BillingDashboardSection({
  restaurant,
  tables,
  orders,
  userRole,
  restaurantQs,
  initialTab = 'invoices',
  onRefreshParent,
  onToast,
}: BillingDashboardSectionProps) {
  const [tab, setTab] = useState<BillingTab>(initialTab);
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [printer, setPrinter] = useState<PrinterConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Invoice filters
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [payFilter, setPayFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modals / print state
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [printTarget, setPrintTarget] = useState<{
    invoice: Invoice;
    width: ThermalPaperWidth;
    isReprint: boolean;
  } | null>(null);
  const [printWidth, setPrintWidth] = useState<ThermalPaperWidth>('80mm');
  const [activeTableBill, setActiveTableBill] = useState<DiningTable | null>(null);
  const [voidTarget, setVoidTarget] = useState<Invoice | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [issueCreditNote, setIssueCreditNote] = useState(true);

  const canConfigure =
    userRole === UserRole.RESTAURANT_OWNER ||
    userRole === UserRole.RESTAURANT_ADMIN ||
    userRole === UserRole.SUPER_ADMIN;

  const capabilities = useMemo(() => detectPrinterCapabilities(), []);
  const symbol = restaurant.currencySymbol || '₹';

  const loadBilling = useCallback(async () => {
    try {
      const [sumRes, invRes, setRes, prnRes] = await Promise.all([
        apiFetch<{ summary: BillingSummary }>(`/api/billing/summary${restaurantQs}`),
        apiFetch<{ invoices: Invoice[] }>(`/api/billing/invoices${restaurantQs}`),
        apiFetch<{ settings: BillingSettings }>(`/api/billing/settings${restaurantQs}`),
        apiFetch<{ printer: PrinterConfig }>(`/api/billing/printer${restaurantQs}`),
      ]);
      setSummary(sumRes.summary);
      setInvoices(invRes.invoices);
      setSettings(setRes.settings);
      setPrinter(prnRes.printer);
      setPrintWidth(setRes.settings.paperWidth);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load billing data.');
    } finally {
      setLoading(false);
    }
  }, [restaurantQs, onToast]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (payFilter !== 'ALL' && inv.paymentStatus !== payFilter) return false;
      if (dateFilter && inv.issuedAt.slice(0, 10) !== dateFilter) return false;
      if (
        q &&
        !inv.invoiceNumber.toLowerCase().includes(q) &&
        !String(inv.tableNumber).includes(q) &&
        !inv.orderNumbers.some((n) => n.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [invoices, search, statusFilter, payFilter, dateFilter]);

  const invoicedOrderIds = useMemo(() => {
    const s = new Set<string>();
    for (const inv of invoices) {
      if (inv.status === InvoiceStatus.FINALIZED && !inv.isProforma) {
        for (const oid of inv.orderIds) s.add(oid);
      }
    }
    return s;
  }, [invoices]);

  const tablesWithOpenBills = useMemo(() => {
    return tables.map((tbl) => {
      const eligible = orders.filter(
        (o) =>
          o.tableId === tbl.id &&
          !o.archived &&
          o.status !== OrderStatus.CANCELLED &&
          o.status !== OrderStatus.REJECTED &&
          !invoicedOrderIds.has(o.id)
      );
      const total = Math.round(eligible.reduce((sum, o) => sum + o.total, 0) * 100) / 100;
      const allPaid =
        eligible.length > 0 && eligible.every((o) => o.paymentStatus === PaymentStatus.PAID);
      return { table: tbl, eligible, total, allPaid };
    });
  }, [tables, orders, invoicedOrderIds]);

  const samplePreviewInvoice = useMemo<Invoice>(() => {
    const activeSettings = settings;
    const taxRate = activeSettings?.taxRate ?? restaurant.taxRate;
    const subtotal = 880;
    const taxTotal = Math.round(((subtotal * taxRate) / 100) * 100) / 100;
    const halfTax = Math.round((taxTotal / 2) * 100) / 100;
    return {
      id: 'inv_preview',
      restaurantId: restaurant.id,
      invoiceNumber: `${restaurant.slug === 'bombay-bistro' ? 'BB' : 'SG'}-${activeSettings?.invoicePrefix || 'INV'}-2026-0099`,
      sequenceNumber: 99,
      fiscalYear: '2026',
      status: InvoiceStatus.FINALIZED,
      isProforma: false,
      isTableSessionBill: true,
      tableId: 'tbl_prev',
      tableNumber: 2,
      tableLabel: 'Window 2',
      orderIds: ['ord_1', 'ord_2'],
      orderNumbers: ['SG-1001', 'SG-1002'],
      items: [
        { name: 'Paneer Tikka', quantity: 2, unitPrice: 220, lineTotal: 440 },
        { name: 'Dal Makhani', quantity: 1, unitPrice: 190, lineTotal: 190 },
        { name: 'Veg Hakka Noodles', quantity: 1, unitPrice: 160, lineTotal: 160 },
        { name: 'Masala Chai', quantity: 3, unitPrice: 30, lineTotal: 90 },
      ],
      subtotal,
      discountAmount: 0,
      taxableAmount: subtotal,
      serviceCharge: 0,
      cgst: halfTax,
      sgst: Math.round((taxTotal - halfTax) * 100) / 100,
      taxTotal,
      taxRate,
      taxInclusive: Boolean(activeSettings?.taxInclusive),
      roundingAdjustment: 0,
      grandTotal: activeSettings?.taxInclusive ? subtotal : subtotal + taxTotal,
      paymentMethod: undefined,
      paymentStatus: PaymentStatus.PAID,
      paymentReference: 'UPI-894210',
      snapshot: {
        legalName: activeSettings?.legalName || restaurant.name,
        displayName: restaurant.name,
        address: activeSettings?.address || restaurant.address,
        phone: activeSettings?.phone || restaurant.phone,
        email: activeSettings?.email,
        gstin: activeSettings?.gstin,
        logoDataUrl: activeSettings?.logoDataUrl,
        footerMessage: activeSettings?.footerMessage || 'Thank you for dining with us!',
        paperWidth: activeSettings?.paperWidth || '80mm',
        taxLabel: activeSettings?.taxLabel || 'GST',
        splitGst: activeSettings?.splitGst ?? true,
        showLogo: activeSettings?.showLogo ?? true,
        showGstin: activeSettings?.showGstin ?? true,
        showOrderRefs: activeSettings?.showOrderRefs ?? true,
        showTaxBreakdown: activeSettings?.showTaxBreakdown ?? true,
        showPaymentDetails: activeSettings?.showPaymentDetails ?? true,
        compactMode: activeSettings?.compactMode ?? false,
        currencySymbol: symbol,
      },
      printCount: 0,
      issuedBy: 'Preview',
      issuedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [settings, restaurant, symbol]);

  const handlePrintInvoice = async (
    inv: Invoice,
    width: ThermalPaperWidth = inv.snapshot.paperWidth
  ) => {
    const isReprint = inv.printCount > 0;
    setPrintTarget({ invoice: inv, width, isReprint });

    // Wait a tick for portal DOM to mount before triggering window.print()
    await new Promise((resolve) => window.setTimeout(resolve, 60));

    try {
      const cfg: PrinterConfig = printer || {
        restaurantId: restaurant.id,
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
      const result = await dispatchThermalPrint(inv, { ...cfg, paperWidth: width }, {
        isReprint,
        widthOverride: width,
      });

      if (inv.id !== 'inv_preview') {
        await apiFetch(`/api/billing/invoices/${inv.id}/print${restaurantQs}`, {
          method: 'POST',
          body: JSON.stringify({ method: result.method }),
        });
        await loadBilling();
      }
      onToast(result.message);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to print receipt.');
    }
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !settings) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onToast('Please upload a PNG, JPEG, or WebP logo (no SVG).');
      return;
    }
    if (file.size > 250 * 1024) {
      onToast('Logo image must be under 250 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setSettings({ ...settings, logoDataUrl: result });
        onToast('Logo loaded. Save settings to apply.');
      }
    };
    reader.readAsDataURL(file);
  };

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: BillingSettings }>(
        `/api/billing/settings${restaurantQs}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            paperWidth: settings.paperWidth,
            logoDataUrl: settings.logoDataUrl || '',
            legalName: settings.legalName,
            address: settings.address,
            phone: settings.phone,
            email: settings.email || '',
            gstin: settings.gstin || '',
            taxLabel: settings.taxLabel,
            taxRate: Number(settings.taxRate),
            splitGst: settings.splitGst,
            taxInclusive: settings.taxInclusive,
            serviceChargeRate: Number(settings.serviceChargeRate) || 0,
            invoicePrefix: settings.invoicePrefix,
            invoiceWorkflowMode: settings.invoiceWorkflowMode,
            footerMessage: settings.footerMessage,
            showLogo: settings.showLogo,
            showGstin: settings.showGstin,
            showOrderRefs: settings.showOrderRefs,
            showTaxBreakdown: settings.showTaxBreakdown,
            showPaymentDetails: settings.showPaymentDetails,
            compactMode: settings.compactMode,
            autoPrintOnPayment: settings.autoPrintOnPayment,
          }),
        }
      );
      setSettings(res.settings);
      setPrintWidth(res.settings.paperWidth);
      onToast('Billing settings saved.');
      await onRefreshParent();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save billing settings.');
    } finally {
      setSaving(false);
    }
  };

  const savePrinter = async (e: FormEvent) => {
    e.preventDefault();
    if (!printer) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ printer: PrinterConfig }>(
        `/api/billing/printer${restaurantQs}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            printerName: printer.printerName,
            connectionType: printer.connectionType,
            bridgeUrl: printer.bridgeUrl || '',
            paperWidth: printer.paperWidth,
            encoding: printer.encoding,
            printDensity: Number(printer.printDensity),
            autoPrint: printer.autoPrint,
            cutPaper: printer.cutPaper,
            openCashDrawer: printer.openCashDrawer,
            copies: Number(printer.copies),
          }),
        }
      );
      setPrinter(res.printer);
      onToast('Printer configuration saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save printer settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleVoidSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ invoice: Invoice; creditNote?: Invoice }>(
        `/api/billing/invoices/${voidTarget.id}/void${restaurantQs}`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason: voidReason.trim(),
            issueCreditNote,
          }),
        }
      );
      onToast(
        res.creditNote
          ? `Voided ${res.invoice.invoiceNumber} and issued Credit Note ${res.creditNote.invoiceNumber}.`
          : `Voided ${res.invoice.invoiceNumber}.`
      );
      setVoidTarget(null);
      setVoidReason('');
      await loadBilling();
      await onRefreshParent();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to void invoice.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickInvoiceForOrder = async (ord: Order) => {
    try {
      const res = await apiFetch<{ invoice: Invoice }>(`/api/billing/invoices${restaurantQs}`, {
        method: 'POST',
        body: JSON.stringify({
          orderIds: [ord.id],
          idempotencyKey: makeIdempotencyKey('qinv'),
        }),
      });
      onToast(`Issued invoice ${res.invoice.invoiceNumber}.`);
      setPreviewInvoice(res.invoice);
      await loadBilling();
      await onRefreshParent();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to issue invoice.');
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-zinc-500">Loading billing workspace...</div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
            <p className="text-xs text-zinc-500">Daily invoiced sales</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono tabular-nums">
              {formatCurrency(summary.dailyInvoicedSales, symbol)}
            </p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
            <p className="text-xs text-zinc-500">Tax collected today</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono tabular-nums">
              {formatCurrency(summary.dailyTaxCollected, symbol)}
            </p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
            <p className="text-xs text-zinc-500">Unpaid bills</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {summary.unpaidBillsCount}
              <span className="ml-2 text-xs font-medium text-zinc-500">
                ({formatCurrency(summary.unpaidBillsTotal, symbol)})
              </span>
            </p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
            <p className="text-xs text-zinc-500">Finalized invoices</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono tabular-nums">
              {summary.finalizedCount}
              {summary.voidedCount > 0 && (
                <span className="ml-2 text-xs font-medium text-zinc-500">
                  · {summary.voidedCount} void
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-zinc-200/70 dark:bg-zinc-900 p-1 rounded-xl w-fit no-print">
        {(
          [
            { key: 'invoices', label: 'Invoices', icon: Receipt },
            { key: 'tables', label: 'Table Bills', icon: FilePlus2 },
            ...(canConfigure
              ? [
                  { key: 'settings' as const, label: 'Billing Settings', icon: Settings },
                  { key: 'printer' as const, label: 'Printer', icon: Printer },
                ]
              : []),
          ] as Array<{ key: BillingTab; label: string; icon: typeof Receipt }>
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                tab === t.key
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB: INVOICES */}
      {tab === 'invoices' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice #, order # or table..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
              />
            </div>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter invoices by date"
              className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
            />
            <select
              value={payFilter}
              onChange={(e) => setPayFilter(e.target.value)}
              aria-label="Filter by payment status"
              className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
            >
              <option value="ALL">All payment statuses</option>
              <option value={PaymentStatus.PAID}>Paid</option>
              <option value={PaymentStatus.PENDING}>Pending</option>
              <option value={PaymentStatus.UNPAID}>Unpaid</option>
              <option value={PaymentStatus.REFUNDED}>Refunded</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by invoice status"
              className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
            >
              <option value="ALL">All invoice statuses</option>
              <option value={InvoiceStatus.FINALIZED}>Finalized</option>
              <option value={InvoiceStatus.VOIDED}>Voided</option>
              <option value={InvoiceStatus.CREDIT_NOTE}>Credit Notes</option>
            </select>
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Invoice #</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Table / Orders</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Payment</th>
                  <th className="py-3 px-4 font-medium text-right">Total</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-xs text-zinc-500">
                      No invoices match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono font-semibold text-xs">{inv.invoiceNumber}</p>
                        <p className="text-[11px] text-zinc-500">
                          {inv.snapshot.paperWidth} · Printed {inv.printCount}×
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                        {new Date(inv.issuedAt).toLocaleString('en-IN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-medium">Table {inv.tableNumber}</p>
                        <p className="font-mono text-[11px] text-zinc-500">
                          {inv.orderNumbers.join(', ')}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            inv.status === InvoiceStatus.VOIDED
                              ? 'text-red-600 dark:text-red-400'
                              : inv.status === InvoiceStatus.CREDIT_NOTE
                              ? 'text-blue-600 dark:text-blue-400'
                              : inv.isProforma
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {inv.status === InvoiceStatus.FINALIZED && inv.isProforma
                            ? 'PROFORMA'
                            : inv.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span className="font-medium">{inv.paymentStatus}</span>
                        {inv.paymentMethod && (
                          <span className="text-zinc-500"> · {inv.paymentMethod}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {inv.grandTotal < 0 ? '-' : ''}
                        {formatCurrency(Math.abs(inv.grandTotal), symbol)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewInvoice(inv);
                              setPrintWidth(settings?.paperWidth || inv.snapshot.paperWidth);
                            }}
                            title="View receipt"
                            className="h-7 px-2 rounded border border-zinc-300 dark:border-zinc-700 text-xs inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handlePrintInvoice(
                                inv,
                                settings?.paperWidth || inv.snapshot.paperWidth
                              )
                            }
                            title={inv.printCount > 0 ? 'Reprint receipt' : 'Print receipt'}
                            className="h-7 px-2 rounded bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium inline-flex items-center gap-1"
                          >
                            <Printer className="w-3 h-3" />
                            <span>{inv.printCount > 0 ? 'Reprint' : 'Print'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadThermalReceiptPdf(
                                inv,
                                settings?.paperWidth || inv.snapshot.paperWidth,
                                { isReprint: inv.printCount > 0 }
                              )
                            }
                            title="Download thermal PDF"
                            className="h-7 px-2 rounded border border-zinc-300 dark:border-zinc-700 text-xs inline-flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                          {canConfigure && inv.status === InvoiceStatus.FINALIZED && (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(inv);
                                setVoidReason('');
                                setIssueCreditNote(!inv.isProforma);
                              }}
                              title="Void / Credit note"
                              className="h-7 px-2 rounded border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs inline-flex items-center gap-1"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Un-invoiced orders quick action */}
          {orders.some(
            (o) =>
              !o.archived &&
              o.status !== OrderStatus.CANCELLED &&
              o.status !== OrderStatus.REJECTED &&
              !invoicedOrderIds.has(o.id)
          ) && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
              <h3 className="font-display text-sm font-bold">Orders ready to bill</h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {orders
                  .filter(
                    (o) =>
                      !o.archived &&
                      o.status !== OrderStatus.CANCELLED &&
                      o.status !== OrderStatus.REJECTED &&
                      !invoicedOrderIds.has(o.id)
                  )
                  .slice(0, 6)
                  .map((ord) => (
                    <div
                      key={ord.id}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-semibold truncate">
                          {ord.orderNumber} · T{ord.tableNumber}
                        </p>
                        <p className="text-zinc-500">
                          {ord.paymentStatus} · {formatCurrency(ord.total, symbol)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          ord.paymentStatus === PaymentStatus.PAID ||
                          settings?.invoiceWorkflowMode === 'ALLOW_UNPAID_PROFORMA'
                            ? void handleQuickInvoiceForOrder(ord)
                            : setActiveTableBill(tables.find((t) => t.id === ord.tableId) || null)
                        }
                        className="h-7 px-2.5 rounded bg-orange-600 text-white font-semibold shrink-0"
                      >
                        {ord.paymentStatus === PaymentStatus.PAID ? 'Invoice' : 'Settle'}
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: TABLE BILLS */}
      {tab === 'tables' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {tablesWithOpenBills.map(({ table, eligible, total, allPaid }) => (
            <div
              key={table.id}
              className={`bg-white dark:bg-zinc-900 border rounded-xl p-5 flex flex-col justify-between gap-4 ${
                eligible.length > 0
                  ? 'border-orange-300 dark:border-orange-800'
                  : 'border-zinc-200 dark:border-zinc-800 opacity-75'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-zinc-500">Table #{table.number}</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      eligible.length === 0
                        ? 'text-zinc-500'
                        : allPaid
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {eligible.length === 0
                      ? 'Settled'
                      : allPaid
                      ? 'Paid — Ready to invoice'
                      : `${eligible.length} unbilled order${eligible.length > 1 ? 's' : ''}`}
                  </span>
                </div>
                <h3 className="mt-1 font-display text-base font-bold">{table.label}</h3>
                {eligible.length > 0 ? (
                  <p className="mt-2 font-mono text-xs text-zinc-500">
                    Orders: {eligible.map((o) => o.orderNumber).join(', ')}
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-zinc-500">No active un-invoiced orders.</p>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <span className="font-mono font-bold text-base tabular-nums">
                  {formatCurrency(total, symbol)}
                </span>
                <button
                  type="button"
                  disabled={eligible.length === 0}
                  onClick={() => setActiveTableBill(table)}
                  className="h-9 px-3.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold disabled:opacity-40"
                >
                  Open bill
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB: BILLING SETTINGS (/admin/billing) */}
      {tab === 'settings' && canConfigure && settings && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={saveSettings}
            className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-base font-bold">Thermal Receipt &amp; Tax Settings</h2>
              <p className="text-xs text-zinc-500">
                Finalized invoices snapshot these details so historical receipts never change silently.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Thermal paper width</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['58mm', '80mm'] as ThermalPaperWidth[]).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setSettings({ ...settings, paperWidth: w })}
                      className={`h-10 rounded-lg border text-xs font-mono font-semibold transition ${
                        settings.paperWidth === w
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900'
                          : 'border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Invoice prefix</label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={settings.invoicePrefix}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      invoicePrefix: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
                    })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
              </div>
            </div>

            {/* Logo Upload */}
            <div className="space-y-2">
              <label className="block text-xs font-medium">Restaurant logo (PNG/JPEG/WebP, max 250 KB)</label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="h-9 px-3.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload logo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
                {settings.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, logoDataUrl: '' })}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove logo
                  </button>
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Legal business name</label>
                <input
                  type="text"
                  required
                  value={settings.legalName}
                  onChange={(e) => setSettings({ ...settings, legalName: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">GSTIN / Tax ID</label>
                <input
                  type="text"
                  value={settings.gstin || ''}
                  onChange={(e) => setSettings({ ...settings, gstin: e.target.value.toUpperCase() })}
                  placeholder="Optional"
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Billing address</label>
              <input
                type="text"
                required
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Phone number</label>
                <input
                  type="text"
                  required
                  value={settings.phone}
                  onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Billing email</label>
                <input
                  type="email"
                  value={settings.email || ''}
                  onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Tax label</label>
                <input
                  type="text"
                  value={settings.taxLabel}
                  onChange={(e) => setSettings({ ...settings, taxLabel: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tax rate (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={30}
                  value={settings.taxRate}
                  onChange={(e) => setSettings({ ...settings, taxRate: Number(e.target.value) })}
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Service charge (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={20}
                  value={settings.serviceChargeRate}
                  onChange={(e) =>
                    setSettings({ ...settings, serviceChargeRate: Number(e.target.value) })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Invoice workflow</label>
              <select
                value={settings.invoiceWorkflowMode}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    invoiceWorkflowMode: e.target.value as 'PAID_ONLY' | 'ALLOW_UNPAID_PROFORMA',
                  })
                }
                className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
              >
                <option value="PAID_ONLY">Require confirmed payment before issuing final tax invoice</option>
                <option value="ALLOW_UNPAID_PROFORMA">Allow unpaid Proforma bills (clearly marked UNPAID)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Receipt footer message</label>
              <textarea
                rows={2}
                value={settings.footerMessage}
                onChange={(e) => setSettings({ ...settings, footerMessage: e.target.value })}
                className="w-full p-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs pt-1">
              {(
                [
                  ['splitGst', 'Split CGST / SGST'],
                  ['taxInclusive', 'Tax-inclusive pricing'],
                  ['showLogo', 'Show logo'],
                  ['showGstin', 'Show GSTIN'],
                  ['showOrderRefs', 'Show order refs'],
                  ['showTaxBreakdown', 'Tax breakdown'],
                  ['showPaymentDetails', 'Payment details'],
                  ['compactMode', 'Compact layout'],
                  ['autoPrintOnPayment', 'Auto-print after bill'],
                ] as Array<[keyof BillingSettings, string]>
              ).map(([field, label]) => (
                <label key={field} className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(settings[field])}
                    onChange={(e) =>
                      setSettings({ ...settings, [field]: e.target.checked })
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="flex justify-end pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save billing settings'}
              </button>
            </div>
          </form>

          {/* Live Thermal Preview */}
          <div className="lg:col-span-5 space-y-3 lg:sticky lg:top-20">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold">
                Live preview ({settings.paperWidth})
              </h3>
              <button
                type="button"
                onClick={() => void handlePrintInvoice(samplePreviewInvoice, settings.paperWidth)}
                className="h-8 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                Test print
              </button>
            </div>
            <div className="bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 overflow-x-auto">
              <ThermalReceipt invoice={samplePreviewInvoice} paperWidthOverride={settings.paperWidth} />
            </div>
          </div>
        </div>
      )}

      {/* TAB: PRINTER CONFIGURATION */}
      {tab === 'printer' && canConfigure && printer && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={savePrinter}
            className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-base font-bold">Thermal Printer Configuration</h2>
              <p className="text-xs text-zinc-500">
                Browser printing works everywhere. WebUSB, WebBluetooth, and Local Print Bridge enable direct ESC/POS printing where supported.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Printer name</label>
                <input
                  type="text"
                  required
                  value={printer.printerName}
                  onChange={(e) => setPrinter({ ...printer, printerName: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Connection type</label>
                <select
                  value={printer.connectionType}
                  onChange={(e) =>
                    setPrinter({
                      ...printer,
                      connectionType: e.target.value as PrinterConnectionType,
                    })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                >
                  <option value="BROWSER">Browser Print (window.print)</option>
                  <option value="LOCAL_BRIDGE">Local ESC/POS Print Bridge (USB / LAN)</option>
                  <option value="WEBUSB">WebUSB (Direct USB, Chrome/Edge)</option>
                  <option value="WEBBLUETOOTH">WebBluetooth (Portable thermal)</option>
                </select>
              </div>
            </div>

            {printer.connectionType === 'LOCAL_BRIDGE' && (
              <div>
                <label className="block text-xs font-medium mb-1">Local bridge endpoint URL</label>
                <input
                  type="url"
                  value={printer.bridgeUrl || ''}
                  onChange={(e) => setPrinter({ ...printer, bridgeUrl: e.target.value })}
                  placeholder="http://127.0.0.1:9100/print"
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
                <p className="mt-1 text-[11px] text-zinc-500">{capabilities.localBridgeHint}</p>
              </div>
            )}

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Paper size</label>
                <select
                  value={printer.paperWidth}
                  onChange={(e) =>
                    setPrinter({ ...printer, paperWidth: e.target.value as ThermalPaperWidth })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                >
                  <option value="58mm">58mm (32 cols)</option>
                  <option value="80mm">80mm (48 cols)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Character encoding</label>
                <select
                  value={printer.encoding}
                  onChange={(e) =>
                    setPrinter({ ...printer, encoding: e.target.value as PrinterEncoding })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                >
                  <option value="UTF-8">UTF-8</option>
                  <option value="CP437">CP437</option>
                  <option value="CP1252">CP1252</option>
                  <option value="PC850">PC850</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Copies</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={printer.copies}
                  onChange={(e) => setPrinter({ ...printer, copies: Number(e.target.value) || 1 })}
                  className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="flex justify-between text-xs font-medium mb-1">
                <span>Print density (ESC/POS)</span>
                <span className="font-mono">{printer.printDensity} / 15</span>
              </label>
              <input
                type="range"
                min={1}
                max={15}
                value={printer.printDensity}
                onChange={(e) =>
                  setPrinter({ ...printer, printDensity: Number(e.target.value) })
                }
                className="w-full accent-orange-600"
              />
            </div>

            <div className="flex flex-wrap gap-5 text-xs pt-1">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={printer.autoPrint}
                  onChange={(e) => setPrinter({ ...printer, autoPrint: e.target.checked })}
                />
                Auto-print invoice on finalize
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={printer.cutPaper}
                  onChange={(e) => setPrinter({ ...printer, cutPaper: e.target.checked })}
                />
                Partial paper cut
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={printer.openCashDrawer}
                  onChange={(e) => setPrinter({ ...printer, openCashDrawer: e.target.checked })}
                />
                Cash drawer pulse
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => void handlePrintInvoice(samplePreviewInvoice, printer.paperWidth)}
                className="h-10 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Test print ({printer.paperWidth})
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save printer config'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="font-display text-sm font-bold">Connection capabilities</h3>
            <ul className="space-y-2.5">
              <li className="flex items-center justify-between py-2 border-b border-zinc-100 dark:border-zinc-800">
                <span>Browser Print (@media print)</span>
                <span className={capabilities.browserPrint ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                  {capabilities.browserPrint ? 'Ready' : 'Unavailable'}
                </span>
              </li>
              <li className="flex items-center justify-between py-2 border-b border-zinc-100 dark:border-zinc-800">
                <span>WebUSB direct ESC/POS</span>
                <span className={capabilities.webUsb ? 'text-emerald-700 font-semibold' : 'text-zinc-500 font-semibold'}>
                  {capabilities.webUsb ? 'Supported (permission needed)' : 'Not in this browser'}
                </span>
              </li>
              <li className="flex items-center justify-between py-2 border-b border-zinc-100 dark:border-zinc-800">
                <span>WebBluetooth thermal</span>
                <span className={capabilities.webBluetooth ? 'text-emerald-700 font-semibold' : 'text-zinc-500 font-semibold'}>
                  {capabilities.webBluetooth ? 'Supported (permission needed)' : 'Not in this browser'}
                </span>
              </li>
              <li className="flex items-center justify-between py-2">
                <span>Local Bridge (USB / LAN)</span>
                <span className="text-blue-600 dark:text-blue-400 font-semibold">Optional agent</span>
              </li>
            </ul>
            <p className="text-[11px] text-zinc-500 pt-1">
              In your browser print dialog, set Margins to <strong>None</strong> and uncheck{' '}
              <strong>Headers and footers</strong> for edge-to-edge thermal rolls.
            </p>
          </div>
        </div>
      )}

      {/* Invoice Preview / Print / PDF Modal */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print">
          <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <p className="font-mono text-sm font-bold truncate">{previewInvoice.invoiceNumber}</p>
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                aria-label="Close receipt preview"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto bg-zinc-100 dark:bg-zinc-950">
              <ThermalReceipt
                invoice={previewInvoice}
                paperWidthOverride={printWidth}
                isReprint={previewInvoice.printCount > 0}
              />
            </div>
            <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <select
                value={printWidth}
                onChange={(e) => setPrintWidth(e.target.value as ThermalPaperWidth)}
                aria-label="Receipt paper width"
                className="h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
              >
                <option value="58mm">58mm</option>
                <option value="80mm">80mm</option>
              </select>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadThermalReceiptPdf(previewInvoice, printWidth, {
                      isReprint: previewInvoice.printCount > 0,
                    })
                  }
                  className="h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => void handlePrintInvoice(previewInvoice, printWidth)}
                  className="h-9 px-3.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {previewInvoice.printCount > 0 ? 'Reprint' : 'Print'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Table Bill Settlement Modal */}
      {activeTableBill && (
        <TableBillModal
          table={activeTableBill}
          restaurantQs={restaurantQs}
          symbol={symbol}
          onClose={() => setActiveTableBill(null)}
          onUpdated={() => {
            void loadBilling();
            void onRefreshParent();
          }}
          onToast={onToast}
        />
      )}

      {/* Controlled Void / Credit Note Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print">
          <form
            onSubmit={handleVoidSubmit}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">
                Void Invoice {voidTarget.invoiceNumber}
              </h3>
              <button type="button" onClick={() => setVoidTarget(null)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-500">
              Finalized invoice numbers are never deleted or reused. Voiding preserves the original snapshot and logs an audit entry.
            </p>
            <textarea
              required
              minLength={3}
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Reason for voiding (e.g. wrong table billed, guest refund)..."
              className="w-full p-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            {!voidTarget.isProforma && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={issueCreditNote}
                  onChange={(e) => setIssueCreditNote(e.target.checked)}
                />
                Issue sequential Credit Note (refund ledger record)
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="h-9 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-lg bg-red-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Processing...' : 'Confirm Void'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Print-Only Portal mounted straight under <body> */}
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
