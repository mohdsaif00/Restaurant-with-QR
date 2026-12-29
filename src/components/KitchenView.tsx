import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, LogOut, Volume2, VolumeX } from 'lucide-react';
import { apiFetch, setSession } from '../lib/api.ts';
import { fetchLiveOrders, subscribeLiveOrders, updateLiveOrderStatus } from '../lib/firestoreLive.ts';
import { getSocket } from '../lib/socket.ts';
import { playKitchenChime } from '../lib/sound.ts';
import { subscribeDemoEvents } from '../lib/staticDemoApi.ts';
import {
  formatCurrency,
  KitchenStation,
  OrderStatus,
  UserRole,
  type AuthSession,
  type Order,
  type Restaurant,
} from '../types/restaurant.ts';
import { formatTimeAgo, PaymentStatusText } from './shared/StatusLabels.tsx';

interface KitchenViewProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
}

const COLUMNS: Array<{
  status: OrderStatus;
  title: string;
  actionLabel?: string;
  nextStatus?: OrderStatus;
  accent: string;
}> = [
  {
    status: OrderStatus.PENDING,
    title: 'New orders',
    actionLabel: 'Accept order',
    nextStatus: OrderStatus.ACCEPTED,
    accent: 'bg-amber-500',
  },
  {
    status: OrderStatus.ACCEPTED,
    title: 'Accepted',
    actionLabel: 'Start preparing',
    nextStatus: OrderStatus.PREPARING,
    accent: 'bg-blue-500',
  },
  {
    status: OrderStatus.PREPARING,
    title: 'Preparing',
    actionLabel: 'Mark ready',
    nextStatus: OrderStatus.READY,
    accent: 'bg-orange-500',
  },
  {
    status: OrderStatus.READY,
    title: 'Ready',
    actionLabel: 'Mark completed',
    nextStatus: OrderStatus.COMPLETED,
    accent: 'bg-emerald-500',
  },
];

const STATIONS: Array<'ALL' | KitchenStation> = [
  'ALL',
  KitchenStation.TANDOOR,
  KitchenStation.MAIN,
  KitchenStation.CHINESE,
  KitchenStation.PIZZA,
  KitchenStation.BEVERAGE,
  KitchenStation.DESSERT,
];

