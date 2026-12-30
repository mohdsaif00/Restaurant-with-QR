import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Building2,
  ClipboardList,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  Plus,
  Receipt,
  Settings,
  Sun,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiFetch, makeIdempotencyKey, setSession } from '../lib/api.ts';
import {
  archiveLiveOrder,
  fetchLiveOrders,
  subscribeLiveOrders,
  updateLiveOrderPayment,
  updateLiveOrderStatus,
} from '../lib/firestoreLive.ts';
import { getSocket } from '../lib/socket.ts';
import {
  formatCurrency,
  KitchenStation,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  UserRole,
  type AnalyticsSummary,
  type AuditLogEntry,
  type AuthSession,
  type CustomerRecord,
  type DiningTable,
  type FeedbackEntry,
  type MenuCategory,
  type MenuItem,
  type Order,
  type Payment,
  type Restaurant,
  type StaffMember,
} from '../types/restaurant.ts';
import { AdminOrdersSection } from './admin/AdminOrdersSection.tsx';
import { AdminOverviewSection } from './admin/AdminOverviewSection.tsx';
import { AdminTablesQRSection } from './admin/AdminTablesQRSection.tsx';
import { BillingDashboardSection } from './billing/BillingDashboardSection.tsx';
import { TableBillModal } from './billing/TableBillModal.tsx';
import { PWAInstallButton } from './shared/PWAInstallButton.tsx';
import { formatTimeAgo, VegIndicator } from './shared/StatusLabels.tsx';

type AdminSection =
  | 'dashboard'
  | 'orders'
  | 'billing'
  | 'menu'
  | 'categories'
  | 'tables'
  | 'staff'
  | 'customers'
  | 'payments'
  | 'analytics'
  | 'settings'
  | 'tenants';

interface AdminOverviewPayload {
  restaurant: Restaurant;
  restaurants: Restaurant[];
  analytics: AnalyticsSummary;
  categories: MenuCategory[];
  items: MenuItem[];
  tables: DiningTable[];
  orders: Order[];
  payments: Payment[];
  staff: StaffMember[];
  customers: CustomerRecord[];
  feedback: FeedbackEntry[];
  auditLogs: AuditLogEntry[];
}

