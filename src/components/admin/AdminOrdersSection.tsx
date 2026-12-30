import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Eye, Receipt, Search, Trash2, X } from 'lucide-react';
import {
  formatCurrency,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  TERMINAL_ORDER_STATUSES,
  UserRole,
  type DiningTable,
  type Order,
} from '../../types/restaurant.ts';
import { formatTimeAgo, OrderStatusText, PaymentStatusText } from '../shared/StatusLabels.tsx';

type StatusTab = 'ACTIVE' | 'COMPLETED' | 'CANCELLED_OR_REJECTED' | 'ARCHIVED' | 'ALL';

interface AdminOrdersSectionProps {
  orders: Order[];
  tables: DiningTable[];
  symbol: string;
  userRole: UserRole;
  busyOrderId: string | null;
  onStatusChange: (order: Order, nextStatus: OrderStatus, reason?: string) => Promise<void>;
  onPaymentChange: (
    order: Order,
    paymentStatus: PaymentStatus,
    paymentMethod?: PaymentMethod,
    confirmReceived?: boolean
  ) => Promise<void>;
  onArchiveToggle: (order: Order, archived: boolean) => Promise<void>;
  onDeleteOrder: (order: Order) => Promise<void>;
  onBulkArchive: (orderIds: string[]) => Promise<void>;
  onOpenBill?: (order: Order) => void;
  onOpenBilling?: () => void;
}