export function KitchenView({ session, onNavigate }: KitchenViewProps) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [stationFilter, setStationFilter] = useState<'ALL' | KitchenStation>('ALL');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [connected, setConnected] = useState(false);
  const [alertBanner, setAlertBanner] = useState('');
  const [alertTone, setAlertTone] = useState<'info' | 'error'>('info');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [cloudSynced, setCloudSynced] = useState(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Map<string, OrderStatus>>(new Map());

  const showBanner = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setAlertTone(tone);
    setAlertBanner(message);
    window.setTimeout(() => {
      setAlertBanner((curr) => (curr === message ? '' : curr));
    }, 4500);
  }, []);

  const mergeOrdersList = useCallback((base: Order[], incoming: Order[]): Order[] => {
    const merged = new Map<string, Order>();
    for (const o of base) merged.set(o.id, o);
    for (const o of incoming) {
      const pendingStatus = inFlightRef.current.get(o.id);
      merged.set(o.id, pendingStatus ? { ...o, status: pendingStatus } : o);
    }
    return [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, []);

  const loadOrders = useCallback(async () => {
    const [bootRes, liveRes] = await Promise.allSettled([
      apiFetch<{ restaurant: Restaurant; orders: Order[] }>('/api/ops/bootstrap'),
      fetchLiveOrders(session.user.restaurantId),
    ]);
    const apiOrders = bootRes.status === 'fulfilled' ? bootRes.value.orders : [];
    if (bootRes.status === 'fulfilled') setRestaurant(bootRes.value.restaurant);
    const liveOrders = liveRes.status === 'fulfilled' ? liveRes.value : [];
    const list = mergeOrdersList(apiOrders, liveOrders);
    for (const o of list) seenIdsRef.current.add(o.id);
    if (bootRes.status === 'fulfilled' || liveRes.status === 'fulfilled') {
      setOrders((prev) => mergeOrdersList(prev, list));
    }
  }, [session.user.restaurantId, mergeOrdersList]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    const slug = session.user.restaurantSlug;
    const restaurantId = session.user.restaurantId;
    const socket = getSocket();

    const handleConnect = () => {
      setConnected(true);
      socket.emit('join:kitchen', slug);
    };
    const handleDisconnect = () => setConnected(false);

    if (socket.connected) handleConnect();
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);

    const onOrderCreated = (order: Order) => {
      setOrders((prev) => {
        if (prev.some((o) => o.id === order.id)) return prev;
        if (soundEnabled) playKitchenChime();
        setAlertBanner(`New ${order.source} order ${order.orderNumber} — Table ${order.tableNumber}`);
        window.setTimeout(() => setAlertBanner(''), 5000);
        seenIdsRef.current.add(order.id);
        return [order, ...prev];
      });
    };

    const onOrderStatus = (order: Order) => {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
    };

    socket.on('order:created', onOrderCreated);
    socket.on('order:status_changed', onOrderStatus);

    const unsubDemo = subscribeDemoEvents((ev) => {
      if (ev.type === 'order:created') onOrderCreated(ev.payload);
      if (ev.type === 'order:status_changed') onOrderStatus(ev.payload);
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'restaurant_os_live_v2') void loadOrders();
    };
    window.addEventListener('storage', onStorage);

    // Real-time Firestore listener so orders placed on any phone appear instantly
    const unsubFirestore = subscribeLiveOrders(restaurantId, (liveOrders, { isInitial }) => {
      setCloudSynced(true);
      if (!isInitial) {
        const brandNew = liveOrders.find(
          (o) => !seenIdsRef.current.has(o.id) && o.status === OrderStatus.PENDING
        );
        if (brandNew) {
          if (soundEnabled) playKitchenChime();
          showBanner(
            `New ${brandNew.source} order ${brandNew.orderNumber} — Table ${brandNew.tableNumber}`,
            'info'
          );
        }
      }
      for (const o of liveOrders) seenIdsRef.current.add(o.id);
      setOrders((prev) => mergeOrdersList(prev, liveOrders));
    });

    const poll = window.setInterval(() => {
      if (!socket.connected) void loadOrders();
    }, 8_000);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('order:created', onOrderCreated);
      socket.off('order:status_changed', onOrderStatus);
      unsubDemo();
      unsubFirestore();
      window.removeEventListener('storage', onStorage);
      window.clearInterval(poll);
    };
  }, [session.user.restaurantSlug, session.user.restaurantId, soundEnabled, loadOrders, mergeOrdersList, showBanner]);

  const advanceOrder = async (order: Order, nextStatus: OrderStatus, reason?: string) => {
    const prevStatus = order.status;
    setBusyOrderId(order.id);
    inFlightRef.current.set(order.id, nextStatus);
    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id ? { ...o, status: nextStatus, updatedAt: new Date().toISOString() } : o
      )
    );

    let cloudUpdated = false;
    let cloudError: Error | null = null;
    try {
      const res = await updateLiveOrderStatus(order.restaurantId, order.id, nextStatus, {
        reason,
        actorName: session.user.name,
        existingHistory: order.history,
      });
      cloudUpdated = res.updated;
    } catch (err) {
      cloudError = err instanceof Error ? err : new Error('Cloud sync update failed.');
    }

    let apiUpdated = false;
    let apiError: Error | null = null;
    try {
      if (nextStatus === OrderStatus.REJECTED) {
        await apiFetch<{ order: Order }>(`/api/ops/orders/${order.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason, orderSnapshot: order }),
        });
      } else {
        await apiFetch<{ order: Order }>(`/api/ops/orders/${order.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus, reason, orderSnapshot: order }),
        });
      }
      apiUpdated = true;
    } catch (err) {
      apiError = err instanceof Error ? err : new Error('Status update failed.');
    }

    inFlightRef.current.delete(order.id);
    setBusyOrderId(null);

    if (!cloudUpdated && !apiUpdated) {
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: prevStatus } : o))
      );
      showBanner(
        cloudError?.message || apiError?.message || 'Unable to update order status. Please retry.',
        'error'
      );
    }
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.archived) return false;
      if (stationFilter === 'ALL') return true;
      return o.items.some((item) => item.station === stationFilter);
    });
  }, [orders, stationFilter]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setSession(null);
    onNavigate('/login');
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      <header className="border-b border-zinc-800 bg-zinc-900/95 sticky top-0 z-30">
        <div className="px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight truncate">
              Kitchen Display · {restaurant?.name || 'Spice Garden'}
            </h1>
            <p className="text-xs text-zinc-400 flex items-center gap-2">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  cloudSynced || connected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span>
                {cloudSynced || connected ? 'Live sync connected' : 'Connecting to live queue...'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{session.user.name}</span>
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="h-10 px-3.5 rounded-lg border border-zinc-700 text-xs font-medium inline-flex items-center gap-2 hover:bg-zinc-800"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-orange-400" /> : <VolumeX className="w-4 h-4 text-zinc-500" />}
              <span className="hidden sm:inline">{soundEnabled ? 'Sound on' : 'Muted'}</span>
            </button>
            {(session.user.role === UserRole.RESTAURANT_OWNER ||
              session.user.role === UserRole.RESTAURANT_ADMIN ||
              session.user.role === UserRole.SUPER_ADMIN) && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="h-10 px-3.5 rounded-lg border border-zinc-700 text-xs font-medium hover:bg-zinc-800"
              >
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign out"
              className="h-10 w-10 rounded-lg border border-zinc-700 flex items-center justify-center hover:bg-zinc-800"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Station Filter Tabs */}
        <div className="px-4 sm:px-6 pb-3 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {STATIONS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStationFilter(st)}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                stationFilter === st
                  ? 'bg-orange-600 text-white'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              {st === 'ALL' ? 'All stations' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </header>

      {alertBanner && (
        <div
          role={alertTone === 'error' ? 'alert' : 'status'}
          className={`px-6 py-2.5 text-sm font-semibold flex items-center gap-2 text-white ${
            alertTone === 'error' ? 'bg-red-600' : 'bg-orange-600'
          }`}
        >
          <Bell className="w-4 h-4 shrink-0" />
          <span>{alertBanner}</span>
        </div>
      )}

      {/* 4-Column KDS Board */}
      <main className="flex-1 p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {COLUMNS.map((col) => {
          const colOrders = filteredOrders
            .filter((o) => o.status === col.status)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

          return (
            <section
              key={col.status}
              className="bg-zinc-900 border border-zinc-800 rounded-2xl flex flex-col max-h-[calc(100vh-190px)]"
            >
              <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className={`w-2.5 h-2.5 rounded-sm ${col.accent}`} />
                  <h2 className="font-display text-sm font-bold text-zinc-100">{col.title}</h2>
                </div>
                <span className="font-mono text-xs text-zinc-400 tabular-nums">
                  {colOrders.length}
                </span>
              </div>

              <div className="p-3 space-y-3 overflow-y-auto">
                {colOrders.length === 0 ? (
                  <p className="py-10 text-center text-xs text-zinc-500">No tickets</p>
                ) : (
                  colOrders.map((order) => (
                    <article
                      key={order.id}
                      className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-base font-bold text-white tabular-nums">
                              {order.orderNumber}
                            </span>
                            <span className="text-[11px] font-medium text-zinc-400">
                              {order.source}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                            Table {order.tableNumber} ({order.tableLabel}) · {formatTimeAgo(order.createdAt)}
                          </p>
                        </div>
                      </div>

                      <ul className="space-y-2 border-y border-zinc-800/80 py-3">
                        {order.items
                          .filter((it) => stationFilter === 'ALL' || it.station === stationFilter)
                          .map((line, i) => (
                            <li key={i} className="text-sm">
                              <div className="flex items-start gap-2">
                                <span className="font-mono font-bold text-orange-400 tabular-nums shrink-0">
                                  {line.quantity}×
                                </span>
                                <span className="text-zinc-100 font-medium">{line.name}</span>
                              </div>
                              {line.specialInstructions && (
                                <p className="ml-6 mt-0.5 text-xs text-amber-300">
                                  Note: {line.specialInstructions}
                                </p>
                              )}
                            </li>
                          ))}
                      </ul>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <PaymentStatusText status={order.paymentStatus} method={order.paymentMethod} />
                        </div>
                        <span className="font-mono font-bold text-zinc-200 tabular-nums shrink-0">
                          {formatCurrency(order.total, restaurant?.currencySymbol || '₹')}
                        </span>
                      </div>

                      {order.specialInstructions && (
                        <p className="text-xs text-amber-200 bg-amber-950/50 border border-amber-900/60 rounded-lg px-2.5 py-2">
                          Order note: {order.specialInstructions}
                        </p>
                      )}

                      {col.nextStatus && col.actionLabel && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => void advanceOrder(order, col.nextStatus!)}
                            className="flex-1 h-11 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-bold hover:bg-orange-500 hover:text-white disabled:opacity-50 transition"
                          >
                            {busyOrderId === order.id ? 'Updating...' : col.actionLabel}
                          </button>
                          {col.status === OrderStatus.PENDING && (
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={() => void advanceOrder(order, OrderStatus.REJECTED, 'Rejected by kitchen')}
                              className="h-11 px-3.5 rounded-lg border border-red-800/80 text-red-400 text-xs font-semibold hover:bg-red-950/60 disabled:opacity-50 transition"
                            >
                              Reject
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
}