interface AdminDashboardProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function AdminDashboard({
  session,
  onNavigate,
  isDark,
  onToggleTheme,
}: AdminDashboardProps) {
  const isSuperAdmin = session.user.role === UserRole.SUPER_ADMIN;
  const isCashier = session.user.role === UserRole.CASHIER;
  const readBillingTabFromUrl = (): 'invoices' | 'tables' | 'settings' | 'printer' => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('tab');
    if (t === 'tables' || t === 'settings' || t === 'printer') return t;
    return 'invoices';
  };
  const [section, setSection] = useState<AdminSection>(() => {
    if (window.location.pathname.startsWith('/admin/billing')) return 'billing';
    return session.user.role === UserRole.CASHIER ? 'orders' : 'dashboard';
  });
  const [billingInitialTab, setBillingInitialTab] = useState<'invoices' | 'tables' | 'settings' | 'printer'>(
    () => readBillingTabFromUrl()
  );
  const [billModalTable, setBillModalTable] = useState<DiningTable | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeRestaurantId, setActiveRestaurantId] = useState(session.user.restaurantId);
  const [data, setData] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');

  // Menu form state
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState('199');
  const [itemCatId, setItemCatId] = useState('');
  const [itemVeg, setItemVeg] = useState(true);
  const [itemBestseller, setItemBestseller] = useState(false);
  const [itemAvailable, setItemAvailable] = useState(true);
  const [itemPrep, setItemPrep] = useState('15');
  const [itemStation, setItemStation] = useState<KitchenStation>(KitchenStation.MAIN);

  // Category form state
  const [catName, setCatName] = useState('');

  // Staff form state
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<UserRole>(UserRole.WAITER);
  const [staffTables, setStaffTables] = useState('1,2,3');

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState<Partial<Restaurant>>({});

  // Super Admin tenant form state
  const [tenantName, setTenantName] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [tenantLocation, setTenantLocation] = useState('');
  const [tenantPlan, setTenantPlan] = useState<'STARTER' | 'GROWTH' | 'ENTERPRISE'>('GROWTH');

  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const selectSection = useCallback((next: AdminSection) => {
    setSection(next);
    setMobileNavOpen(false);
    const targetPath = next === 'billing' ? '/admin/billing' : '/admin';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname.startsWith('/admin/billing')) {
        setSection('billing');
        setBillingInitialTab(readBillingTabFromUrl());
      } else if (window.location.pathname.startsWith('/admin')) {
        setSection((prev) => (prev === 'billing' ? (isCashier ? 'orders' : 'dashboard') : prev));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isCashier]);

  useEffect(() => {
    if (isCashier && section !== 'orders' && section !== 'billing' && section !== 'payments') {
      setSection('orders');
    }
  }, [isCashier, section]);

  const loadOverview = useCallback(async () => {
    try {
      const qs = isSuperAdmin ? `?restaurantId=${encodeURIComponent(activeRestaurantId)}` : '';
      const [res, liveOrders] = await Promise.all([
        apiFetch<AdminOverviewPayload>(`/api/admin/overview${qs}`),
        fetchLiveOrders(activeRestaurantId).catch(() => [] as Order[]),
      ]);
      const merged = new Map<string, Order>();
      for (const o of res.orders) merged.set(o.id, o);
      for (const o of liveOrders) merged.set(o.id, o);
      const mergedOrders = [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.orders = mergedOrders;

      // Recompute headline KPIs excluding archived, cancelled, and rejected orders.
      const validOrders = mergedOrders.filter(
        (o) =>
          !o.archived &&
          o.status !== OrderStatus.CANCELLED &&
          o.status !== OrderStatus.REJECTED
      );
      const liveRevenue = Math.round(validOrders.reduce((s, o) => s + o.total, 0) * 100) / 100;
      res.analytics = {
        ...res.analytics,
        todaysOrders: validOrders.length,
        pendingOrders: validOrders.filter((o) =>
          [OrderStatus.PENDING, OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY].includes(
            o.status
          )
        ).length,
        completedOrders: validOrders.filter((o) => o.status === OrderStatus.COMPLETED).length,
        totalRevenue: Math.max(res.analytics.totalRevenue, liveRevenue),
        averageOrderValue:
          validOrders.length > 0 ? Math.round((liveRevenue / validOrders.length) * 100) / 100 : 0,
      };

      setData(res);
      setSettingsDraft(res.restaurant);
      if (!itemCatId && res.categories[0]) setItemCatId(res.categories[0].id);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [activeRestaurantId, isSuperAdmin, itemCatId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!data?.restaurant.slug) return;
    const socket = getSocket();
    const join = () => socket.emit('join:restaurant', data.restaurant.slug);
    join();
    socket.on('connect', join);
    const refresh = () => void loadOverview();
    socket.on('order:created', refresh);
    socket.on('order:status_changed', refresh);
    socket.on('table:updated', refresh);
    socket.on('bill:requested', (ev: { tableLabel: string }) => {
      setToast(`Bill requested at ${ev.tableLabel}.`);
      void loadOverview();
    });
    const unsubFirestore = subscribeLiveOrders(activeRestaurantId, (liveOrders) => {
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
      socket.off('order:created', refresh);
      socket.off('order:status_changed', refresh);
      socket.off('table:updated', refresh);
      socket.off('bill:requested');
      unsubFirestore();
    };
  }, [data?.restaurant.slug, activeRestaurantId, loadOverview]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const qs = isSuperAdmin ? `?restaurantId=${encodeURIComponent(activeRestaurantId)}` : '';

  const openNewItemModal = () => {
    setEditingItemId(null);
    setItemName('');
    setItemDesc('');
    setItemPrice('199');
    setItemCatId(data?.categories[0]?.id || '');
    setItemVeg(true);
    setItemBestseller(false);
    setItemAvailable(true);
    setItemPrep('15');
    setItemStation(KitchenStation.MAIN);
    setItemFormOpen(true);
  };

  const openEditItem = (item: MenuItem) => {
    setEditingItemId(item.id);
    setItemName(item.name);
    setItemDesc(item.description);
    setItemPrice(String(item.price));
    setItemCatId(item.categoryId);
    setItemVeg(item.isVeg);
    setItemBestseller(item.isBestseller);
    setItemAvailable(item.available);
    setItemPrep(String(item.prepMinutes));
    setItemStation(item.station);
    setItemFormOpen(true);
  };

  const saveMenuItem = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        categoryId: itemCatId,
        name: itemName.trim(),
        description: itemDesc.trim(),
        price: Number(itemPrice),
        isVeg: itemVeg,
        isBestseller: itemBestseller,
        available: itemAvailable,
        prepMinutes: Number(itemPrep) || 15,
        station: itemStation,
      };
      if (editingItemId) {
        await apiFetch(`/api/admin/menu-items/${editingItemId}${qs}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setToast('Menu item updated.');
      } else {
        await apiFetch(`/api/admin/menu-items${qs}`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setToast('Menu item published to customer QR menus.');
      }
      setItemFormOpen(false);
      await loadOverview();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to save menu item.');
    }
  };

  const toggleItemAvailability = async (item: MenuItem) => {
    try {
      await apiFetch(`/api/admin/menu-items/${item.id}${qs}`, {
        method: 'PUT',
        body: JSON.stringify({
          categoryId: item.categoryId,
          name: item.name,
          description: item.description,
          price: item.price,
          isVeg: item.isVeg,
          isBestseller: item.isBestseller,
          available: !item.available,
          prepMinutes: item.prepMinutes,
          station: item.station,
          imageUrl: item.imageUrl,
        }),
      });
      await loadOverview();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to toggle availability.');
    }
  };

  const deleteItem = async (itemId: string) => {
    try {
      await apiFetch(`/api/admin/menu-items/${itemId}${qs}`, { method: 'DELETE' });
      await loadOverview();
      setToast('Menu item removed.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to remove item.');
    }
  };

  const addCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await apiFetch(`/api/admin/categories${qs}`, {
        method: 'POST',
        body: JSON.stringify({
          name: catName.trim(),
          sortOrder: (data?.categories.length ?? 0) + 1,
          active: true,
        }),
      });
      setCatName('');
      await loadOverview();
      setToast('Category created.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to add category.');
    }
  };

  const removeCategory = async (catId: string) => {
    try {
      await apiFetch(`/api/admin/categories/${catId}${qs}`, { method: 'DELETE' });
      await loadOverview();
      setToast('Category removed.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Cannot delete category.');
    }
  };

  const updateOrder = async (order: Order, status: OrderStatus, reason?: string) => {
    setBusyOrderId(order.id);
    let cloudUpdated = false;
    let cloudErr: Error | null = null;
    try {
      const res = await updateLiveOrderStatus(order.restaurantId, order.id, status, {
        reason,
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
      if (status === OrderStatus.REJECTED) {
        await apiFetch(`/api/ops/orders/${order.id}/reject${qs}`, {
          method: 'POST',
          body: JSON.stringify({ reason, orderSnapshot: order }),
        });
      } else if (status === OrderStatus.CANCELLED) {
        await apiFetch(`/api/ops/orders/${order.id}/cancel${qs}`, {
          method: 'POST',
          body: JSON.stringify({ reason, orderSnapshot: order }),
        });
      } else {
        await apiFetch(`/api/ops/orders/${order.id}/status${qs}`, {
          method: 'PATCH',
          body: JSON.stringify({ status, reason, orderSnapshot: order }),
        });
      }
      apiUpdated = true;
    } catch (err) {
      apiErr = err instanceof Error ? err : new Error('Status update failed.');
    }

    setBusyOrderId(null);
    if (!cloudUpdated && !apiUpdated) {
      setToast(cloudErr?.message || apiErr?.message || 'Status update failed.');
      return;
    }

    setData((prev) =>
      prev
        ? {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === order.id ? { ...o, status, updatedAt: new Date().toISOString() } : o
            ),
          }
        : prev
    );
    await loadOverview();
    setToast(`Order ${order.orderNumber} moved to ${status}.`);
  };

  const updateOrderPaymentState = async (
    order: Order,
    paymentStatus: PaymentStatus,
    paymentMethod?: PaymentMethod,
    confirmReceived = false
  ) => {
    setBusyOrderId(order.id);
    const effectiveStatus =
      paymentStatus === PaymentStatus.PAID &&
      paymentMethod === PaymentMethod.UPI &&
      !confirmReceived
        ? PaymentStatus.PENDING
        : paymentStatus;

    let cloudUpdated = false;
    let cloudErr: Error | null = null;
    try {
      const res = await updateLiveOrderPayment(
        order.restaurantId,
        order.id,
        effectiveStatus,
        {
          paymentMethod,
          actorName: session.user.name,
          existingStatus: order.status,
          existingHistory: order.history,
        }
      );
      cloudUpdated = res.updated;
    } catch (err) {
      cloudErr = err instanceof Error ? err : new Error('Cloud payment sync failed.');
    }

    let apiUpdated = false;
    let apiErr: Error | null = null;
    try {
      await apiFetch(`/api/ops/orders/${order.id}/payment${qs}`, {
        method: 'PATCH',
        body: JSON.stringify({
          paymentStatus,
          paymentMethod,
          confirmReceived,
          idempotencyKey: makeIdempotencyKey('pay'),
          orderSnapshot: order,
        }),
      });
      apiUpdated = true;
    } catch (err) {
      apiErr = err instanceof Error ? err : new Error('Payment update failed.');
    }

    setBusyOrderId(null);
    if (!cloudUpdated && !apiUpdated) {
      setToast(cloudErr?.message || apiErr?.message || 'Payment update failed.');
      return;
    }

    setData((prev) =>
      prev
        ? {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === order.id
                ? {
                    ...o,
                    paymentStatus: effectiveStatus,
                    paymentMethod: paymentMethod ?? o.paymentMethod,
                    updatedAt: new Date().toISOString(),
                  }
                : o
            ),
          }
        : prev
    );
    await loadOverview();
    setToast(
      `Payment for ${order.orderNumber} set to ${effectiveStatus}${
        paymentMethod ? ` (${paymentMethod})` : ''
      }.`
    );
  };

  const toggleArchiveOrder = async (order: Order, archived: boolean) => {
    setBusyOrderId(order.id);
    let cloudUpdated = false;
    let cloudErr: Error | null = null;
    try {
      const res = await archiveLiveOrder(order.restaurantId, order.id, archived, {
        actorName: session.user.name,
        existingHistory: order.history,
      });
      cloudUpdated = res.updated;
    } catch (err) {
      cloudErr = err instanceof Error ? err : new Error('Cloud archive failed.');
    }

    let apiUpdated = false;
    let apiErr: Error | null = null;
    try {
      await apiFetch(`/api/ops/orders/${order.id}/archive${qs}`, {
        method: 'POST',
        body: JSON.stringify({ archived, orderSnapshot: order }),
      });
      apiUpdated = true;
    } catch (err) {
      apiErr = err instanceof Error ? err : new Error('Archive update failed.');
    }

    setBusyOrderId(null);
    if (!cloudUpdated && !apiUpdated) {
      setToast(cloudErr?.message || apiErr?.message || 'Unable to archive order.');
      return;
    }

    await loadOverview();
    setToast(`Order ${order.orderNumber} ${archived ? 'archived' : 'restored'}.`);
  };

  const handleDeleteOrder = async (order: Order) => {
    setBusyOrderId(order.id);
    try {
      await archiveLiveOrder(order.restaurantId, order.id, true, {
        actorName: session.user.name,
        existingHistory: order.history,
      }).catch(() => undefined);
      await apiFetch(`/api/admin/orders/${order.id}${qs}`, { method: 'DELETE' }).catch(
        () => undefined
      );
      await loadOverview();
      setToast(
        order.status === OrderStatus.COMPLETED || order.paymentStatus === PaymentStatus.PAID
          ? `Order ${order.orderNumber} archived for audit history.`
          : `Order ${order.orderNumber} moved to archive.`
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to delete order.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleBulkArchive = async (orderIds: string[]) => {
    const targets = (data?.orders || []).filter((o) => orderIds.includes(o.id));
    await Promise.allSettled(
      targets.map((ord) =>
        archiveLiveOrder(ord.restaurantId, ord.id, true, {
          actorName: session.user.name,
          existingHistory: ord.history,
        })
      )
    );
    await apiFetch(`/api/admin/orders/bulk-archive${qs}`, {
      method: 'POST',
      body: JSON.stringify({ orderIds }),
    }).catch(() => undefined);
    await loadOverview();
    setToast(`Archived ${orderIds.length} orders.`);
  };

  const addStaff = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const assigned = staffTables
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      await apiFetch(`/api/admin/staff${qs}`, {
        method: 'POST',
        body: JSON.stringify({
          name: staffName.trim(),
          email: staffEmail.trim(),
          role: staffRole,
          assignedTableNumbers: assigned,
          active: true,
        }),
      });
      setStaffName('');
      setStaffEmail('');
      await loadOverview();
      setToast('Employee account added.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to add employee.');
    }
  };

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/admin/settings${qs}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: settingsDraft.name,
          tagline: settingsDraft.tagline,
          location: settingsDraft.location,
          phone: settingsDraft.phone,
          email: settingsDraft.email,
          address: settingsDraft.address,
          openHours: settingsDraft.openHours,
          taxRate: Number(settingsDraft.taxRate),
          currency: settingsDraft.currency,
          currencySymbol: settingsDraft.currencySymbol,
          allowGuestOrdering: Boolean(settingsDraft.allowGuestOrdering),
        }),
      });
      await loadOverview();
      setToast('Restaurant settings saved.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/superadmin/restaurants', {
        method: 'POST',
        body: JSON.stringify({
          name: tenantName.trim(),
          slug: tenantSlug.trim().toLowerCase(),
          location: tenantLocation.trim(),
          plan: tenantPlan,
          taxRate: 5,
        }),
      });
      setTenantName('');
      setTenantSlug('');
      setTenantLocation('');
      await loadOverview();
      setToast('New restaurant tenant created.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to create restaurant.');
    }
  };

  const toggleTenant = async (rest: Restaurant) => {
    try {
      await apiFetch(`/api/superadmin/restaurants/${rest.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: rest.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
        }),
      });
      await loadOverview();
      setToast(`${rest.name} updated.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to update tenant.');
    }
  };

  const handleResetDemo = async () => {
    try {
      await apiFetch('/api/admin/reset-demo', { method: 'POST' });
      await loadOverview();
      setToast('Demo data restored to defaults.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Reset unavailable.');
    }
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

  const navItems: Array<{ key: AdminSection; label: string; icon: typeof LayoutDashboard }> = isCashier
    ? [
        { key: 'orders', label: 'Orders', icon: ClipboardList },
        { key: 'billing', label: 'Billing', icon: Receipt },
        { key: 'payments', label: 'Payments', icon: CreditCard },
      ]
    : [
        { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { key: 'orders', label: 'Orders', icon: ClipboardList },
        { key: 'billing', label: 'Billing', icon: Receipt },
        { key: 'menu', label: 'Menu', icon: UtensilsCrossed },
        { key: 'categories', label: 'Categories', icon: FolderKanban },
        { key: 'tables', label: 'Tables', icon: LayoutGrid },
        { key: 'staff', label: 'Staff', icon: Users },
        { key: 'customers', label: 'Customers', icon: Users },
        { key: 'payments', label: 'Payments', icon: CreditCard },
        { key: 'analytics', label: 'Analytics', icon: BarChart3 },
        { key: 'settings', label: 'Settings', icon: Settings },
        ...(isSuperAdmin ? [{ key: 'tenants' as const, label: 'Tenants', icon: Building2 }] : []),
      ];

  if (loading || !data) {
    return (
      <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 flex items-center justify-center text-sm text-zinc-500">
        Loading dashboard...
      </div>
    );
  }

  const symbol = data.restaurant.currencySymbol;

  return (
    <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 flex flex-col transition-transform lg:translate-x-0 lg:static ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="font-display text-base font-bold tracking-tight"
          >
            Restaurant OS
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isSuperAdmin && (
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Active tenant
            </label>
            <select
              value={activeRestaurantId}
              onChange={(e) => setActiveRestaurantId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              {data.restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.plan})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((n) => {
            const Icon = n.icon;
            const active = section === n.key;
            return (
              <button
                key={n.key}
                type="button"
                onClick={() => selectSection(n.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  active
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{n.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="text-xs">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {session.user.name}
            </p>
            <p className="text-zinc-500 truncate">{session.user.role.replace('_', ' ')}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/kitchen')}
              className="flex-1 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Kitchen
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/waiter')}
              className="flex-1 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Waiter
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white/95 dark:bg-zinc-900/95 backdrop-blur border-b border-zinc-200 dark:border-zinc-800 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100 capitalize truncate">
                {section === 'tables' ? 'Tables' : section === 'billing' ? 'Billing & POS' : section}
              </h1>
              <p className="text-xs text-zinc-500 truncate">{data.restaurant.name} · {data.restaurant.location}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {section !== 'billing' && (
              <button
                type="button"
                onClick={() => selectSection('billing')}
                className="h-9 px-3 rounded-lg bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-orange-700"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Billing &amp; Print</span>
                <span className="sm:hidden">Print</span>
              </button>
            )}
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign out"
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {toast && (
          <div className="fixed bottom-5 right-5 z-50 bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl text-sm font-medium shadow-lg">
            {toast}
          </div>
        )}

        <main className="p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {(section === 'dashboard' || section === 'analytics') && (
            <AdminOverviewSection analytics={data.analytics} symbol={symbol} />
          )}

          {section === 'orders' && (
            <AdminOrdersSection
              orders={data.orders}
              tables={data.tables}
              symbol={symbol}
              userRole={session.user.role}
              busyOrderId={busyOrderId}
              onStatusChange={updateOrder}
              onPaymentChange={updateOrderPaymentState}
              onArchiveToggle={toggleArchiveOrder}
              onDeleteOrder={handleDeleteOrder}
              onBulkArchive={handleBulkArchive}
              onOpenBilling={() => selectSection('billing')}
              onOpenBill={(ord) => {
                const matched = data.tables.find((t) => t.id === ord.tableId) || {
                  id: ord.tableId,
                  restaurantId: ord.restaurantId,
                  number: ord.tableNumber,
                  label: ord.tableLabel,
                  capacity: 4,
                  status: 'OCCUPIED',
                  qrToken: '',
                  activeOrderCount: 1,
                };
                setBillModalTable(matched as DiningTable);
              }}
            />
          )}

          {section === 'billing' && (
            <BillingDashboardSection
              restaurant={data.restaurant}
              tables={data.tables}
              orders={data.orders}
              userRole={session.user.role}
              restaurantQs={qs}
              initialTab={billingInitialTab}
              onRefreshParent={loadOverview}
              onToast={setToast}
            />
          )}

          {section === 'menu' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-zinc-600 dark:text-zinc-400 tabular-nums">
                  {data.items.length} menu items configured
                </p>
                <button
                  type="button"
                  onClick={openNewItemModal}
                  className="h-10 px-4 rounded-lg bg-orange-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-orange-700"
                >
                  <Plus className="w-4 h-4" />
                  Add dish
                </button>
              </div>
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-medium">Dish</th>
                      <th className="py-3 px-4 font-medium">Category</th>
                      <th className="py-3 px-4 font-medium">Station</th>
                      <th className="py-3 px-4 font-medium text-right">Price</th>
                      <th className="py-3 px-4 font-medium">Availability</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {data.items.map((item) => {
                      const cat = data.categories.find((c) => c.id === item.categoryId);
                      return (
                        <tr key={item.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <VegIndicator isVeg={item.isVeg} />
                              <span className="font-medium">{item.name}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                            {cat?.name || '—'}
                          </td>
                          <td className="py-3 px-4 text-xs text-zinc-500">{item.station}</td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                            {formatCurrency(item.price, symbol)}
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => void toggleItemAvailability(item)}
                              className={`text-xs font-semibold ${
                                item.available
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {item.available ? 'Available' : 'Sold out'}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditItem(item)}
                              className="text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:underline mr-3"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteItem(item.id)}
                              className="text-xs font-medium text-red-600 hover:underline"
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'categories' && (
            <div className="max-w-2xl space-y-4">
              <form
                onSubmit={addCategory}
                className="flex gap-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4"
              >
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="New category name (e.g. Breads)"
                  className="flex-1 h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
                <button
                  type="submit"
                  className="h-10 px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold"
                >
                  Add
                </button>
              </form>
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y divide-zinc-100 dark:divide-zinc-800">
                {data.categories.map((c) => {
                  const count = data.items.filter((i) => i.categoryId === c.id).length;
                  return (
                    <div key={c.id} className="px-5 py-3.5 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-sm">{c.name}</p>
                        <p className="text-xs text-zinc-500 tabular-nums">{count} items</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeCategory(c.id)}
                        className="p-2 text-zinc-500 hover:text-red-600"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {section === 'tables' && (
            <AdminTablesQRSection
              restaurant={data.restaurant}
              tables={data.tables}
              onRefresh={loadOverview}
              onNavigate={onNavigate}
              onToast={setToast}
            />
          )}

          {section === 'staff' && (
            <div className="space-y-6">
              <form
                onSubmit={addStaff}
                className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
              >
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Employee name"
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
                <input
                  type="email"
                  required
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="Email address"
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as UserRole)}
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                >
                  <option value={UserRole.WAITER}>Waiter</option>
                  <option value={UserRole.CHEF}>Chef</option>
                  <option value={UserRole.CASHIER}>Cashier</option>
                  <option value={UserRole.RESTAURANT_ADMIN}>Admin</option>
                  <option value={UserRole.RESTAURANT_OWNER}>Owner</option>
                </select>
                <input
                  type="text"
                  value={staffTables}
                  onChange={(e) => setStaffTables(e.target.value)}
                  placeholder="Tables (e.g. 1,2,3)"
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold"
                >
                  Add staff
                </button>
              </form>

              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-medium">Name</th>
                      <th className="py-3 px-4 font-medium">Email</th>
                      <th className="py-3 px-4 font-medium">Role</th>
                      <th className="py-3 px-4 font-medium">Tables</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {data.staff.map((s) => (
                      <tr key={s.id}>
                        <td className="py-3 px-4 font-medium">{s.name}</td>
                        <td className="py-3 px-4 font-mono text-xs text-zinc-500">{s.email}</td>
                        <td className="py-3 px-4 text-xs">{s.role.replace('_', ' ')}</td>
                        <td className="py-3 px-4 font-mono text-xs">
                          {s.assignedTableNumbers.length ? s.assignedTableNumbers.join(', ') : 'All'}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          {s.active ? 'Active' : 'Disabled'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'customers' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
                <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
                  <h2 className="font-display text-base font-bold">Repeat guests</h2>
                </div>
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Name</th>
                      <th className="py-2.5 px-4 font-medium">Phone</th>
                      <th className="py-2.5 px-4 font-medium text-right">Visits</th>
                      <th className="py-2.5 px-4 font-medium text-right">Spent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {data.customers.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 px-4 font-medium">{c.name}</td>
                        <td className="py-2.5 px-4 font-mono text-xs text-zinc-500">{c.phone}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{c.visits}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(c.totalSpent, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-bold">Recent feedback</h2>
                {data.feedback.map((f) => (
                  <div key={f.id} className="pb-3 border-b border-zinc-100 dark:border-zinc-800 last:border-0">
                    <div className="flex justify-between text-xs text-zinc-500">
                      <span>Table {f.tableNumber}</span>
                      <span className="font-semibold text-amber-600">{f.rating}/5</span>
                    </div>
                    <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">{f.comment}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'payments' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
                <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold">Payment ledger (Demo mode)</h2>
                    <p className="text-xs text-zinc-500">
                      Idempotent payment records separated from orders. Razorpay signature verification endpoint ready for test keys.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectSection('billing')}
                    className="h-9 px-3.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Open Billing &amp; Invoices</span>
                  </button>
                </div>
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                    <tr>
                      <th className="py-3 px-4 font-medium">Reference</th>
                      <th className="py-3 px-4 font-medium">Order</th>
                      <th className="py-3 px-4 font-medium">Method</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {data.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 px-4 font-mono text-xs">{p.reference}</td>
                        <td className="py-3 px-4 font-mono text-xs">{p.orderNumber}</td>
                        <td className="py-3 px-4 text-xs">{p.method}</td>
                        <td className="py-3 px-4 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          {p.status}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                          {formatCurrency(p.amount, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
                <h3 className="font-display text-sm font-bold mb-3">Recent audit log</h3>
                <div className="space-y-2 text-xs">
                  {data.auditLogs.slice(0, 12).map((a) => (
                    <div key={a.id} className="flex flex-wrap justify-between gap-2 py-1.5 border-b border-zinc-100 dark:border-zinc-800 last:border-0">
                      <span>
                        <strong className="text-zinc-900 dark:text-zinc-100">{a.action}</strong> — {a.details}
                      </span>
                      <span className="text-zinc-500">
                        {a.actorName} · {formatTimeAgo(a.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'settings' && (
            <div className="max-w-2xl space-y-6">
              <form
                onSubmit={saveSettings}
                className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-4"
              >
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Restaurant name</label>
                    <input
                      type="text"
                      value={settingsDraft.name || ''}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, name: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Location</label>
                    <input
                      type="text"
                      value={settingsDraft.location || ''}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, location: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Tagline</label>
                  <input
                    type="text"
                    value={settingsDraft.tagline || ''}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, tagline: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                  />
                </div>
                <div className="grid sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Tax rate (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={30}
                      value={settingsDraft.taxRate ?? 5}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, taxRate: Number(e.target.value) })}
                      className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Currency</label>
                    <input
                      type="text"
                      value={settingsDraft.currency || 'INR'}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, currency: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Open hours</label>
                    <input
                      type="text"
                      value={settingsDraft.openHours || ''}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, openHours: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => void handleResetDemo()}
                    className="text-xs font-medium text-red-600 hover:underline"
                  >
                    Reset demo data
                  </button>
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold"
                  >
                    Save settings
                  </button>
                </div>
              </form>
            </div>
          )}

          {section === 'tenants' && isSuperAdmin && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateTenant}
                className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-5 gap-3"
              >
                <input
                  type="text"
                  required
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  placeholder="Restaurant name"
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
                <input
                  type="text"
                  required
                  value={tenantSlug}
                  onChange={(e) => setTenantSlug(e.target.value)}
                  placeholder="slug (e.g. curry-house)"
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
                />
                <input
                  type="text"
                  required
                  value={tenantLocation}
                  onChange={(e) => setTenantLocation(e.target.value)}
                  placeholder="City"
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                />
                <select
                  value={tenantPlan}
                  onChange={(e) =>
                    setTenantPlan(e.target.value as 'STARTER' | 'GROWTH' | 'ENTERPRISE')
                  }
                  className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
                >
                  <option value="STARTER">Starter</option>
                  <option value="GROWTH">Growth</option>
                  <option value="ENTERPRISE">Enterprise</option>
                </select>
                <button
                  type="submit"
                  className="h-10 px-4 rounded-lg bg-orange-600 text-white text-sm font-semibold"
                >
                  Create tenant
                </button>
              </form>

              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.restaurants.map((r) => (
                  <div
                    key={r.id}
                    className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-bold">{r.name}</h3>
                        <p className="text-xs text-zinc-500">{r.location}</p>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          r.status === 'ACTIVE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-zinc-500">
                      /{r.slug} · {r.plan}
                    </p>
                    <div className="flex gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRestaurantId(r.id);
                          setSection('dashboard');
                        }}
                        className="flex-1 h-9 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold"
                      >
                        Manage
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleTenant(r)}
                        className="flex-1 h-9 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
                      >
                        {r.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Add/Edit Menu Item Modal */}
      {itemFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={saveMenuItem}
            className="w-full max-w-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">
                {editingItemId ? 'Edit menu item' : 'Add menu item'}
              </h3>
              <button type="button" onClick={() => setItemFormOpen(false)} className="p-1.5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Dish name"
                className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
              />
              <input
                type="number"
                required
                min={1}
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                placeholder="Price (INR)"
                className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
              />
            </div>
            <textarea
              rows={2}
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              placeholder="Short appetizing description..."
              className="w-full p-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            <div className="grid sm:grid-cols-3 gap-3">
              <select
                value={itemCatId}
                onChange={(e) => setItemCatId(e.target.value)}
                className="h-10 px-2.5 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
              >
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={itemStation}
                onChange={(e) => setItemStation(e.target.value as KitchenStation)}
                className="h-10 px-2.5 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
              >
                {Object.values(KitchenStation).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={180}
                value={itemPrep}
                onChange={(e) => setItemPrep(e.target.value)}
                placeholder="Prep min"
                className="h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
              />
            </div>
            <div className="flex flex-wrap gap-4 text-xs font-medium">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={itemVeg} onChange={(e) => setItemVeg(e.target.checked)} />
                Vegetarian
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={itemBestseller} onChange={(e) => setItemBestseller(e.target.checked)} />
                Bestseller
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={itemAvailable} onChange={(e) => setItemAvailable(e.target.checked)} />
                Available
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setItemFormOpen(false)}
                className="h-10 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-orange-600 text-white text-sm font-semibold"
              >
                {editingItemId ? 'Save changes' : 'Add dish'}
              </button>
            </div>
          </form>
        </div>
      )}

      {billModalTable && (
        <TableBillModal
          table={billModalTable}
          restaurantQs={qs}
          symbol={symbol}
          onClose={() => setBillModalTable(null)}
          onUpdated={() => void loadOverview()}
          onToast={setToast}
        />
      )}
    </div>
  );
}