const STATUS_TABS: Array<{ key: StatusTab; label: string }> = [
  { key: 'ACTIVE', label: 'Active' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED_OR_REJECTED', label: 'Cancelled / Rejected' },
  { key: 'ARCHIVED', label: 'Archived' },
  { key: 'ALL', label: 'All' },
];

export function AdminOrdersSection({
  orders,
  tables,
  symbol,
  userRole,
  busyOrderId,
  onStatusChange,
  onPaymentChange,
  onArchiveToggle,
  onDeleteOrder,
  onBulkArchive,
  onOpenBill,
  onOpenBilling,
}: AdminOrdersSectionProps) {
  const [statusTab, setStatusTab] = useState<StatusTab>('ACTIVE');
  const [tableFilter, setTableFilter] = useState<string>('ALL');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const canArchiveOrDelete =
    userRole === UserRole.RESTAURANT_OWNER ||
    userRole === UserRole.RESTAURANT_ADMIN ||
    userRole === UserRole.SUPER_ADMIN;

  const canChangeKitchenStatus = canArchiveOrDelete;

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const isArchived = Boolean(o.archived);
      if (statusTab === 'ARCHIVED') {
        if (!isArchived) return false;
      } else if (statusTab === 'ACTIVE') {
        if (isArchived || TERMINAL_ORDER_STATUSES.includes(o.status)) return false;
      } else if (statusTab === 'COMPLETED') {
        if (isArchived || o.status !== OrderStatus.COMPLETED) return false;
      } else if (statusTab === 'CANCELLED_OR_REJECTED') {
        if (
          isArchived ||
          (o.status !== OrderStatus.CANCELLED && o.status !== OrderStatus.REJECTED)
        ) {
          return false;
        }
      }

      if (tableFilter !== 'ALL' && String(o.tableNumber) !== tableFilter) return false;
      if (paymentMethodFilter !== 'ALL' && (o.paymentMethod || '') !== paymentMethodFilter) {
        return false;
      }
      if (dateFilter && (o.businessDate || o.createdAt.slice(0, 10)) !== dateFilter) {
        return false;
      }
      if (
        q &&
        !o.orderNumber.toLowerCase().includes(q) &&
        !o.tableLabel.toLowerCase().includes(q) &&
        !String(o.tableNumber).includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [orders, statusTab, tableFilter, paymentMethodFilter, dateFilter, searchQuery]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const visibleIds = filteredOrders.map((o) => o.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds(allSelected ? new Set() : new Set(visibleIds));
  };

  const handleBulkArchive = async () => {
    if (!selectedIds.size) return;
    setBulkBusy(true);
    try {
      await onBulkArchive([...selectedIds]);
      setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  };

  const handleMethodSelect = (order: Order, method: PaymentMethod) => {
    // Selecting UPI NEVER auto-marks PAID; it sets PENDING until confirmed by staff.
    const nextStatus =
      order.paymentStatus === PaymentStatus.PAID
        ? PaymentStatus.PAID
        : method === PaymentMethod.UPI
        ? PaymentStatus.PENDING
        : PaymentStatus.PENDING;
    void onPaymentChange(order, nextStatus, method, false);
  };

  const activeDetail = detailOrder
    ? orders.find((o) => o.id === detailOrder.id) || detailOrder
    : null;

  return (
    <div className="space-y-4">
      {/* Status Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-zinc-200/70 dark:bg-zinc-900 p-1 rounded-xl">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setStatusTab(t.key);
                setSelectedIds(new Set());
              }}
              className={`h-8 px-3 rounded-lg text-xs font-semibold transition ${
                statusTab === t.key
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenBilling && (
            <button
              type="button"
              onClick={onOpenBilling}
              className="h-9 px-3.5 rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-orange-100 dark:hover:bg-orange-950/60"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Invoices &amp; Print</span>
            </button>
          )}
          {canArchiveOrDelete && selectedIds.size > 0 && (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkArchive()}
              className="h-9 px-3.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{bulkBusy ? 'Archiving...' : `Archive selected (${selectedIds.size})`}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order # or table..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
          />
        </div>
        <select
          value={tableFilter}
          onChange={(e) => setTableFilter(e.target.value)}
          aria-label="Filter by table"
          className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
        >
          <option value="ALL">All tables</option>
          {tables.map((t) => (
            <option key={t.id} value={String(t.number)}>
              Table {t.number} — {t.label}
            </option>
          ))}
        </select>
        <select
          value={paymentMethodFilter}
          onChange={(e) => setPaymentMethodFilter(e.target.value)}
          aria-label="Filter by payment method"
          className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
        >
          <option value="ALL">All payment methods</option>
          <option value={PaymentMethod.CASH}>Cash</option>
          <option value={PaymentMethod.UPI}>UPI</option>
          <option value={PaymentMethod.ONLINE}>Online</option>
          <option value={PaymentMethod.CARD}>Card</option>
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          aria-label="Filter by date"
          className="h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs"
        />
      </div>

      {/* Orders Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
            <tr>
              {canArchiveOrDelete && (
                <th className="py-3 px-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all orders"
                    checked={
                      filteredOrders.length > 0 &&
                      filteredOrders.every((o) => selectedIds.has(o.id))
                    }
                    onChange={toggleSelectAll}
                  />
                </th>
              )}
              <th className="py-3 px-4 font-medium">Order</th>
              <th className="py-3 px-4 font-medium">Table / Source</th>
              <th className="py-3 px-4 font-medium">Items</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium">Payment</th>
              <th className="py-3 px-4 font-medium text-right">Total</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredOrders.length === 0 ? (
              <tr>
                <td
                  colSpan={canArchiveOrDelete ? 8 : 7}
                  className="py-12 text-center text-xs text-zinc-500"
                >
                  No orders match the current filter.
                </td>
              </tr>
            ) : (
              filteredOrders.map((ord) => {
                const isBusy = busyOrderId === ord.id;
                const isTerminal = TERMINAL_ORDER_STATUSES.includes(ord.status);
                const selectedMethod = ord.paymentMethod || PaymentMethod.CASH;

                return (
                  <tr key={ord.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 align-top">
                    {canArchiveOrDelete && (
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Select order ${ord.orderNumber}`}
                          checked={selectedIds.has(ord.id)}
                          onChange={() => toggleSelect(ord.id)}
                        />
                      </td>
                    )}
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-mono font-semibold tabular-nums">{ord.orderNumber}</p>
                      <p className="text-[11px] text-zinc-500">{formatTimeAgo(ord.createdAt)}</p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium">Table {ord.tableNumber}</p>
                      <p className="text-[11px] text-zinc-500">{ord.source}</p>
                    </td>
                    <td className="py-3 px-4 max-w-[240px] truncate text-zinc-600 dark:text-zinc-300">
                      {ord.items.map((l) => `${l.quantity}× ${l.name}`).join(', ')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <OrderStatusText status={ord.status} />
                      {ord.archived && (
                        <p className="text-[10px] font-medium text-zinc-500 mt-0.5">Archived</p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="space-y-1">
                        <PaymentStatusText
                          status={ord.paymentStatus}
                          method={ord.paymentMethod}
                        />
                        <div className="flex items-center gap-1">
                          <select
                            aria-label={`Payment method for ${ord.orderNumber}`}
                            disabled={isBusy}
                            value={ord.paymentMethod || ''}
                            onChange={(e) => {
                              if (e.target.value) {
                                handleMethodSelect(ord, e.target.value as PaymentMethod);
                              }
                            }}
                            className="h-6 px-1.5 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent text-[11px]"
                          >
                            <option value="">Method</option>
                            <option value={PaymentMethod.CASH}>Cash</option>
                            <option value={PaymentMethod.UPI}>UPI</option>
                            <option value={PaymentMethod.ONLINE}>Online</option>
                            <option value={PaymentMethod.CARD}>Card</option>
                          </select>
                          {ord.paymentStatus !== PaymentStatus.PAID ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onPaymentChange(ord, PaymentStatus.PAID, selectedMethod, true)
                              }
                              className="h-6 px-2 rounded bg-emerald-600 text-white text-[10px] font-semibold disabled:opacity-50"
                            >
                              Mark paid
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onPaymentChange(ord, PaymentStatus.UNPAID, ord.paymentMethod, false)
                              }
                              className="h-6 px-2 rounded border border-zinc-300 dark:border-zinc-700 text-[10px] font-medium disabled:opacity-50"
                            >
                              Mark unpaid
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      {formatCurrency(ord.total, symbol)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap justify-end items-center gap-1.5 max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => setDetailOrder(ord)}
                          title="View order details"
                          className="h-7 px-2 rounded border border-zinc-300 dark:border-zinc-700 text-xs inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>View</span>
                        </button>
                        {onOpenBill &&
                          !ord.archived &&
                          ord.status !== OrderStatus.CANCELLED &&
                          ord.status !== OrderStatus.REJECTED && (
                            <button
                              type="button"
                              onClick={() => onOpenBill(ord)}
                              title="Open table bill / thermal receipt"
                              className="h-7 px-2 rounded bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-orange-700"
                            >
                              <Receipt className="w-3 h-3" />
                              <span>Bill / Print</span>
                            </button>
                          )}

                        {canChangeKitchenStatus && ord.status === OrderStatus.PENDING && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onStatusChange(ord, OrderStatus.ACCEPTED)}
                              className="h-7 px-2 rounded bg-blue-600 text-white text-xs font-medium disabled:opacity-50"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onStatusChange(ord, OrderStatus.REJECTED, 'Rejected by admin')
                              }
                              className="h-7 px-2 rounded bg-red-600 text-white text-xs font-medium disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {canChangeKitchenStatus && ord.status === OrderStatus.ACCEPTED && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onStatusChange(ord, OrderStatus.PREPARING)}
                            className="h-7 px-2 rounded bg-orange-600 text-white text-xs font-medium disabled:opacity-50"
                          >
                            Prepare
                          </button>
                        )}
                        {canChangeKitchenStatus && ord.status === OrderStatus.PREPARING && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onStatusChange(ord, OrderStatus.READY)}
                            className="h-7 px-2 rounded bg-emerald-600 text-white text-xs font-medium disabled:opacity-50"
                          >
                            Ready
                          </button>
                        )}
                        {canChangeKitchenStatus && !isTerminal && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onStatusChange(ord, OrderStatus.COMPLETED)}
                              className="h-7 px-2 rounded border border-zinc-300 dark:border-zinc-700 text-xs font-medium disabled:opacity-50"
                            >
                              Complete
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onStatusChange(ord, OrderStatus.CANCELLED, 'Cancelled by admin')
                              }
                              className="h-7 px-2 rounded border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs font-medium disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </>
                        )}

                        {canArchiveOrDelete && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onArchiveToggle(ord, !ord.archived)}
                              title={ord.archived ? 'Restore order' : 'Archive order'}
                              className="h-7 w-7 rounded border border-zinc-300 dark:border-zinc-700 inline-flex items-center justify-center disabled:opacity-50"
                            >
                              {ord.archived ? (
                                <ArchiveRestore className="w-3.5 h-3.5" />
                              ) : (
                                <Archive className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {!ord.archived && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void onDeleteOrder(ord)}
                                title="Delete / Archive order"
                                className="h-7 w-7 rounded border border-red-300 dark:border-red-800 text-red-600 inline-flex items-center justify-center disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Order Details & Activity Log Modal */}
      {activeDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold font-mono">
                  {activeDetail.orderNumber}
                </h3>
                <p className="text-xs text-zinc-500">
                  Table {activeDetail.tableNumber} ({activeDetail.tableLabel}) · {activeDetail.source} ·{' '}
                  {new Date(activeDetail.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                aria-label="Close order details"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
                <OrderStatusText status={activeDetail.status} />
                <PaymentStatusText
                  status={activeDetail.paymentStatus}
                  method={activeDetail.paymentMethod}
                />
              </div>

              {(activeDetail.rejectedReason || activeDetail.cancelledReason) && (
                <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300">
                  Reason: {activeDetail.rejectedReason || activeDetail.cancelledReason}
                </div>
              )}

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500 mb-2">
                  Items
                </h4>
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {activeDetail.items.map((line, i) => (
                    <li key={i} className="py-2 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">
                          {line.quantity} × {line.name}
                        </p>
                        {line.specialInstructions && (
                          <p className="text-xs text-amber-600 dark:text-amber-400">
                            Note: {line.specialInstructions}
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-xs tabular-nums">
                        {formatCurrency(line.unitPrice * line.quantity, symbol)}
                      </span>
                    </li>
                  ))}
                </ul>
                {activeDetail.specialInstructions && (
                  <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
                    Order note: {activeDetail.specialInstructions}
                  </p>
                )}
              </div>

              <div className="space-y-1 text-xs pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <div className="flex justify-between text-zinc-500">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(activeDetail.subtotal, symbol)}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-500">
                  <span>Tax</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(activeDetail.tax, symbol)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-1.5">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(activeDetail.total, symbol)}
                  </span>
                </div>
                {activeDetail.paymentReference && (
                  <p className="text-[11px] font-mono text-zinc-500 pt-1">
                    Ref: {activeDetail.paymentReference}
                  </p>
                )}
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500 mb-2">
                  Activity timeline
                </h4>
                <ol className="space-y-2 border-l-2 border-zinc-200 dark:border-zinc-800 pl-3.5 text-xs">
                  {(activeDetail.history || []).map((h, i) => (
                    <li key={i} className="space-y-0.5">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {h.status}
                        <span className="font-normal text-zinc-500"> · {h.changedBy}</span>
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {new Date(h.at).toLocaleString()}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
            {onOpenBill &&
              !activeDetail.archived &&
              activeDetail.status !== OrderStatus.CANCELLED &&
              activeDetail.status !== OrderStatus.REJECTED && (
                <div className="px-5 py-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = activeDetail;
                      setDetailOrder(null);
                      onOpenBill(target);
                    }}
                    className="h-9 px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Print Bill / Download PDF</span>
                  </button>
                </div>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
