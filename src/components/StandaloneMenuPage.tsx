import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Minus, Plus, Search, ShoppingBag, X } from 'lucide-react';
import { apiFetch, makeIdempotencyKey } from '../lib/api.ts';
import { publishLiveOrder, subscribeLiveOrders } from '../lib/firestoreLive.ts';
import {
  formatCurrency,
  OrderSource,
  OrderStatus,
  type MenuItem,
  type Order,
  type PublicMenuPayload,
} from '../types/restaurant.ts';
import { FoodVisual } from './shared/FoodVisual.tsx';
import { OrderStatusText, VegIndicator } from './shared/StatusLabels.tsx';

interface PublicTableOption {
  number: number;
  label: string;
  capacity: number;
  qrToken: string;
}

interface StandaloneMenuPageProps {
  restaurantSlug?: string;
}

const PROGRESS_STEPS: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.ACCEPTED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
  OrderStatus.SERVED,
];

const DEFAULT_TABLE_TOKEN: Record<string, string> = {
  'spice-garden': 'sg_t1_9kF2mQ7pX4vR',
  'bombay-bistro': 'bb_t1_4xK9pM2vR7qN',
};

export function StandaloneMenuPage({ restaurantSlug = 'spice-garden' }: StandaloneMenuPageProps) {
  const defaultToken = DEFAULT_TABLE_TOKEN[restaurantSlug] || 'sg_t1_9kF2mQ7pX4vR';

  const [data, setData] = useState<PublicMenuPayload | null>(null);
  const [tables, setTables] = useState<PublicTableOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [vegOnly, setVegOnly] = useState(false);

  const initialTableParam = useMemo(() => {
    const raw = new URLSearchParams(window.location.search).get('table');
    return raw && /^\d{1,3}$/.test(raw) ? raw : '';
  }, []);
  const tableLocked = Boolean(initialTableParam);
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey('qr'));

  const [cart, setCart] = useState<Record<string, { item: MenuItem; qty: number }>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedTableNumber, setSelectedTableNumber] = useState(initialTableParam);
  const [tableError, setTableError] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [submitError, setSubmitError] = useState('');

  const loadMenu = useCallback(async () => {
    try {
      const [menuRes, tablesRes] = await Promise.all([
        apiFetch<PublicMenuPayload>(
          `/api/public/menu/${encodeURIComponent(restaurantSlug)}/${encodeURIComponent(defaultToken)}`
        ),
        apiFetch<{ tables: PublicTableOption[] }>(
          `/api/public/restaurants/${encodeURIComponent(restaurantSlug)}/tables`
        ),
      ]);
      setData(menuRes);
      setTables(tablesRes.tables || []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load menu.');
    } finally {
      setLoading(false);
    }
  }, [restaurantSlug, defaultToken]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  // Keep the customer's just-placed order status updated live from the Kitchen Display
  useEffect(() => {
    if (!data?.restaurant.id || !placedOrder?.id) return;
    const unsub = subscribeLiveOrders(data.restaurant.id, (liveOrders) => {
      const fresh = liveOrders.find((o) => o.id === placedOrder.id);
      if (fresh) {
        setPlacedOrder((prev) =>
          prev && (prev.status !== fresh.status || prev.paymentStatus !== fresh.paymentStatus)
            ? { ...prev, status: fresh.status, paymentStatus: fresh.paymentStatus, updatedAt: fresh.updatedAt }
            : prev
        );
      }
    });
    return () => unsub();
  }, [data?.restaurant.id, placedOrder?.id]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = searchInput.trim().toLowerCase();
    return data.items.filter((item) => {
      if (selectedCategory !== 'all' && item.categoryId !== selectedCategory) return false;
      if (vegOnly && !item.isVeg) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data, selectedCategory, vegOnly, searchInput]);

  const cartLines = Object.values(cart);
  const cartCount = cartLines.reduce((sum, l) => sum + l.qty, 0);
  const cartSubtotal = cartLines.reduce((sum, l) => sum + l.item.price * l.qty, 0);
  const taxRate = data?.restaurant.taxRate ?? 5;
  const cartTax = Math.round(((cartSubtotal * taxRate) / 100) * 100) / 100;
  const cartTotal = Math.round((cartSubtotal + cartTax) * 100) / 100;
  const chosenTable = tables.find((t) => String(t.number) === selectedTableNumber);
  const symbol = data?.restaurant.currencySymbol ?? '₹';

  const updateQty = (item: MenuItem, delta: number) => {
    if (!item.available) return;
    idempotencyKeyRef.current = makeIdempotencyKey('qr');
    setCart((prev) => {
      const nextQty = (prev[item.id]?.qty ?? 0) + delta;
      if (nextQty <= 0) {
        const clone = { ...prev };
        delete clone[item.id];
        return clone;
      }
      return { ...prev, [item.id]: { item, qty: Math.min(25, nextQty) } };
    });
  };

  const handleOrder = async () => {
    if (!data || !cartLines.length || submitting) return;
    if (!chosenTable) {
      setTableError('Please select your table number.');
      setCheckoutOpen(true);
      return;
    }
    setTableError('');
    setSubmitError('');
    setSubmitting(true);

    try {
      const res = await apiFetch<{ order: Order }>('/api/public/orders', {
        method: 'POST',
        body: JSON.stringify({
          restaurantSlug,
          tableToken: chosenTable.qrToken,
          source: OrderSource.QR,
          idempotencyKey: idempotencyKeyRef.current,
          specialInstructions: note.trim() || undefined,
          items: cartLines.map((l) => ({
            menuItemId: l.item.id,
            quantity: l.qty,
          })),
        }),
      });
      // Publish via atomic Firestore transaction so every device gets a unique sequential order number.
      const finalizedOrder = await publishLiveOrder(res.order, restaurantSlug);
      idempotencyKeyRef.current = makeIdempotencyKey('qr');

      setPlacedOrder(finalizedOrder);
      setCart({});
      setNote('');
      setCheckoutOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not send order. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafaf8] max-w-3xl mx-auto px-4 py-8">
        <div className="h-10 w-44 rounded-lg bg-zinc-200 animate-pulse" />
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-48 rounded-2xl bg-zinc-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#fafaf8] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white border border-zinc-200 rounded-2xl p-6 text-center">
          <h1 className="font-display text-lg font-bold text-zinc-900">Menu unavailable</h1>
          <p className="mt-2 text-sm text-zinc-600">{error || 'Please try scanning again.'}</p>
          <button
            type="button"
            onClick={() => void loadMenu()}
            className="mt-5 px-5 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Order Confirmation Screen (zero distractions, live kitchen status)
  if (placedOrder) {
    const currentStep = Math.max(
      0,
      PROGRESS_STEPS.indexOf(
        placedOrder.status === OrderStatus.COMPLETED ? OrderStatus.SERVED : placedOrder.status
      )
    );

    return (
      <div className="min-h-screen bg-[#fafaf8] text-zinc-900 flex flex-col">
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-zinc-200">
          <div className="max-w-xl mx-auto px-4 h-14 flex items-center justify-between">
            <h1 className="font-display text-base font-bold">{data.restaurant.name}</h1>
            <span className="font-mono text-xs font-semibold text-orange-600">
              Table {placedOrder.tableNumber}
            </span>
          </div>
        </header>

        <main className="max-w-xl w-full mx-auto px-4 py-8 space-y-5 flex-1">
          <div className="bg-white border border-zinc-200 rounded-2xl p-6 text-center">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            <h2 className="mt-3 font-display text-2xl font-bold text-zinc-900">
              Order sent to kitchen
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              Order <span className="font-mono font-bold text-zinc-900">{placedOrder.orderNumber}</span>{' '}
              for <span className="font-bold text-zinc-900">Table {placedOrder.tableNumber}</span>
            </p>

            <div className="mt-5 flex justify-center">
              <OrderStatusText status={placedOrder.status} />
            </div>

            <div className="mt-5 grid grid-cols-5 gap-2">
              {PROGRESS_STEPS.map((st, idx) => (
                <div key={st} className="text-center">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      idx <= currentStep ? 'bg-orange-600' : 'bg-zinc-200'
                    }`}
                  />
                  <p
                    className={`mt-1.5 text-[10px] font-medium capitalize ${
                      idx <= currentStep ? 'text-zinc-900' : 'text-zinc-400'
                    }`}
                  >
                    {st.toLowerCase()}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-zinc-200 rounded-2xl p-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Items ordered</h3>
            <ul className="mt-3 divide-y divide-zinc-100 text-sm">
              {placedOrder.items.map((line, i) => (
                <li key={`${line.menuItemId}_${i}`} className="py-2.5 flex justify-between gap-3">
                  <span className="font-medium text-zinc-800">
                    {line.quantity} × {line.name}
                  </span>
                  <span className="font-mono text-zinc-600 tabular-nums">
                    {formatCurrency(line.unitPrice * line.quantity, symbol)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3 pt-3 border-t border-zinc-100 flex justify-between font-bold text-sm">
              <span>Total (incl. {taxRate}% GST)</span>
              <span className="font-mono tabular-nums">{formatCurrency(placedOrder.total, symbol)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPlacedOrder(null)}
            className="w-full h-12 rounded-xl bg-zinc-900 text-white text-sm font-semibold hover:bg-orange-600 transition"
          >
            Order more items
          </button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fafaf8] text-zinc-900 pb-28">
      {/* Minimal Menu-Only Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-zinc-200">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight truncate">
              {data.restaurant.name}
            </h1>
            <p className="text-[11px] text-zinc-500 truncate">
              {chosenTable ? `Table ${chosenTable.number} selected` : 'Select items & table number'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition ${
              vegOnly
                ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                : 'bg-white border-zinc-200 text-zinc-700'
            }`}
          >
            <VegIndicator isVeg />
            <span>Veg</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-4">
        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search menu..."
            className="w-full h-11 pl-10 pr-4 rounded-xl bg-white border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        {/* Category Tabs */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`h-9 px-4 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
              selectedCategory === 'all'
                ? 'bg-zinc-900 text-white'
                : 'bg-white border border-zinc-200 text-zinc-700'
            }`}
          >
            All
          </button>
          {data.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`h-9 px-4 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                selectedCategory === cat.id
                  ? 'bg-zinc-900 text-white'
                  : 'bg-white border border-zinc-200 text-zinc-700'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Menu Items */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const qty = cart[item.id]?.qty ?? 0;
            return (
              <article
                key={item.id}
                className={`bg-white border border-zinc-200 rounded-2xl overflow-hidden flex flex-col ${
                  !item.available ? 'opacity-60' : ''
                }`}
              >
                <div className="aspect-[16/10] w-full overflow-hidden bg-zinc-100">
                  <FoodVisual name={item.name} imageUrl={item.imageUrl} station={item.station} />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <VegIndicator isVeg={item.isVeg} />
                        <h2 className="font-display text-sm font-bold text-zinc-900 truncate">
                          {item.name}
                        </h2>
                      </div>
                      <span className="font-mono text-sm font-bold text-zinc-900 tabular-nums shrink-0">
                        {formatCurrency(item.price, symbol)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-500 line-clamp-2 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="flex justify-end">
                    {qty === 0 ? (
                      <button
                        type="button"
                        disabled={!item.available}
                        onClick={() => updateQty(item, 1)}
                        className="h-9 px-5 rounded-lg bg-zinc-900 text-white text-xs font-semibold hover:bg-orange-600 disabled:opacity-40 transition"
                      >
                        {item.available ? 'Add' : 'Sold out'}
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-2 rounded-lg bg-orange-600 text-white px-1.5 h-9">
                        <button
                          type="button"
                          onClick={() => updateQty(item, -1)}
                          aria-label={`Remove one ${item.name}`}
                          className="w-7 h-7 flex items-center justify-center rounded hover:bg-orange-700"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-sm font-bold min-w-[1.25rem] text-center tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item, 1)}
                          aria-label={`Add one ${item.name}`}
                          className="w-7 h-7 flex items-center justify-center rounded hover:bg-orange-700"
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
      </main>

      {/* Bottom Sticky Order Bar */}
      {cartCount > 0 && !checkoutOpen && (
        <div className="fixed bottom-4 inset-x-4 max-w-xl mx-auto z-40">
          <button
            type="button"
            onClick={() => setCheckoutOpen(true)}
            className="w-full h-14 px-5 rounded-2xl bg-orange-600 text-white shadow-xl flex items-center justify-between hover:bg-orange-700 transition"
          >
            <span className="flex items-center gap-2.5 text-sm font-bold tabular-nums">
              <ShoppingBag className="w-4 h-4" />
              {cartCount} {cartCount === 1 ? 'item' : 'items'} · {formatCurrency(cartTotal, symbol)}
            </span>
            <span className="text-sm font-bold">
              {chosenTable ? `Order · T${chosenTable.number}` : 'Select table & order'}
            </span>
          </button>
        </div>
      )}

      {/* Checkout Sheet: Mandatory Table Number + One-Tap Order Button */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full sm:max-w-md max-h-[88vh] flex flex-col bg-white rounded-t-3xl sm:rounded-2xl border border-zinc-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-zinc-900">Confirm your order</h2>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                aria-label="Close"
                className="p-2 rounded-lg hover:bg-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Table Number Picker (locked when opened via table-specific QR URL) */}
              <div
                className={`rounded-xl border p-4 ${
                  tableError ? 'border-red-500 bg-red-50' : 'border-orange-200 bg-orange-50/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-zinc-900">
                    {tableLocked ? 'Table number' : 'Select table number'}{' '}
                    <span className="text-red-600">*</span>
                  </label>
                  {tableLocked && chosenTable && (
                    <span className="text-[11px] font-semibold text-orange-700">Detected from QR</span>
                  )}
                </div>
                {tableLocked && chosenTable ? (
                  <p className="mt-2 font-mono text-sm font-bold text-zinc-900">
                    Table {chosenTable.number} · {chosenTable.label}
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-5 gap-2">
                    {tables.map((t) => {
                      const active = String(t.number) === selectedTableNumber;
                      return (
                        <button
                          key={t.number}
                          type="button"
                          onClick={() => {
                            setSelectedTableNumber(String(t.number));
                            setTableError('');
                          }}
                          className={`h-11 rounded-lg font-mono text-sm font-bold border transition ${
                            active
                              ? 'bg-orange-600 border-orange-600 text-white shadow-sm'
                              : 'bg-white border-zinc-200 text-zinc-900 hover:border-orange-400'
                          }`}
                        >
                          {t.number}
                        </button>
                      );
                    })}
                  </div>
                )}
                {tableError && (
                  <p className="mt-2 text-xs font-semibold text-red-600">{tableError}</p>
                )}
              </div>

              {/* Selected Items */}
              <div className="divide-y divide-zinc-100">
                {cartLines.map(({ item, qty }) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <VegIndicator isVeg={item.isVeg} />
                      <span className="text-sm font-medium text-zinc-900 truncate">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="inline-flex items-center gap-1.5 border border-zinc-200 rounded-lg px-1 h-8">
                        <button type="button" onClick={() => updateQty(item, -1)} className="p-1">
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-mono text-xs font-bold tabular-nums">{qty}</span>
                        <button type="button" onClick={() => updateQty(item, 1)} className="p-1">
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums w-12 text-right">
                        {formatCurrency(item.price * qty, symbol)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="Any cooking instructions? (optional)"
                className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] border border-zinc-200 text-xs"
              />

              <div className="pt-2 border-t border-zinc-100 flex justify-between text-sm font-bold">
                <span>Total (incl. {taxRate}% GST)</span>
                <span className="font-mono tabular-nums">{formatCurrency(cartTotal, symbol)}</span>
              </div>

              {submitError && (
                <p className="text-xs font-semibold text-red-600">{submitError}</p>
              )}
            </div>

            <div className="p-4 border-t border-zinc-200 bg-white">
              <button
                type="button"
                disabled={submitting || !chosenTable}
                onClick={() => void handleOrder()}
                className="w-full h-12 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-700 disabled:opacity-45 transition"
              >
                {submitting
                  ? 'Sending to kitchen...'
                  : chosenTable
                  ? `Order · Table ${chosenTable.number} · ${formatCurrency(cartTotal, symbol)}`
                  : 'Select a table number above'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
