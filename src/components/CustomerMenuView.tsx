import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Star,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch, makeIdempotencyKey } from '../lib/api.ts';
import { getSocket } from '../lib/socket.ts';
import { publishLiveOrder, subscribeLiveOrders } from '../lib/firestoreLive.ts';
import { subscribeDemoEvents } from '../lib/staticDemoApi.ts';
import { useOnlineStatus } from '../hooks/usePWA.ts';
import {
  formatCurrency,
  OrderSource,
  OrderStatus,
  type MenuItem,
  type Order,
  type PublicMenuPayload,
} from '../types/restaurant.ts';
import { FoodVisual } from './shared/FoodVisual.tsx';
import { formatTimeAgo, OrderStatusText, VegIndicator } from './shared/StatusLabels.tsx';

interface CartLine {
  item: MenuItem;
  quantity: number;
  note: string;
}

interface CustomerMenuViewProps {
  restaurantSlug: string;
  tableToken?: string;
  tableNumber?: number;
  tableLocked?: boolean;
  onNavigate: (path: string) => void;
}

const PROGRESS_STEPS: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.ACCEPTED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
  OrderStatus.SERVED,
];

interface PublicTableOption {
  number: number;
  label: string;
  capacity: number;
  qrToken: string;
}

export function CustomerMenuView({
  restaurantSlug,
  tableToken,
  tableNumber,
  tableLocked = false,
  onNavigate,
}: CustomerMenuViewProps) {
  const isOnline = useOnlineStatus();
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey('qr'));
  const [data, setData] = useState<PublicMenuPayload | null>(null);
  const [availableTables, setAvailableTables] = useState<PublicTableOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<'menu' | 'orders'>('menu');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(false);

  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedTableNumber, setSelectedTableNumber] = useState('');
  const [tableError, setTableError] = useState('');
  const [myOrders, setMyOrders] = useState<Order[]>(() => {
    try {
      const raw = window.sessionStorage.getItem(`rest_os_my_orders_${restaurantSlug}`);
      return raw ? (JSON.parse(raw) as Order[]) : [];
    } catch {
      return [];
    }
  });
  const [orderNote, setOrderNote] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');

  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);

  const persistMyOrders = useCallback(
    (orders: Order[]) => {
      try {
        window.sessionStorage.setItem(`rest_os_my_orders_${restaurantSlug}`, JSON.stringify(orders));
      } catch {
        // ignore sessionStorage errors
      }
    },
    [restaurantSlug]
  );

  const loadMenu = useCallback(async () => {
    try {
      const menuEndpoint =
        typeof tableNumber === 'number' && Number.isInteger(tableNumber)
          ? `/api/public/menu-by-number/${encodeURIComponent(restaurantSlug)}/${tableNumber}`
          : `/api/public/menu/${encodeURIComponent(restaurantSlug)}/${encodeURIComponent(
              tableToken || 'sg_t1_9kF2mQ7pX4vR'
            )}`;
      const [payload, tableRes] = await Promise.all([
        apiFetch<PublicMenuPayload>(menuEndpoint),
        apiFetch<{ tables: PublicTableOption[] }>(
          `/api/public/restaurants/${encodeURIComponent(restaurantSlug)}/tables`
        ),
      ]);
      setData(payload);
      setAvailableTables(tableRes.tables || []);
      if (tableLocked && payload.table) {
        setSelectedTableNumber(String(payload.table.number));
      }
      // Keep only live updates for orders placed in this customer session
      setMyOrders((prev) => {
        if (!prev.length) return prev;
        const freshMap = new Map(payload.activeOrders.map((o) => [o.id, o]));
        const next = prev.map((o) => freshMap.get(o.id) ?? o);
        persistMyOrders(next);
        return next;
      });
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load menu.');
    } finally {
      setLoading(false);
    }
  }, [restaurantSlug, tableToken, tableNumber, tableLocked, persistMyOrders]);

  useEffect(() => {
    setLoading(true);
    void loadMenu();
  }, [loadMenu]);

  // Debounced search
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(searchInput.trim().toLowerCase()), 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Real-time Socket.IO room for this specific table token
  useEffect(() => {
    const socket = getSocket();
    const join = () => {
      socket.emit('join:restaurant', restaurantSlug);
      if (data?.table.qrToken || tableToken) {
        socket.emit('join:table', { restaurantSlug, tableToken: data?.table.qrToken || tableToken });
      }
    };
    join();
    socket.on('connect', join);

    const onOrderStatus = (order: Order) => {
      setMyOrders((prev) => {
        if (!prev.some((o) => o.id === order.id)) return prev;
        const next = prev.map((o) => (o.id === order.id ? order : o));
        persistMyOrders(next);
        return next;
      });
    };
    const onMenuUpdated = () => {
      void loadMenu();
    };

    socket.on('order:status_changed', onOrderStatus);
    socket.on('menu:updated', onMenuUpdated);

    const unsubDemo = subscribeDemoEvents((ev) => {
      if (ev.type === 'order:status_changed') onOrderStatus(ev.payload);
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'restaurant_os_live_v2') void loadMenu();
    };
    window.addEventListener('storage', onStorage);

    const restId = data?.restaurant.id;
    const unsubFirestore = restId
      ? subscribeLiveOrders(restId, (liveOrders) => {
          setMyOrders((prev) => {
            if (!prev.length) return prev;
            const freshMap = new Map(liveOrders.map((o) => [o.id, o]));
            let changed = false;
            const next = prev.map((o) => {
              const live = freshMap.get(o.id);
              if (live && (live.status !== o.status || live.paymentStatus !== o.paymentStatus)) {
                changed = true;
                return { ...o, status: live.status, paymentStatus: live.paymentStatus, updatedAt: live.updatedAt };
              }
              return o;
            });
            if (changed) {
              persistMyOrders(next);
              return next;
            }
            return prev;
          });
        })
      : () => {};

    const poll = window.setInterval(() => {
      if (!socket.connected) void loadMenu();
    }, 5_000);

    return () => {
      socket.off('connect', join);
      socket.off('order:status_changed', onOrderStatus);
      socket.off('menu:updated', onMenuUpdated);
      unsubDemo();
      unsubFirestore();
      window.removeEventListener('storage', onStorage);
      window.clearInterval(poll);
    };
  }, [restaurantSlug, tableToken, loadMenu, persistMyOrders, data?.restaurant.id]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    return data.items.filter((item) => {
      if (selectedCategory !== 'all' && item.categoryId !== selectedCategory) return false;
      if (vegOnly && !item.isVeg) return false;
      if (
        searchQuery &&
        !item.name.toLowerCase().includes(searchQuery) &&
        !item.description.toLowerCase().includes(searchQuery)
      ) {
        return false;
      }
      return true;
    });
  }, [data, selectedCategory, vegOnly, searchQuery]);

  const cartLines = Object.values(cart);
  const cartCount = cartLines.reduce((sum, l) => sum + l.quantity, 0);
  const cartSubtotal = cartLines.reduce((sum, l) => sum + l.item.price * l.quantity, 0);
  const taxRate = data?.restaurant.taxRate ?? 5;
  const cartTax = Math.round(((cartSubtotal * taxRate) / 100) * 100) / 100;
  const cartTotal = Math.round((cartSubtotal + cartTax) * 100) / 100;

  const updateQty = (item: MenuItem, delta: number) => {
    if (!item.available) return;
    idempotencyKeyRef.current = makeIdempotencyKey('qr');
    setCart((prev) => {
      const existing = prev[item.id];
      const nextQty = (existing?.quantity ?? 0) + delta;
      if (nextQty <= 0) {
        const clone = { ...prev };
        delete clone[item.id];
        return clone;
      }
      return {
        ...prev,
        [item.id]: {
          item,
          quantity: Math.min(25, nextQty),
          note: existing?.note ?? '',
        },
      };
    });
  };

  const updateLineNote = (itemId: string, note: string) => {
    setCart((prev) => {
      if (!prev[itemId]) return prev;
      return { ...prev, [itemId]: { ...prev[itemId], note } };
    });
  };

  const selectedTable = availableTables.find((t) => String(t.number) === selectedTableNumber);
  const activeTableToken = selectedTable?.qrToken || data?.table.qrToken || tableToken || '';

  const handlePlaceOrder = async () => {
    if (!data || !cartLines.length || submitting) return;
    if (!selectedTableNumber || !selectedTable) {
      setTableError('Please select your table number to submit your order.');
      setCartOpen(true);
      return;
    }
    if (!isOnline) {
      setToast('You appear offline. Reconnect before placing your order.');
      return;
    }
    setTableError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: Order }>('/api/public/orders', {
        method: 'POST',
        body: JSON.stringify({
          restaurantSlug,
          tableToken: selectedTable.qrToken,
          source: OrderSource.QR,
          idempotencyKey: idempotencyKeyRef.current,
          specialInstructions: orderNote.trim() || undefined,
          customerName: customerName.trim() || undefined,
          customerPhone: customerPhone.trim() || undefined,
          items: cartLines.map((l) => ({
            menuItemId: l.item.id,
            quantity: l.quantity,
            specialInstructions: l.note.trim() || undefined,
          })),
        }),
      });
      // Sync via atomic Firestore transaction so every device gets a unique sequential order number.
      let finalizedOrder = res.order;
      try {
        finalizedOrder = await publishLiveOrder(res.order, restaurantSlug);
      } catch (fsErr) {
        console.warn('Firestore live order publish warning:', fsErr);
      }
      idempotencyKeyRef.current = makeIdempotencyKey('qr');
      setCart({});
      setOrderNote('');
      setCartOpen(false);
      setMyOrders((prev) => {
        if (prev.some((o) => o.id === finalizedOrder.id)) return prev;
        const next = [finalizedOrder, ...prev];
        persistMyOrders(next);
        return next;
      });
      setTab('orders');
      setToast(
        `Order ${finalizedOrder.orderNumber} sent to the kitchen for Table ${finalizedOrder.tableNumber}.`
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Order could not be placed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestBill = async () => {
    try {
      await apiFetch(`/api/public/bill-request/${restaurantSlug}/${activeTableToken}`, {
        method: 'POST',
      });
      setToast('Bill requested. Your waiter has been notified.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to request bill.');
    }
  };

  const handleSubmitFeedback = async () => {
    try {
      await apiFetch('/api/public/feedback', {
        method: 'POST',
        body: JSON.stringify({
          restaurantSlug,
          tableToken: activeTableToken,
          orderId: myOrders[0]?.id,
          rating,
          comment: feedbackComment.trim(),
        }),
      });
      setFeedbackSent(true);
      setFeedbackComment('');
      setTimeout(() => {
        setFeedbackOpen(false);
        setFeedbackSent(false);
      }, 1500);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save feedback.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 max-w-7xl mx-auto px-4 py-8">
        <div className="h-14 w-64 rounded-xl bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-44 rounded-xl bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 text-center">
          <h1 className="font-display text-xl font-bold text-zinc-900 dark:text-zinc-100">
            QR code unavailable
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {error || 'This table link may have expired or been rotated by the restaurant.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium"
          >
            Go home
          </button>
        </div>
      </div>
    );
  }

  const symbol = data.restaurant.currencySymbol;

  return (
    <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 pb-28">
      {/* Compact Sticky Header (<= 15% mobile height) */}
      <header className="sticky top-0 z-30 bg-[#fafaf8]/95 dark:bg-zinc-950/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              aria-label="Back to home"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-zinc-200/70 dark:hover:bg-zinc-800 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {data.restaurant.name}
              </h1>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                {selectedTable
                  ? `Table ${selectedTable.number} · ${selectedTable.label}`
                  : 'Select items, then pick your table number'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 bg-zinc-200/70 dark:bg-zinc-900 p-1 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setTab('menu')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition ${
                tab === 'menu'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Menu
            </button>
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition tabular-nums ${
                tab === 'orders'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Orders ({myOrders.length})
            </button>
          </div>
          </div>
        </div>
      </header>

      {!isOnline && (
        <div className="bg-amber-600 text-white text-xs py-2 px-4 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline — Reconnect to submit orders or request your bill.</span>
        </div>
      )}

      {toast && (
        <div className="fixed top-16 right-4 z-50 bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl text-sm font-medium shadow-lg">
          {toast}
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5">
        {tab === 'menu' ? (
          <>
            {/* Search & Veg filter */}
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search paneer, biryani, pizza, coffee..."
                  className="w-full h-11 pl-10 pr-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <button
                type="button"
                onClick={() => setVegOnly((v) => !v)}
                className={`h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition ${
                  vegOnly
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                <VegIndicator isVeg />
                <span>Veg only</span>
              </button>
            </div>

            {/* Category filter strip */}
            <div className="mt-4 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  selectedCategory === 'all'
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                All ({data.items.length})
              </button>
              {data.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                    selectedCategory === cat.id
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Menu Grid */}
            {filteredItems.length === 0 ? (
              <div className="mt-10 py-14 text-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl">
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  No dishes match your filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    setSearchInput('');
                    setVegOnly(false);
                  }}
                  className="mt-3 text-sm font-medium text-orange-600 dark:text-orange-400 hover:underline"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredItems.map((item) => {
                  const qty = cart[item.id]?.quantity ?? 0;
                  return (
                    <article
                      key={item.id}
                      className={`bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden flex flex-col ${
                        !item.available ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden bg-zinc-100 dark:bg-zinc-800">
                        <FoodVisual name={item.name} imageUrl={item.imageUrl} station={item.station} />
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2 min-w-0">
                              <VegIndicator isVeg={item.isVeg} />
                              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {item.name}
                              </h2>
                            </div>
                            <span className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums shrink-0">
                              {formatCurrency(item.price, symbol)}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                            {item.isBestseller && (
                              <>
                                <span className="font-medium text-orange-600 dark:text-orange-400">
                                  Bestseller
                                </span>
                                <span aria-hidden="true">·</span>
                              </>
                            )}
                            <span className="tabular-nums">{item.prepMinutes} min</span>
                            {!item.available && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-red-600 dark:text-red-400">
                                  Sold out
                                </span>
                              </>
                            )}
                          </div>
                          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed line-clamp-2">
                            {item.description}
                          </p>
                        </div>

                        <div className="flex items-center justify-end">
                          {qty === 0 ? (
                            <button
                              type="button"
                              disabled={!item.available}
                              onClick={() => updateQty(item, 1)}
                              className="min-h-[40px] px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold hover:bg-orange-600 dark:hover:bg-orange-500 dark:hover:text-white disabled:opacity-40 transition"
                            >
                              {item.available ? 'Add' : 'Unavailable'}
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-3 rounded-lg bg-orange-600 text-white px-2 min-h-[40px]">
                              <button
                                type="button"
                                onClick={() => updateQty(item, -1)}
                                aria-label={`Decrease quantity of ${item.name}`}
                                className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-orange-700"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-mono text-sm font-semibold tabular-nums min-w-[1.25rem] text-center">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateQty(item, 1)}
                                aria-label={`Increase quantity of ${item.name}`}
                                className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-orange-700"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Orders Tracking Tab */
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Your table orders
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Live status updates stream automatically as the kitchen prepares each dish.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRequestBill()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Request bill
                </button>
                <button
                  type="button"
                  onClick={() => setFeedbackOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold"
                >
                  <Star className="w-3.5 h-3.5" />
                  Feedback
                </button>
              </div>
            </div>

            {myOrders.length === 0 ? (
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-10 text-center">
                <ClipboardList className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="mt-3 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                  No orders placed yet in this visit
                </p>
                <button
                  type="button"
                  onClick={() => setTab('menu')}
                  className="mt-4 px-5 py-2.5 rounded-lg bg-orange-600 text-white text-sm font-semibold"
                >
                  Browse menu
                </button>
              </div>
            ) : (
              myOrders.map((order) => {
                const currentStep = Math.max(
                  0,
                  PROGRESS_STEPS.indexOf(
                    order.status === OrderStatus.COMPLETED ? OrderStatus.SERVED : order.status
                  )
                );
                return (
                  <article
                    key={order.id}
                    className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5"
                  >
                    <div className="flex items-center justify-between gap-2 pb-4 border-b border-zinc-100 dark:border-zinc-800">
                      <div>
                        <span className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                          {order.orderNumber}
                        </span>
                        <span className="mx-2 text-zinc-300 dark:text-zinc-700">·</span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400">
                          {formatTimeAgo(order.createdAt)}
                        </span>
                      </div>
                      <OrderStatusText status={order.status} />
                    </div>

                    {/* Step Tracker */}
                    <div className="mt-4 grid grid-cols-5 gap-2">
                      {PROGRESS_STEPS.map((st, idx) => {
                        const active = idx <= currentStep;
                        return (
                          <div key={st} className="text-center">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                active
                                  ? 'bg-orange-600 dark:bg-orange-500'
                                  : 'bg-zinc-200 dark:bg-zinc-800'
                              }`}
                            />
                            <p
                              className={`mt-1.5 text-[10px] font-medium capitalize ${
                                active
                                  ? 'text-zinc-900 dark:text-zinc-100'
                                  : 'text-zinc-400 dark:text-zinc-600'
                              }`}
                            >
                              {st.toLowerCase()}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <ul className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800 text-sm">
                      {order.items.map((line, i) => (
                        <li key={`${line.menuItemId}_${i}`} className="py-2 flex items-center justify-between gap-3">
                          <span className="text-zinc-800 dark:text-zinc-200 tabular-nums">
                            {line.quantity} × {line.name}
                          </span>
                          <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                            {formatCurrency(line.unitPrice * line.quantity, symbol)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {order.specialInstructions && (
                      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                        Note: {order.specialInstructions}
                      </p>
                    )}

                    <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-sm font-semibold tabular-nums">
                      <span className="text-zinc-600 dark:text-zinc-400 font-normal">
                        Total (incl. {taxRate}% tax) · {order.paymentStatus === 'PAID' ? 'Paid' : 'Pay at table'}
                      </span>
                      <span className="font-mono text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(order.total, symbol)}
                      </span>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* Compact Sticky Order Bar: One-tap Submit straight to kitchen */}
      {cartCount > 0 && !cartOpen && (
        <div className="fixed bottom-4 inset-x-4 max-w-2xl mx-auto z-40">
          <div className="w-full p-2 pl-4 rounded-2xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xl flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex items-center gap-2.5 text-left min-w-0 flex-1 py-1.5"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span className="text-sm font-semibold tabular-nums truncate">
                {cartCount} {cartCount === 1 ? 'item' : 'items'} · {formatCurrency(cartTotal, symbol)}
              </span>
              <span className="hidden sm:inline text-xs opacity-70">Review</span>
            </button>
            <button
              type="button"
              disabled={submitting || !isOnline}
              onClick={() => void handlePlaceOrder()}
              className="h-11 px-5 rounded-xl bg-orange-600 text-white text-sm font-semibold hover:bg-orange-700 disabled:opacity-50 transition whitespace-nowrap shrink-0"
            >
              {submitting ? 'Sending...' : 'Submit order'}
            </button>
          </div>
        </div>
      )}

      {/* Cart Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full sm:max-w-lg max-h-[88vh] flex flex-col bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Your order
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {selectedTable
                    ? `Table ${selectedTable.number} · ${selectedTable.label}`
                    : 'Choose your table number below (required)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Close cart"
                className="p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {/* Table Number Selector (Locked when opened via table-specific QR code) */}
              <div
                className={`rounded-xl border p-4 ${
                  tableError
                    ? 'border-red-500 bg-red-50 dark:bg-red-950/30'
                    : 'border-orange-200 dark:border-orange-900/50 bg-orange-50/60 dark:bg-orange-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    Table number <span className="text-red-600">*</span>
                  </label>
                  {tableLocked && selectedTable && (
                    <span className="text-[11px] font-semibold text-orange-700 dark:text-orange-300">
                      Detected from QR
                    </span>
                  )}
                </div>
                {tableLocked && selectedTable ? (
                  <p className="mt-2 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Table {selectedTable.number} · {selectedTable.label}
                  </p>
                ) : (
                  <>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                      Required so the waiter &amp; kitchen know where to deliver your order.
                    </p>
                    <div className="mt-3 grid grid-cols-5 gap-2">
                      {availableTables.map((t) => {
                        const active = String(t.number) === selectedTableNumber;
                        return (
                          <button
                            key={t.number}
                            type="button"
                            onClick={() => {
                              setSelectedTableNumber(String(t.number));
                              setTableError('');
                            }}
                            className={`h-10 rounded-lg font-mono text-sm font-bold border transition ${
                              active
                                ? 'bg-orange-600 border-orange-600 text-white shadow-sm'
                                : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:border-orange-400'
                            }`}
                          >
                            {t.number}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                {tableError && (
                  <p className="mt-2 text-xs font-semibold text-red-600 dark:text-red-400">
                    {tableError}
                  </p>
                )}
              </div>

              {cartLines.map(({ item, quantity, note }) => (
                <div key={item.id} className="pb-4 border-b border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <VegIndicator isVeg={item.isVeg} />
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="inline-flex items-center gap-2 border border-zinc-200 dark:border-zinc-700 rounded-lg px-1.5 h-8">
                        <button
                          type="button"
                          onClick={() => updateQty(item, -1)}
                          className="p-1"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-mono text-xs font-semibold tabular-nums">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item, 1)}
                          className="p-1"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums w-14 text-right">
                        {formatCurrency(item.price * quantity, symbol)}
                      </span>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => updateLineNote(item.id, e.target.value)}
                    placeholder="Item note (e.g., less spicy, no onions)"
                    maxLength={200}
                    className="mt-2 w-full h-9 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              ))}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your name (optional)"
                  maxLength={80}
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
                />
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Phone (optional)"
                  maxLength={20}
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
                />
              </div>

              <textarea
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                rows={2}
                maxLength={350}
                placeholder="Kitchen instructions for the whole order..."
                className="w-full p-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
              />

              <div className="space-y-1.5 text-sm tabular-nums pt-2">
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Subtotal</span>
                  <span className="font-mono">{formatCurrency(cartSubtotal, symbol)}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>GST ({taxRate}%)</span>
                  <span className="font-mono">{formatCurrency(cartTax, symbol)}</span>
                </div>
                <div className="flex justify-between font-semibold text-zinc-900 dark:text-zinc-100 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <span>Estimated total</span>
                  <span className="font-mono">{formatCurrency(cartTotal, symbol)}</span>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
              <button
                type="button"
                disabled={submitting || !isOnline}
                onClick={() => void handlePlaceOrder()}
                className="w-full h-12 rounded-xl bg-orange-600 text-white text-sm font-semibold hover:bg-orange-700 disabled:opacity-50 transition"
              >
                {submitting
                  ? 'Sending to kitchen...'
                  : selectedTable
                  ? `Place order · Table ${selectedTable.number} · ${formatCurrency(cartTotal, symbol)}`
                  : `Select table & place order · ${formatCurrency(cartTotal, symbol)}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback Modal */}
      {feedbackOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6">
            {feedbackSent ? (
              <div className="py-6 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <p className="mt-3 font-semibold text-zinc-900 dark:text-zinc-100">
                  Thank you for your feedback!
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
                    Rate your experience
                  </h3>
                  <button type="button" onClick={() => setFeedbackOpen(false)} className="p-1.5">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-4 flex items-center justify-center gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRating(n)}
                      className="p-2"
                    >
                      <Star
                        className={`w-7 h-7 ${
                          n <= rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-zinc-300 dark:text-zinc-700'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  value={feedbackComment}
                  onChange={(e) => setFeedbackComment(e.target.value)}
                  rows={3}
                  placeholder="Share what you loved or how we can improve..."
                  className="mt-4 w-full p-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-sm"
                />
                <button
                  type="button"
                  onClick={() => void handleSubmitFeedback()}
                  className="mt-4 w-full h-11 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold"
                >
                  Submit feedback
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
