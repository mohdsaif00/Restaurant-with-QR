import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  Grid2x2,
  LogOut,
  Minus,
  Plus,
  Receipt,
  Search,
  Send,
  UtensilsCrossed,
} from 'lucide-react';
import { apiFetch, makeIdempotencyKey, setSession } from '../lib/api.ts';
import {
  fetchLiveOrders,
  publishLiveOrder,
  subscribeLiveOrders,
  updateLiveOrderStatus,
} from '../lib/firestoreLive.ts';
import { getSocket } from '../lib/socket.ts';
import {
  formatCurrency,
  OrderSource,
  OrderStatus,
  UserRole,
  type AuthSession,
  type DiningTable,
  type MenuCategory,
  type MenuItem,
  type Order,
  type Restaurant,
} from '../types/restaurant.ts';
import { TableBillModal } from './billing/TableBillModal.tsx';
import {
  formatTimeAgo,
  OrderStatusText,
  TableStatusText,
  VegIndicator,
} from './shared/StatusLabels.tsx';

interface OpsBootstrap {
  restaurant: Restaurant;
  categories: MenuCategory[];
  items: MenuItem[];
  tables: DiningTable[];
  orders: Order[];
}

interface WaiterViewProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
}

export function WaiterView({ session, onNavigate }: WaiterViewProps) {
  const [data, setData] = useState<OpsBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'tables' | 'menu' | 'orders'>('tables');
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, { item: MenuItem; qty: number }>>({});
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [billingTable, setBillingTable] = useState<DiningTable | null>(null);
  const [toast, setToast] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [res, liveOrders] = await Promise.all([
        apiFetch<OpsBootstrap>('/api/ops/bootstrap'),
        fetchLiveOrders(session.user.restaurantId).catch(() => [] as Order[]),
      ]);
      const merged = new Map<string, Order>();
      for (const o of res.orders) merged.set(o.id, o);
      for (const o of liveOrders) merged.set(o.id, o);
      res.orders = [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setData(res);
      setSelectedTableId((prev) => prev || res.tables[0]?.id || '');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to load floor data.');
    } finally {
      setLoading(false);
    }
  }, [session.user.restaurantId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const slug = session.user.restaurantSlug;
    const socket = getSocket();
    const join = () => socket.emit('join:restaurant', slug);
    join();
    socket.on('connect', join);

    const onOrderCreated = (order: Order) => {
      setData((prev) => {
        if (!prev || prev.orders.some((o) => o.id === order.id)) return prev;
        return { ...prev, orders: [order, ...prev.orders] };
      });
    };
    const onOrderUpdated = (order: Order) => {
      setData((prev) =>
        prev
          ? { ...prev, orders: prev.orders.map((o) => (o.id === order.id ? order : o)) }
          : prev
      );
    };
    const onTableUpdated = (table: DiningTable) => {
      setData((prev) =>
        prev
          ? { ...prev, tables: prev.tables.map((t) => (t.id === table.id ? table : t)) }
          : prev
      );
    };

    socket.on('order:created', onOrderCreated);
    socket.on('order:status_changed', onOrderUpdated);
    socket.on('table:updated', onTableUpdated);

    const unsubFirestore = subscribeLiveOrders(session.user.restaurantId, (liveOrders) => {
      setData((prev) => {
        if (!prev) return prev;
        const merged = new Map<string, Order>();
        for (const o of prev.orders) merged.set(o.id, o);
        for (const o of liveOrders) merged.set(o.id, o);
        return {
          ...prev,
          orders: [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        };
      });
    });

    return () => {
      socket.off('connect', join);
      socket.off('order:created', onOrderCreated);
      socket.off('order:status_changed', onOrderUpdated);
      socket.off('table:updated', onTableUpdated);
      unsubFirestore();
    };
  }, [session.user.restaurantSlug, session.user.restaurantId]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const visibleTables = useMemo(() => {
    if (!data) return [];
    const assigned = session.user.assignedTableNumbers;
    if (session.user.role === UserRole.WAITER && assigned.length > 0) {
      return data.tables.filter((t) => assigned.includes(t.number));
    }
    return data.tables;
  }, [data, session.user]);

  const selectedTable = data?.tables.find((t) => t.id === selectedTableId);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.items.filter((i) => {
      if (!i.available) return false;
      if (selectedCat !== 'all' && i.categoryId !== selectedCat) return false;
      if (q && !i.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, selectedCat, search]);

  const cartLines = Object.values(cart);
  const cartCount = cartLines.reduce((s, l) => s + l.qty, 0);
  const cartSubtotal = cartLines.reduce((s, l) => s + l.item.price * l.qty, 0);

  const adjustCart = (item: MenuItem, delta: number) => {
    setCart((prev) => {
      const next = (prev[item.id]?.qty ?? 0) + delta;
      if (next <= 0) {
        const clone = { ...prev };
        delete clone[item.id];
        return clone;
      }
      return { ...prev, [item.id]: { item, qty: next } };
    });
  };

  const submitWaiterOrder = async () => {
    if (!data || !selectedTable || cartLines.length === 0) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: Order }>('/api/ops/orders', {
        method: 'POST',
        body: JSON.stringify({
          restaurantSlug: data.restaurant.slug,
          tableToken: selectedTable.qrToken,
          source: OrderSource.WAITER,
          idempotencyKey: makeIdempotencyKey('waiter'),
          specialInstructions: note.trim() || undefined,
          items: cartLines.map((l) => ({
            menuItemId: l.item.id,
            quantity: l.qty,
          })),
        }),
      });
      let finalizedOrder = res.order;
      try {
        finalizedOrder = await publishLiveOrder(res.order, data.restaurant.slug);
      } catch {
        // fallback already saved locally/server
      }
      setCart({});
      setNote('');
      setData((prev) =>
        prev && !prev.orders.some((o) => o.id === finalizedOrder.id)
          ? { ...prev, orders: [finalizedOrder, ...prev.orders] }
          : prev
      );
      setTab('orders');
      setToast(`Order ${finalizedOrder.orderNumber} sent to kitchen for ${selectedTable.label}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to submit order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestBill = async (tableId: string) => {
    try {
      await apiFetch(`/api/ops/tables/${tableId}/request-bill`, { method: 'POST' });
      setToast('Bill request flagged at admin desk.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to request bill.');
    }
  };

  const handleMarkServed = async (order: Order) => {
    let cloudUpdated = false;
    let cloudErr: Error | null = null;
    try {
      const res = await updateLiveOrderStatus(order.restaurantId, order.id, OrderStatus.SERVED, {
        actorName: session.user.name,
        existingHistory: order.history,
      });
      cloudUpdated = res.updated;
    } catch (err) {
      cloudErr = err instanceof Error ? err : new Error('Cloud sync update failed.');
    }

    let apiUpdated = false;
    let apiErr: Error | null = null;
    try {
      await apiFetch(`/api/ops/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: OrderStatus.SERVED, orderSnapshot: order }),
      });
      apiUpdated = true;
    } catch (err) {
      apiErr = err instanceof Error ? err : new Error('Status update failed.');
    }

    if (!cloudUpdated && !apiUpdated) {
      setToast(cloudErr?.message || apiErr?.message || 'Status update failed.');
      return;
    }

    setData((prev) =>
      prev
        ? {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === order.id ? { ...o, status: OrderStatus.SERVED, updatedAt: new Date().toISOString() } : o
            ),
          }
        : prev
    );
    setToast(`Order ${order.orderNumber} marked as served.`);
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setSession(null);
    onNavigate('/login');
  };

  if (loading || !data) {
    return (
      <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 flex items-center justify-center p-6 text-sm text-zinc-500">
        Loading waiter console...
      </div>
    );
  }

  const symbol = data.restaurant.currencySymbol;

  return (
    <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 pb-20">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-zinc-900/95 backdrop-blur border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
              Waiter · {data.restaurant.name}
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {session.user.name}
              {selectedTable ? ` · Selected: ${selectedTable.label}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/kitchen')}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Kitchen
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign out"
              className="p-2 rounded-lg text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed top-16 right-4 z-50 bg-zinc-900 text-white px-4 py-2.5 rounded-xl text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 pt-5">
        {tab === 'tables' && (
          <div>
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Assigned tables
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Tap a table to start building an order or request a bill.
            </p>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              {visibleTables.map((t) => {
                const isSelected = t.id === selectedTableId;
                const openOrders = data.orders.filter(
                  (o) =>
                    o.tableId === t.id &&
                    !o.archived &&
                    o.status !== OrderStatus.COMPLETED &&
                    o.status !== OrderStatus.CANCELLED &&
                    o.status !== OrderStatus.REJECTED
                ).length;

                return (
                  <div
                    key={t.id}
                    className={`rounded-2xl border p-4 bg-white dark:bg-zinc-900 transition ${
                      isSelected
                        ? 'border-orange-500 ring-1 ring-orange-500/30'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTableId(t.id);
                        setTab('menu');
                      }}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-zinc-500 tabular-nums">
                          #{t.number}
                        </span>
                        <TableStatusText status={t.status} />
                      </div>
                      <p className="mt-2 font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                        {t.label}
                      </p>
                      <p className="mt-1 text-xs text-zinc-500 tabular-nums">
                        {t.capacity} seats · {openOrders} active
                      </p>
                    </button>
                    {openOrders > 0 && (
                      <div className="mt-3 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setBillingTable(t)}
                          className="flex-1 h-9 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center justify-center gap-1 hover:opacity-90"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          Bill
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRequestBill(t.id)}
                          title="Notify admin desk"
                          className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800"
                        >
                          Flag
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'menu' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search dishes..."
                    className="w-full h-11 pl-9 pr-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm"
                  />
                </div>
                <select
                  value={selectedTableId}
                  onChange={(e) => setSelectedTableId(e.target.value)}
                  className="h-11 px-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm font-medium"
                >
                  {visibleTables.map((t) => (
                    <option key={t.id} value={t.id}>
                      Table {t.number} — {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-3 flex gap-2 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCat('all')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                    selectedCat === 'all'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  All
                </button>
                {data.categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCat(c.id)}
                    className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                      selectedCat === c.id
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              <div className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                {filteredItems.map((item) => {
                  const qty = cart[item.id]?.qty ?? 0;
                  return (
                    <div key={item.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <VegIndicator isVeg={item.isVeg} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {item.name}
                          </p>
                          <p className="text-xs text-zinc-500 font-mono tabular-nums">
                            {formatCurrency(item.price, symbol)}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0">
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => adjustCart(item, 1)}
                            className="h-9 px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold"
                          >
                            Add
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-2.5 bg-orange-600 text-white rounded-lg px-1.5 h-9">
                            <button type="button" onClick={() => adjustCart(item, -1)} className="p-1">
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-mono text-xs font-semibold tabular-nums">{qty}</span>
                            <button type="button" onClick={() => adjustCart(item, 1)} className="p-1">
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4">
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sticky top-20">
                <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Order ticket ({cartCount})
                </h3>
                <p className="text-xs text-zinc-500">
                  {selectedTable ? `For ${selectedTable.label} (#${selectedTable.number})` : 'Select a table'}
                </p>

                {cartLines.length === 0 ? (
                  <p className="py-8 text-center text-xs text-zinc-500">
                    Tap items from the menu to build this ticket.
                  </p>
                ) : (
                  <>
                    <ul className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800 text-sm">
                      {cartLines.map(({ item, qty }) => (
                        <li key={item.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="truncate tabular-nums">
                            {qty} × {item.name}
                          </span>
                          <span className="font-mono text-xs tabular-nums">
                            {formatCurrency(item.price * qty, symbol)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      rows={2}
                      placeholder="Special instructions..."
                      className="mt-3 w-full p-2.5 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
                    />
                    <div className="mt-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 flex justify-between text-sm font-semibold tabular-nums">
                      <span>Subtotal</span>
                      <span className="font-mono">{formatCurrency(cartSubtotal, symbol)}</span>
                    </div>
                    <button
                      type="button"
                      disabled={submitting || !selectedTable}
                      onClick={() => void submitWaiterOrder()}
                      className="mt-4 w-full h-11 rounded-xl bg-orange-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-orange-700 disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" />
                      {submitting ? 'Submitting...' : 'Send to kitchen'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Active &amp; recent orders
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.orders
                .filter(
                  (o) =>
                    !o.archived &&
                    o.status !== OrderStatus.CANCELLED &&
                    o.status !== OrderStatus.REJECTED
                )
                .slice(0, 20)
                .map((order) => (
                  <article
                    key={order.id}
                    className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5"
                  >
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
                      <div>
                        <span className="font-mono text-sm font-semibold tabular-nums">
                          {order.orderNumber}
                        </span>
                        <span className="mx-2 text-zinc-300 dark:text-zinc-700">·</span>
                        <span className="text-xs text-zinc-500">
                          Table {order.tableNumber} · {order.source} · {formatTimeAgo(order.createdAt)}
                        </span>
                      </div>
                      <OrderStatusText status={order.status} />
                    </div>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {order.items.map((line, i) => (
                        <li key={i} className="flex justify-between tabular-nums">
                          <span>
                            {line.quantity} × {line.name}
                          </span>
                          <span className="font-mono text-xs text-zinc-500">
                            {formatCurrency(line.unitPrice * line.quantity, symbol)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold tabular-nums">
                        {formatCurrency(order.total, symbol)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const matched = data.tables.find((t) => t.id === order.tableId) || {
                              id: order.tableId,
                              restaurantId: order.restaurantId,
                              number: order.tableNumber,
                              label: order.tableLabel,
                              capacity: 4,
                              status: 'OCCUPIED',
                              qrToken: '',
                              activeOrderCount: 1,
                            };
                            setBillingTable(matched as DiningTable);
                          }}
                          className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          Bill / Print
                        </button>
                        {order.status === OrderStatus.READY && (
                          <button
                            type="button"
                            onClick={() => void handleMarkServed(order)}
                            className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                          >
                            Mark served
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
            </div>
          </div>
        )}
      </main>

      {/* Fixed Bottom Navigation for Mobile Thumb Zone */}
      <nav className="fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-zinc-900/95 backdrop-blur border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-3">
        {[
          { key: 'tables' as const, label: 'Tables', icon: Grid2x2 },
          { key: 'menu' as const, label: cartCount ? `Order (${cartCount})` : 'Menu', icon: UtensilsCrossed },
          { key: 'orders' as const, label: 'Orders', icon: ClipboardList },
        ].map((nav) => {
          const Icon = nav.icon;
          const active = tab === nav.key;
          return (
            <button
              key={nav.key}
              type="button"
              onClick={() => setTab(nav.key)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                active
                  ? 'text-orange-600 dark:text-orange-400'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{nav.label}</span>
            </button>
          );
        })}
      </nav>

      {billingTable && (
        <TableBillModal
          table={billingTable}
          symbol={symbol}
          onClose={() => setBillingTable(null)}
          onUpdated={() => void loadData()}
          onToast={setToast}
        />
      )}
    </div>
  );
}
