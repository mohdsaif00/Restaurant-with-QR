import {
  ALLOWED_ORDER_TRANSITIONS,
  type AnalyticsSummary,
  type AuditLogEntry,
  type BillingSettings,
  type BillingSummary,
  type CustomerRecord,
  type DiningTable,
  type FeedbackEntry,
  type Invoice,
  type InvoiceLineItem,
  InvoiceStatus,
  type MenuCategory,
  type MenuItem,
  type Order,
  type OrderItem,
  OrderSource,
  OrderStatus,
  type Payment,
  PaymentMethod,
  PaymentStatus,
  type PrinterConfig,
  type PublicMenuPayload,
  type Restaurant,
  type StaffMember,
  type TableBillPreview,
  TableStatus,
  TERMINAL_ORDER_STATUSES,
  UserRole,
} from '../src/types/restaurant.ts';
import {
  calculateInvoiceTotals,
  calculateOrderTotals,
  formatInvoiceNumber,
  formatOrderNumber,
  fromMinorUnits,
  getBusinessDateKey,
  getFiscalYearCode,
  toMinorUnits,
} from '../src/lib/money.ts';
import { buildSeedDatabase, type SeedDatabase, type StaffAccount } from './seedData.ts';
import { generateId, generateQrToken, hashPassword } from './security.ts';

let db: SeedDatabase = buildSeedDatabase();
// Per-restaurant daily sequence counters: `${restaurantId}:${YYYY-MM-DD}` -> last assigned integer
const dailySequences = new Map<string, number>();
// Per-restaurant fiscal-year sequential invoice counters: `${restaurantId}:${YYYY}` -> last assigned integer
const invoiceSequences = new Map<string, number>();
const idempotentOrders = new Map<string, Order>();
const idempotentPayments = new Map<string, Payment>();
const idempotentInvoices = new Map<string, Invoice>();

function nextDailyOrderSequence(restaurantId: string, businessDate: string): number {
  const key = `${restaurantId}:${businessDate}`;
  const current = dailySequences.get(key) ?? 1000;
  const next = current + 1;
  dailySequences.set(key, next);
  return next;
}

function nextInvoiceSequence(restaurantId: string, fiscalYear: string): number {
  const key = `${restaurantId}:${fiscalYear}`;
  let current = invoiceSequences.get(key);
  if (current === undefined) {
    current = db.invoices
      .filter((inv) => inv.restaurantId === restaurantId && inv.fiscalYear === fiscalYear)
      .reduce((max, inv) => Math.max(max, inv.sequenceNumber), 0);
  }
  const next = current + 1;
  invoiceSequences.set(key, next);
  return next;
}

function roundMoney(n: number): number {
  return fromMinorUnits(toMinorUnits(n));
}

export function resetDemoDatabase(): void {
  db = buildSeedDatabase();
  dailySequences.clear();
  invoiceSequences.clear();
  idempotentOrders.clear();
  idempotentPayments.clear();
  idempotentInvoices.clear();
}

export function addAuditLog(
  restaurantId: string,
  actorName: string,
  actorRole: string,
  action: string,
  details: string
): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: generateId('aud'),
    restaurantId,
    actorName,
    actorRole,
    action,
    details,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 300) db.auditLogs.length = 300;
  return entry;
}

export function findStaffByEmail(email: string): StaffAccount | undefined {
  const target = email.trim().toLowerCase();
  return db.staff.find((s) => s.email.toLowerCase() === target);
}

export function getRestaurants(): Restaurant[] {
  return [...db.restaurants];
}

export function getRestaurantBySlug(slug: string): Restaurant | undefined {
  return db.restaurants.find((r) => r.slug === slug);
}

export function getRestaurantById(id: string): Restaurant | undefined {
  return db.restaurants.find((r) => r.id === id);
}

export function createRestaurant(input: {
  name: string;
  slug: string;
  location: string;
  plan: 'STARTER' | 'GROWTH' | 'ENTERPRISE';
  taxRate: number;
  actorName: string;
  actorRole: string;
}): Restaurant {
  if (db.restaurants.some((r) => r.slug === input.slug)) {
    throw new Error('A restaurant with this slug already exists.');
  }
  const restaurant: Restaurant = {
    id: generateId('rest'),
    slug: input.slug,
    name: input.name,
    tagline: `Fresh kitchen ordering in ${input.location}`,
    location: input.location,
    currency: 'INR',
    currencySymbol: '₹',
    taxRate: input.taxRate,
    status: 'ACTIVE',
    plan: input.plan,
    phone: '+91 11 4000 0000',
    email: `admin@${input.slug}.demo`,
    address: input.location,
    openHours: '11:00 AM – 11:00 PM',
    allowGuestOrdering: true,
    demoMode: process.env.DEMO_MODE !== 'false',
    createdAt: new Date().toISOString(),
  };
  db.restaurants.push(restaurant);
  db.tables.push({
    id: generateId('tbl'),
    restaurantId: restaurant.id,
    number: 1,
    label: 'Table 1',
    capacity: 4,
    qrToken: generateQrToken(),
    status: TableStatus.AVAILABLE,
  });
  db.historicalSales[restaurant.id] = [];
  addAuditLog(
    restaurant.id,
    input.actorName,
    input.actorRole,
    'Restaurant Created',
    `Provisioned tenant ${restaurant.name} (${restaurant.slug}) on ${restaurant.plan} plan.`
  );
  return restaurant;
}

export function toggleRestaurantStatus(
  id: string,
  status: 'ACTIVE' | 'SUSPENDED',
  actorName: string,
  actorRole: string
): Restaurant {
  const rest = getRestaurantById(id);
  if (!rest) throw new Error('Restaurant not found.');
  rest.status = status;
  addAuditLog(rest.id, actorName, actorRole, 'Tenant Status Updated', `Set status to ${status}.`);
  return rest;
}

export function updateRestaurantSettings(
  restaurantId: string,
  updates: Partial<
    Pick<
      Restaurant,
      | 'name'
      | 'tagline'
      | 'location'
      | 'phone'
      | 'email'
      | 'address'
      | 'openHours'
      | 'taxRate'
      | 'currency'
      | 'currencySymbol'
      | 'allowGuestOrdering'
    >
  >,
  actorName: string,
  actorRole: string
): Restaurant {
  const rest = getRestaurantById(restaurantId);
  if (!rest) throw new Error('Restaurant not found.');
  Object.assign(rest, updates);
  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Settings Updated',
    `Updated profile and tax rate (${rest.taxRate}%).`
  );
  return rest;
}

export function getPublicMenuByToken(
  restaurantSlug: string,
  tableToken: string
): PublicMenuPayload | null {
  const restaurant = getRestaurantBySlug(restaurantSlug);
  if (!restaurant || restaurant.status !== 'ACTIVE') return null;

  const table = db.tables.find(
    (t) => t.restaurantId === restaurant.id && t.qrToken === tableToken
  );
  if (!table) return null;

  const categories = db.categories
    .filter((c) => c.restaurantId === restaurant.id && c.active)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const items = db.menuItems.filter((i) => i.restaurantId === restaurant.id);

  // Strict table isolation: customer only sees orders belonging to their scanned tableToken!
  const activeOrders = db.orders
    .filter(
      (o) =>
        o.restaurantId === restaurant.id &&
        o.tableId === table.id &&
        o.status !== OrderStatus.CANCELLED
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { restaurant, table, categories, items, activeOrders };
}

export function getPublicTableByNumber(
  restaurantSlug: string,
  tableNumber: number
): DiningTable | undefined {
  const restaurant = getRestaurantBySlug(restaurantSlug);
  if (!restaurant || restaurant.status !== 'ACTIVE') return undefined;
  return db.tables.find((t) => t.restaurantId === restaurant.id && t.number === tableNumber);
}

export function getTablePublicDemoList(restaurantSlug: string): Array<{
  number: number;
  label: string;
  capacity: number;
  status: TableStatus;
  qrToken: string;
}> {
  const restaurant = getRestaurantBySlug(restaurantSlug);
  if (!restaurant) return [];
  return db.tables
    .filter((t) => t.restaurantId === restaurant.id)
    .sort((a, b) => a.number - b.number)
    .map((t) => ({
      number: t.number,
      label: t.label,
      capacity: t.capacity,
      status: t.status,
      qrToken: t.qrToken,
    }));
}

export function getCategories(restaurantId: string): MenuCategory[] {
  return db.categories
    .filter((c) => c.restaurantId === restaurantId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function upsertCategory(
  restaurantId: string,
  input: Omit<MenuCategory, 'id' | 'restaurantId'>,
  actorName: string,
  actorRole: string,
  categoryId?: string
): MenuCategory {
  if (categoryId) {
    const existing = db.categories.find(
      (c) => c.id === categoryId && c.restaurantId === restaurantId
    );
    if (!existing) throw new Error('Category not found.');
    Object.assign(existing, input);
    addAuditLog(restaurantId, actorName, actorRole, 'Category Updated', existing.name);
    return existing;
  }
  const cat: MenuCategory = {
    id: generateId('cat'),
    restaurantId,
    ...input,
  };
  db.categories.push(cat);
  addAuditLog(restaurantId, actorName, actorRole, 'Category Created', cat.name);
  return cat;
}

export function deleteCategory(
  restaurantId: string,
  categoryId: string,
  actorName: string,
  actorRole: string
): void {
  const idx = db.categories.findIndex(
    (c) => c.id === categoryId && c.restaurantId === restaurantId
  );
  if (idx === -1) throw new Error('Category not found.');
  const inUse = db.menuItems.some(
    (i) => i.restaurantId === restaurantId && i.categoryId === categoryId
  );
  if (inUse) {
    throw new Error('Move or remove items in this category before deleting it.');
  }
  const [removed] = db.categories.splice(idx, 1);
  addAuditLog(restaurantId, actorName, actorRole, 'Category Deleted', removed.name);
}

export function getMenuItems(restaurantId: string): MenuItem[] {
  return db.menuItems.filter((i) => i.restaurantId === restaurantId);
}

export function upsertMenuItem(
  restaurantId: string,
  input: Omit<MenuItem, 'id' | 'restaurantId'>,
  actorName: string,
  actorRole: string,
  itemId?: string
): MenuItem {
  const categoryExists = db.categories.some(
    (c) => c.id === input.categoryId && c.restaurantId === restaurantId
  );
  if (!categoryExists) throw new Error('Invalid category for this restaurant.');

  if (itemId) {
    const existing = db.menuItems.find(
      (i) => i.id === itemId && i.restaurantId === restaurantId
    );
    if (!existing) throw new Error('Menu item not found.');
    Object.assign(existing, input);
    addAuditLog(restaurantId, actorName, actorRole, 'Menu Item Updated', `${existing.name} (₹${existing.price})`);
    return existing;
  }
  const item: MenuItem = {
    id: generateId('item'),
    restaurantId,
    ...input,
  };
  db.menuItems.unshift(item);
  addAuditLog(restaurantId, actorName, actorRole, 'Menu Item Added', `${item.name} (₹${item.price})`);
  return item;
}

export function deleteMenuItem(
  restaurantId: string,
  itemId: string,
  actorName: string,
  actorRole: string
): void {
  const idx = db.menuItems.findIndex(
    (i) => i.id === itemId && i.restaurantId === restaurantId
  );
  if (idx === -1) throw new Error('Menu item not found.');
  const [removed] = db.menuItems.splice(idx, 1);
  addAuditLog(restaurantId, actorName, actorRole, 'Menu Item Deleted', removed.name);
}

export function getTables(restaurantId: string): DiningTable[] {
  return db.tables
    .filter((t) => t.restaurantId === restaurantId)
    .sort((a, b) => a.number - b.number);
}

export function createTable(
  restaurantId: string,
  input: { number: number; label: string; capacity: number; assignedWaiterId?: string },
  actorName: string,
  actorRole: string
): DiningTable {
  if (
    db.tables.some(
      (t) => t.restaurantId === restaurantId && t.number === input.number
    )
  ) {
    throw new Error(`Table ${input.number} already exists.`);
  }
  const table: DiningTable = {
    id: generateId('tbl'),
    restaurantId,
    number: input.number,
    label: input.label,
    capacity: input.capacity,
    qrToken: generateQrToken(),
    status: TableStatus.AVAILABLE,
    assignedWaiterId: input.assignedWaiterId,
  };
  db.tables.push(table);
  addAuditLog(restaurantId, actorName, actorRole, 'Table Created', `${table.label} (#${table.number})`);
  return table;
}

export function updateTable(
  restaurantId: string,
  tableId: string,
  input: { number?: number; label?: string; capacity?: number; assignedWaiterId?: string },
  actorName: string,
  actorRole: string
): DiningTable {
  const table = db.tables.find((t) => t.id === tableId && t.restaurantId === restaurantId);
  if (!table) throw new Error('Table not found.');
  if (
    input.number !== undefined &&
    input.number !== table.number &&
    db.tables.some((t) => t.restaurantId === restaurantId && t.number === input.number)
  ) {
    throw new Error(`Table ${input.number} already exists.`);
  }
  if (input.number !== undefined) table.number = input.number;
  if (input.label !== undefined) table.label = input.label;
  if (input.capacity !== undefined) table.capacity = input.capacity;
  if (input.assignedWaiterId !== undefined) table.assignedWaiterId = input.assignedWaiterId;
  addAuditLog(restaurantId, actorName, actorRole, 'Table Updated', `${table.label} (#${table.number})`);
  return table;
}

export function deleteTable(
  restaurantId: string,
  tableId: string,
  actorName: string,
  actorRole: string
): void {
  const idx = db.tables.findIndex((t) => t.id === tableId && t.restaurantId === restaurantId);
  if (idx === -1) throw new Error('Table not found.');
  const hasActiveOrder = db.orders.some(
    (o) =>
      o.restaurantId === restaurantId &&
      o.tableId === tableId &&
      !o.archived &&
      !TERMINAL_ORDER_STATUSES.includes(o.status)
  );
  if (hasActiveOrder) {
    throw new Error('Cannot delete a table with active orders.');
  }
  const [removed] = db.tables.splice(idx, 1);
  addAuditLog(restaurantId, actorName, actorRole, 'Table Deleted', `${removed.label} (#${removed.number})`);
}

export function regenerateTableQrToken(
  restaurantId: string,
  tableId: string,
  actorName: string,
  actorRole: string
): DiningTable {
  const table = db.tables.find(
    (t) => t.id === tableId && t.restaurantId === restaurantId
  );
  if (!table) throw new Error('Table not found.');
  table.qrToken = generateQrToken();
  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'QR Token Rotated',
    `Revoked previous QR token and issued new token for ${table.label}.`
  );
  return table;
}

export function resetTableSession(
  restaurantId: string,
  tableId: string,
  actorName: string,
  actorRole: string
): DiningTable {
  const table = db.tables.find(
    (t) => t.id === tableId && t.restaurantId === restaurantId
  );
  if (!table) throw new Error('Table not found.');
  table.status = TableStatus.AVAILABLE;
  table.sessionId = undefined;
  table.sessionStartedAt = undefined;
  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Table Session Reset',
    `Cleared session and set ${table.label} to Available.`
  );
  return table;
}

export function requestTableBill(
  restaurantSlug: string,
  tableToken: string
): { restaurant: Restaurant; table: DiningTable } | null {
  const restaurant = getRestaurantBySlug(restaurantSlug);
  if (!restaurant) return null;
  const table = db.tables.find(
    (t) => t.restaurantId === restaurant.id && t.qrToken === tableToken
  );
  if (!table) return null;
  table.status = TableStatus.BILL_REQUESTED;
  addAuditLog(
    restaurant.id,
    `Table ${table.number}`,
    'GUEST',
    'Bill Requested',
    `${table.label} requested the final bill.`
  );
  return { restaurant, table };
}

export function createOrderAuthoritative(input: {
  restaurantSlug: string;
  tableToken: string;
  source: OrderSource;
  createdBy: string;
  items: Array<{ menuItemId: string; quantity: number; specialInstructions?: string }>;
  specialInstructions?: string;
  idempotencyKey: string;
  customerName?: string;
  customerPhone?: string;
}): { order: Order; restaurant: Restaurant; table: DiningTable; duplicate: boolean } {
  // Idempotency guard prevents duplicate order submissions on network retry
  const prior = idempotentOrders.get(input.idempotencyKey);
  if (prior) {
    const rest = getRestaurantById(prior.restaurantId)!;
    const tbl = db.tables.find((t) => t.id === prior.tableId)!;
    return { order: prior, restaurant: rest, table: tbl, duplicate: true };
  }

  const restaurant = getRestaurantBySlug(input.restaurantSlug);
  if (!restaurant || restaurant.status !== 'ACTIVE') {
    throw new Error('Restaurant is unavailable.');
  }
  const table = db.tables.find(
    (t) => t.restaurantId === restaurant.id && t.qrToken === input.tableToken
  );
  if (!table) {
    throw new Error('Invalid or revoked table QR code.');
  }

  // Server-authoritative integer minor-unit price calculation — NEVER trust frontend prices or totals
  const resolvedItems: OrderItem[] = [];

  for (const line of input.items) {
    const menuItem = db.menuItems.find(
      (m) => m.id === line.menuItemId && m.restaurantId === restaurant.id
    );
    if (!menuItem) {
      throw new Error('One or more selected menu items no longer exist.');
    }
    if (!menuItem.available) {
      throw new Error(`${menuItem.name} is currently unavailable.`);
    }
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 50) {
      throw new Error(`Invalid quantity for ${menuItem.name}.`);
    }
    resolvedItems.push({
      menuItemId: menuItem.id,
      name: menuItem.name,
      unitPrice: menuItem.price,
      quantity: line.quantity,
      isVeg: menuItem.isVeg,
      station: menuItem.station,
      specialInstructions: line.specialInstructions,
    });
  }

  // Only allocate sequence number AFTER all validation succeeds
  const { subtotal, tax, discount, total } = calculateOrderTotals(resolvedItems, restaurant.taxRate, 0);
  const businessDate = getBusinessDateKey();
  const sequenceNumber = nextDailyOrderSequence(restaurant.id, businessDate);
  const nowIso = new Date().toISOString();

  const order: Order = {
    id: generateId('ord'),
    restaurantId: restaurant.id,
    orderNumber: formatOrderNumber(restaurant.slug, sequenceNumber),
    sequenceNumber,
    businessDate,
    tableId: table.id,
    tableNumber: table.number,
    tableLabel: table.label,
    source: input.source,
    createdBy: input.createdBy,
    items: resolvedItems,
    subtotal,
    tax,
    discount,
    total,
    status: OrderStatus.PENDING,
    paymentStatus: PaymentStatus.UNPAID,
    archived: false,
    specialInstructions: input.specialInstructions,
    idempotencyKey: input.idempotencyKey,
    history: [{ status: OrderStatus.PENDING, changedBy: input.createdBy, at: nowIso }],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.orders.unshift(order);
  idempotentOrders.set(input.idempotencyKey, order);

  if (table.status === TableStatus.AVAILABLE) {
    table.status = TableStatus.OCCUPIED;
    table.sessionId = generateId('sess');
    table.sessionStartedAt = nowIso;
  }

  if (input.customerName && input.customerName.trim()) {
    const cleanName = input.customerName.trim();
    const cleanPhone = input.customerPhone?.trim() || 'Guest';
    const existingCust = db.customers.find(
      (c) =>
        c.restaurantId === restaurant.id &&
        ((cleanPhone !== 'Guest' && c.phone === cleanPhone) ||
          c.name.toLowerCase() === cleanName.toLowerCase())
    );
    if (existingCust) {
      existingCust.visits += 1;
      existingCust.totalSpent = roundMoney(existingCust.totalSpent + total);
      existingCust.lastVisitAt = nowIso;
    } else {
      db.customers.unshift({
        id: generateId('cust'),
        restaurantId: restaurant.id,
        name: cleanName,
        phone: cleanPhone,
        visits: 1,
        totalSpent: total,
        lastVisitAt: nowIso,
      });
    }
  }

  addAuditLog(
    restaurant.id,
    input.createdBy,
    input.source === OrderSource.QR ? 'CUSTOMER' : 'WAITER',
    'Order Created',
    `${order.orderNumber} for ${table.label} — ₹${order.total}`
  );

  return { order, restaurant, table, duplicate: false };
}

export function getOrders(restaurantId: string): Order[] {
  return db.orders
    .filter((o) => o.restaurantId === restaurantId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getOrderById(restaurantId: string, orderId: string): Order | undefined {
  return db.orders.find((o) => o.restaurantId === restaurantId && o.id === orderId);
}

export function queryOrders(
  restaurantId: string,
  filters: {
    status?: string;
    tableNumber?: number;
    paymentMethod?: string;
    date?: string;
    search?: string;
    archived?: 'only' | 'include' | 'exclude';
    page?: number;
    pageSize?: number;
  }
): { orders: Order[]; total: number; page: number; pageSize: number } {
  let list = db.orders.filter((o) => o.restaurantId === restaurantId);

  if (filters.archived === 'only') {
    list = list.filter((o) => Boolean(o.archived));
  } else if (filters.archived !== 'include') {
    list = list.filter((o) => !o.archived);
  }

  if (filters.status && filters.status !== 'ALL') {
    if (filters.status === 'ACTIVE') {
      list = list.filter((o) => !TERMINAL_ORDER_STATUSES.includes(o.status));
    } else if (filters.status === 'CANCELLED_OR_REJECTED') {
      list = list.filter(
        (o) => o.status === OrderStatus.CANCELLED || o.status === OrderStatus.REJECTED
      );
    } else {
      list = list.filter((o) => o.status === filters.status);
    }
  }
  if (filters.tableNumber) {
    list = list.filter((o) => o.tableNumber === filters.tableNumber);
  }
  if (filters.paymentMethod && filters.paymentMethod !== 'ALL') {
    list = list.filter((o) => o.paymentMethod === filters.paymentMethod);
  }
  if (filters.date) {
    list = list.filter(
      (o) => (o.businessDate || o.createdAt.slice(0, 10)) === filters.date
    );
  }
  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.tableLabel.toLowerCase().includes(q) ||
        String(o.tableNumber).includes(q)
    );
  }

  list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const total = list.length;
  const pageSize = Math.max(1, Math.min(200, filters.pageSize || 50));
  const page = Math.max(1, filters.page || 1);
  const start = (page - 1) * pageSize;
  return { orders: list.slice(start, start + pageSize), total, page, pageSize };
}

export function updateOrderStatus(
  restaurantId: string,
  orderId: string,
  nextStatus: OrderStatus,
  actorName: string,
  actorRole: UserRole,
  reason?: string
): { order: Order; table: DiningTable | undefined } {
  const order = db.orders.find(
    (o) => o.id === orderId && o.restaurantId === restaurantId
  );
  if (!order) throw new Error('Order not found.');

  const allowed = ALLOWED_ORDER_TRANSITIONS[order.status];
  const isPrivileged =
    actorRole === UserRole.RESTAURANT_OWNER ||
    actorRole === UserRole.RESTAURANT_ADMIN ||
    actorRole === UserRole.SUPER_ADMIN;

  if (!allowed.includes(nextStatus)) {
    if (!isPrivileged || TERMINAL_ORDER_STATUSES.includes(order.status)) {
      throw new Error(`Invalid status transition from ${order.status} to ${nextStatus}.`);
    }
  }
  if (
    nextStatus === OrderStatus.CANCELLED &&
    actorRole === UserRole.CHEF &&
    order.status === OrderStatus.READY
  ) {
    throw new Error('Ready orders can only be cancelled by an administrator.');
  }

  const nowIso = new Date().toISOString();
  order.status = nextStatus;
  order.updatedAt = nowIso;
  if (nextStatus === OrderStatus.REJECTED && reason) order.rejectedReason = reason;
  if (nextStatus === OrderStatus.CANCELLED && reason) order.cancelledReason = reason;
  order.history.push({
    status: nextStatus,
    changedBy: reason ? `${actorName} (${reason})` : actorName,
    at: nowIso,
  });

  const table = db.tables.find((t) => t.id === order.tableId);
  if (nextStatus === OrderStatus.COMPLETED && table) {
    const remainingOpen = db.orders.some(
      (o) =>
        o.tableId === table.id &&
        o.id !== order.id &&
        !o.archived &&
        !TERMINAL_ORDER_STATUSES.includes(o.status)
    );
    if (!remainingOpen && order.paymentStatus === PaymentStatus.PAID) {
      table.status = TableStatus.AVAILABLE;
      table.sessionId = undefined;
      table.sessionStartedAt = undefined;
    }
  }

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Order Status Changed',
    `${order.orderNumber} moved to ${nextStatus}${reason ? ` — ${reason}` : ''}.`
  );
  return { order, table };
}

export function updateOrderPayment(
  restaurantId: string,
  orderId: string,
  input: {
    paymentStatus: PaymentStatus;
    paymentMethod?: PaymentMethod;
    reference?: string;
    confirmReceived?: boolean;
    idempotencyKey?: string;
  },
  actorName: string,
  actorRole: UserRole
): { order: Order; payment?: Payment } {
  const order = db.orders.find(
    (o) => o.id === orderId && o.restaurantId === restaurantId
  );
  if (!order) throw new Error('Order not found.');

  // Selecting UPI without explicit confirmation must leave payment PENDING, never auto-PAID.
  let nextStatus = input.paymentStatus;
  if (
    nextStatus === PaymentStatus.PAID &&
    input.paymentMethod === PaymentMethod.UPI &&
    input.confirmReceived === false
  ) {
    nextStatus = PaymentStatus.PENDING;
  }

  const nowIso = new Date().toISOString();
  if (input.paymentMethod) order.paymentMethod = input.paymentMethod;
  order.paymentStatus = nextStatus;
  if (input.reference) order.paymentReference = input.reference;
  order.updatedAt = nowIso;

  let payment: Payment | undefined;
  if (nextStatus === PaymentStatus.PAID && input.paymentMethod) {
    const key = input.idempotencyKey || `pay_${order.id}_${input.paymentMethod}`;
    const prior = idempotentPayments.get(key);
    if (prior) {
      payment = prior;
    } else {
      payment = {
        id: generateId('pay'),
        restaurantId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        tableNumber: order.tableNumber,
        method: input.paymentMethod,
        amount: order.total,
        status: 'CAPTURED',
        idempotencyKey: key,
        reference:
          input.reference ||
          `${input.paymentMethod}-${Math.floor(10000 + Math.random() * 89999)}`,
        createdAt: nowIso,
      };
      db.payments.unshift(payment);
      idempotentPayments.set(key, payment);
      order.paymentReference = payment.reference;
    }
  }

  order.history.push({
    status: order.status,
    changedBy: `${actorName} (Payment: ${nextStatus}${input.paymentMethod ? ` via ${input.paymentMethod}` : ''})`,
    at: nowIso,
  });

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Payment Updated',
    `${order.orderNumber} payment set to ${nextStatus}${input.paymentMethod ? ` (${input.paymentMethod})` : ''}.`
  );

  return { order, payment };
}

export function archiveOrder(
  restaurantId: string,
  orderId: string,
  archived: boolean,
  actorName: string,
  actorRole: UserRole
): Order {
  const order = db.orders.find((o) => o.id === orderId && o.restaurantId === restaurantId);
  if (!order) throw new Error('Order not found.');
  const nowIso = new Date().toISOString();
  order.archived = archived;
  order.archivedAt = archived ? nowIso : undefined;
  order.archivedBy = archived ? actorName : undefined;
  order.updatedAt = nowIso;
  order.history.push({
    status: order.status,
    changedBy: `${actorName} (${archived ? 'Archived' : 'Restored'})`,
    at: nowIso,
  });
  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    archived ? 'Order Archived' : 'Order Restored',
    `${order.orderNumber} ${archived ? 'archived' : 'restored'}.`
  );
  return order;
}

export function bulkArchiveOrders(
  restaurantId: string,
  orderIds: string[],
  actorName: string,
  actorRole: UserRole
): { archivedIds: string[] } {
  const archivedIds: string[] = [];
  for (const id of orderIds) {
    const order = db.orders.find((o) => o.id === id && o.restaurantId === restaurantId);
    if (order && !order.archived) {
      archiveOrder(restaurantId, id, true, actorName, actorRole);
      archivedIds.push(id);
    }
  }
  return { archivedIds };
}

export function deleteOrderSafe(
  restaurantId: string,
  orderId: string,
  actorName: string,
  actorRole: UserRole
): { action: 'archived' | 'soft_deleted'; order: Order } {
  const order = db.orders.find((o) => o.id === orderId && o.restaurantId === restaurantId);
  if (!order) throw new Error('Order not found.');
  // Completed or paid orders are preserved via archiving for financial auditability.
  const archived = archiveOrder(restaurantId, orderId, true, actorName, actorRole);
  const action =
    order.status === OrderStatus.COMPLETED || order.paymentStatus === PaymentStatus.PAID
      ? 'archived'
      : 'soft_deleted';
  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    action === 'archived' ? 'Order Preserved (Archived)' : 'Order Soft-Deleted',
    `${order.orderNumber} moved to archive by ${actorName}.`
  );
  return { action, order: archived };
}

export function processDemoPayment(
  restaurantId: string,
  orderId: string,
  method: PaymentMethod,
  idempotencyKey: string,
  actorName: string,
  actorRole: string
): { payment: Payment; order: Order; duplicate: boolean } {
  const prior = idempotentPayments.get(idempotencyKey);
  if (prior) {
    const order = db.orders.find((o) => o.id === prior.orderId)!;
    return { payment: prior, order, duplicate: true };
  }

  const order = db.orders.find(
    (o) => o.id === orderId && o.restaurantId === restaurantId
  );
  if (!order) throw new Error('Order not found.');
  if (order.paymentStatus === PaymentStatus.PAID) {
    const existingPayment = db.payments.find((p) => p.orderId === order.id);
    if (existingPayment) {
      return { payment: existingPayment, order, duplicate: true };
    }
  }

  const nowIso = new Date().toISOString();
  const payment: Payment = {
    id: generateId('pay'),
    restaurantId,
    orderId: order.id,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    method,
    amount: order.total,
    status: 'CAPTURED',
    idempotencyKey,
    reference: `DEMO-${method}-${Math.floor(10000 + Math.random() * 89999)}`,
    createdAt: nowIso,
  };

  db.payments.unshift(payment);
  idempotentPayments.set(idempotencyKey, payment);

  order.paymentStatus = PaymentStatus.PAID;
  order.updatedAt = nowIso;

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Payment Captured (Demo)',
    `${order.orderNumber} paid ₹${payment.amount} via ${method} (${payment.reference}).`
  );
  return { payment, order, duplicate: false };
}

export function getPayments(restaurantId: string): Payment[] {
  return db.payments
    .filter((p) => p.restaurantId === restaurantId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getStaffMembers(restaurantId: string): StaffMember[] {
  return db.staff
    .filter((s) => s.restaurantId === restaurantId && s.role !== UserRole.SUPER_ADMIN)
    .map(({ passwordHash: _pw, ...safe }) => safe);
}

export function upsertStaffMember(
  restaurantId: string,
  input: {
    name: string;
    email: string;
    role: UserRole;
    password?: string;
    assignedTableNumbers: number[];
    active: boolean;
  },
  actorName: string,
  actorRole: string,
  staffId?: string
): StaffMember {
  if (staffId) {
    const existing = db.staff.find(
      (s) => s.id === staffId && s.restaurantId === restaurantId
    );
    if (!existing) throw new Error('Staff member not found.');
    existing.name = input.name;
    existing.role = input.role;
    existing.assignedTableNumbers = input.assignedTableNumbers;
    existing.active = input.active;
    if (input.password && input.password.length >= 8) {
      existing.passwordHash = hashPassword(input.password);
    }
    addAuditLog(restaurantId, actorName, actorRole, 'Staff Updated', `${existing.name} (${existing.role})`);
    const { passwordHash: _pw, ...safe } = existing;
    return safe;
  }

  if (findStaffByEmail(input.email)) {
    throw new Error('An employee with this email already exists.');
  }
  const initialPassword =
    input.password && input.password.length >= 8
      ? input.password
      : process.env.DEMO_DEFAULT_PASSWORD || 'Demo@12345';

  const account: StaffAccount = {
    id: generateId('staff'),
    restaurantId,
    name: input.name,
    email: input.email.toLowerCase(),
    role: input.role,
    active: input.active,
    assignedTableNumbers: input.assignedTableNumbers,
    passwordHash: hashPassword(initialPassword),
    createdAt: new Date().toISOString(),
  };
  db.staff.push(account);
  addAuditLog(restaurantId, actorName, actorRole, 'Staff Added', `${account.name} (${account.role})`);
  const { passwordHash: _pw, ...safe } = account;
  return safe;
}

export function getCustomers(restaurantId: string): CustomerRecord[] {
  return db.customers.filter((c) => c.restaurantId === restaurantId);
}

export function getFeedback(restaurantId: string): FeedbackEntry[] {
  return db.feedback
    .filter((f) => f.restaurantId === restaurantId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function submitFeedback(input: {
  restaurantSlug: string;
  tableToken: string;
  orderId?: string;
  rating: number;
  comment: string;
}): FeedbackEntry {
  const restaurant = getRestaurantBySlug(input.restaurantSlug);
  if (!restaurant) throw new Error('Restaurant not found.');
  const table = db.tables.find(
    (t) => t.restaurantId === restaurant.id && t.qrToken === input.tableToken
  );
  if (!table) throw new Error('Invalid table QR token.');
  const entry: FeedbackEntry = {
    id: generateId('fb'),
    restaurantId: restaurant.id,
    orderId: input.orderId,
    tableNumber: table.number,
    rating: input.rating,
    comment: input.comment,
    createdAt: new Date().toISOString(),
  };
  db.feedback.unshift(entry);
  return entry;
}

export function getAuditLogs(restaurantId: string): AuditLogEntry[] {
  return db.auditLogs
    .filter((a) => a.restaurantId === restaurantId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getAnalytics(restaurantId: string): AnalyticsSummary {
  const orders = db.orders.filter(
    (o) => o.restaurantId === restaurantId && o.status !== OrderStatus.CANCELLED
  );
  const tables = db.tables.filter((t) => t.restaurantId === restaurantId);
  const payments = db.payments.filter(
    (p) => p.restaurantId === restaurantId && p.status === 'CAPTURED'
  );
  const menuItems = db.menuItems.filter((m) => m.restaurantId === restaurantId);
  const categories = db.categories.filter((c) => c.restaurantId === restaurantId);

  const hist = db.historicalSales[restaurantId] || [];
  const histRevenue = hist.reduce((sum, h) => sum + h.revenue, 0);
  const liveRevenue = orders.reduce((sum, o) => sum + o.total, 0);
  const totalRevenue = roundMoney(histRevenue + liveRevenue);

  const pendingOrders = orders.filter((o) =>
    [OrderStatus.PENDING, OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY].includes(
      o.status
    )
  ).length;
  const completedOrders = orders.filter((o) => o.status === OrderStatus.COMPLETED).length;
  const activeTables = tables.filter((t) => t.status !== TableStatus.AVAILABLE).length;

  const avgLive = orders.length ? liveRevenue / orders.length : 0;

  const itemStats = new Map<string, { name: string; count: number; revenue: number }>();
  const catStats = new Map<string, { name: string; revenue: number; count: number }>();
  const sourceStats = new Map<string, { source: string; count: number; revenue: number }>();

  for (const ord of orders) {
    const src = sourceStats.get(ord.source) || { source: ord.source, count: 0, revenue: 0 };
    src.count += 1;
    src.revenue = roundMoney(src.revenue + ord.total);
    sourceStats.set(ord.source, src);

    for (const line of ord.items) {
      const it = itemStats.get(line.menuItemId) || { name: line.name, count: 0, revenue: 0 };
      it.count += line.quantity;
      it.revenue = roundMoney(it.revenue + line.unitPrice * line.quantity);
      itemStats.set(line.menuItemId, it);

      const menuDef = menuItems.find((m) => m.id === line.menuItemId);
      const catDef = categories.find((c) => c.id === menuDef?.categoryId);
      const catName = catDef?.name || 'Other';
      const cs = catStats.get(catName) || { name: catName, revenue: 0, count: 0 };
      cs.count += line.quantity;
      cs.revenue = roundMoney(cs.revenue + line.unitPrice * line.quantity);
      catStats.set(catName, cs);
    }
  }

  const payStats = new Map<string, { method: string; amount: number; count: number }>();
  for (const p of payments) {
    const cur = payStats.get(p.method) || { method: p.method, amount: 0, count: 0 };
    cur.count += 1;
    cur.amount = roundMoney(cur.amount + p.amount);
    payStats.set(p.method, cur);
  }

  return {
    totalRevenue,
    todaysOrders: orders.length,
    activeTables,
    totalTables: tables.length,
    pendingOrders,
    completedOrders,
    averageOrderValue: roundMoney(avgLive),
    dailySales: hist,
    topItems: [...itemStats.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 6),
    categorySales: [...catStats.values()].sort((a, b) => b.revenue - a.revenue),
    sourceBreakdown: [...sourceStats.values()],
    paymentBreakdown: [...payStats.values()],
  };
}

// --- POS BILLING & THERMAL PRINTING ---

export function getBillingSettings(restaurantId: string): BillingSettings {
  const existing = db.billingSettings[restaurantId];
  if (existing) return existing;
  const rest = getRestaurantById(restaurantId);
  const created: BillingSettings = {
    restaurantId,
    paperWidth: '80mm',
    legalName: rest?.name || 'Restaurant',
    address: rest?.address || rest?.location || '',
    phone: rest?.phone || '',
    email: rest?.email,
    taxLabel: 'GST',
    taxRate: rest?.taxRate ?? 5,
    splitGst: true,
    taxInclusive: false,
    serviceChargeRate: 0,
    invoicePrefix: 'INV',
    invoiceWorkflowMode: 'PAID_ONLY',
    footerMessage: 'Thank you for dining with us!',
    showLogo: true,
    showGstin: true,
    showOrderRefs: true,
    showTaxBreakdown: true,
    showPaymentDetails: true,
    compactMode: false,
    autoPrintOnPayment: false,
    updatedAt: new Date().toISOString(),
  };
  db.billingSettings[restaurantId] = created;
  return created;
}

export function updateBillingSettings(
  restaurantId: string,
  updates: Omit<BillingSettings, 'restaurantId' | 'updatedAt'>,
  actorName: string,
  actorRole: string
): BillingSettings {
  const current = getBillingSettings(restaurantId);
  const next: BillingSettings = {
    ...current,
    ...updates,
    restaurantId,
    updatedAt: new Date().toISOString(),
  };
  db.billingSettings[restaurantId] = next;
  // Keep restaurant base taxRate synced with billing configuration
  const rest = getRestaurantById(restaurantId);
  if (rest) rest.taxRate = next.taxRate;

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Billing Settings Updated',
    `Paper: ${next.paperWidth}, Prefix: ${next.invoicePrefix}, Tax: ${next.taxRate}% (${next.taxLabel}), Workflow: ${next.invoiceWorkflowMode}.`
  );
  return next;
}

export function getPrinterConfig(restaurantId: string): PrinterConfig {
  const existing = db.printerConfigs[restaurantId];
  if (existing) return existing;
  const created: PrinterConfig = {
    restaurantId,
    printerName: 'Default Thermal Printer',
    connectionType: 'BROWSER',
    bridgeUrl: 'http://127.0.0.1:9100/print',
    paperWidth: getBillingSettings(restaurantId).paperWidth,
    encoding: 'UTF-8',
    printDensity: 8,
    autoPrint: false,
    cutPaper: true,
    openCashDrawer: false,
    copies: 1,
    updatedAt: new Date().toISOString(),
  };
  db.printerConfigs[restaurantId] = created;
  return created;
}

export function updatePrinterConfig(
  restaurantId: string,
  updates: Omit<PrinterConfig, 'restaurantId' | 'updatedAt'>,
  actorName: string,
  actorRole: string
): PrinterConfig {
  const next: PrinterConfig = {
    ...getPrinterConfig(restaurantId),
    ...updates,
    restaurantId,
    updatedAt: new Date().toISOString(),
  };
  db.printerConfigs[restaurantId] = next;
  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Printer Config Updated',
    `${next.printerName} (${next.connectionType}, ${next.paperWidth}, ${next.encoding}).`
  );
  return next;
}

function getActiveInvoicedOrderIds(restaurantId: string): Set<string> {
  const covered = new Set<string>();
  for (const inv of db.invoices) {
    if (
      inv.restaurantId === restaurantId &&
      inv.status === InvoiceStatus.FINALIZED &&
      !inv.isProforma
    ) {
      for (const oid of inv.orderIds) covered.add(oid);
    }
  }
  return covered;
}

function flattenOrdersToInvoiceLines(orders: Order[]): InvoiceLineItem[] {
  const lines: InvoiceLineItem[] = [];
  for (const ord of orders) {
    for (const item of ord.items) {
      lines.push({
        menuItemId: item.menuItemId,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: roundMoney(item.unitPrice * item.quantity),
        orderNumber: ord.orderNumber,
      });
    }
  }
  return lines;
}

export function getTableBillPreview(
  restaurantId: string,
  tableId: string,
  discountOpts?: { discountAmount?: number; discountPercent?: number }
): TableBillPreview {
  const table = db.tables.find((t) => t.id === tableId && t.restaurantId === restaurantId);
  if (!table) throw new Error('Table not found.');

  const settings = getBillingSettings(restaurantId);
  const invoicedSet = getActiveInvoicedOrderIds(restaurantId);

  const sessionOrders = db.orders
    .filter(
      (o) =>
        o.restaurantId === restaurantId &&
        o.tableId === table.id &&
        !o.archived &&
        o.status !== OrderStatus.CANCELLED &&
        o.status !== OrderStatus.REJECTED
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // Un-invoiced orders for the active session (preventing duplicate charging!)
  const eligibleOrders = sessionOrders.filter((o) => !invoicedSet.has(o.id));
  const alreadyInvoicedOrderIds = sessionOrders
    .filter((o) => invoicedSet.has(o.id))
    .map((o) => o.id);

  const items = flattenOrdersToInvoiceLines(eligibleOrders);
  const totals = calculateInvoiceTotals(items, {
    taxRatePercent: settings.taxRate,
    discountAmount: discountOpts?.discountAmount,
    discountPercent: discountOpts?.discountPercent,
    serviceChargeRate: settings.serviceChargeRate,
    taxInclusive: settings.taxInclusive,
    splitGst: settings.splitGst,
  });

  return {
    table,
    orders: eligibleOrders,
    items,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    taxableAmount: totals.taxableAmount,
    serviceCharge: totals.serviceCharge,
    cgst: totals.cgst,
    sgst: totals.sgst,
    taxTotal: totals.taxTotal,
    taxRate: settings.taxRate,
    taxInclusive: settings.taxInclusive,
    roundingAdjustment: totals.roundingAdjustment,
    grandTotal: totals.grandTotal,
    allPaid:
      eligibleOrders.length > 0 &&
      eligibleOrders.every((o) => o.paymentStatus === PaymentStatus.PAID),
    eligibleOrderIds: eligibleOrders.map((o) => o.id),
    alreadyInvoicedOrderIds,
  };
}

/**
 * Confirms payment for all un-invoiced eligible orders in a table session.
 * Intentionally separated from invoice generation.
 */
export function confirmTableSessionPayment(
  restaurantId: string,
  tableId: string,
  input: {
    method: PaymentMethod;
    reference?: string;
    confirmReceived: boolean;
    discountAmount?: number;
    discountPercent?: number;
    discountLabel?: string;
    idempotencyKey?: string;
  },
  actorName: string,
  actorRole: UserRole
): { table: DiningTable; orders: Order[]; payments: Payment[]; paymentStatus: PaymentStatus; duplicate: boolean } {
  const preview = getTableBillPreview(restaurantId, tableId, {
    discountAmount: input.discountAmount,
    discountPercent: input.discountPercent,
  });
  if (preview.orders.length === 0) {
    throw new Error('No un-invoiced active orders found for this table.');
  }

  // Respect UPI safety rule: unconfirmed UPI remains PENDING
  const isConfirmedPaid =
    !(input.method === PaymentMethod.UPI && !input.confirmReceived);
  const nextStatus = isConfirmedPaid ? PaymentStatus.PAID : PaymentStatus.PENDING;

  const baseKey = input.idempotencyKey || `tblpay_${tableId}_${preview.eligibleOrderIds.join('_')}`;
  if (idempotentPayments.has(baseKey)) {
    const prior = idempotentPayments.get(baseKey)!;
    return {
      table: preview.table,
      orders: preview.orders,
      payments: [prior],
      paymentStatus: nextStatus,
      duplicate: true,
    };
  }

  const nowIso = new Date().toISOString();
  const refCode =
    input.reference?.trim() ||
    `${input.method}-${Math.floor(100000 + Math.random() * 899999)}`;

  const createdPayments: Payment[] = [];
  for (const ord of preview.orders) {
    ord.paymentMethod = input.method;
    ord.paymentStatus = nextStatus;
    ord.paymentReference = refCode;
    ord.updatedAt = nowIso;
    ord.history.push({
      status: ord.status,
      changedBy: `${actorName} (Table Payment: ${nextStatus} via ${input.method})`,
      at: nowIso,
    });

    if (isConfirmedPaid) {
      const ordKey = `${baseKey}_${ord.id}`;
      const existing = idempotentPayments.get(ordKey);
      if (existing) {
        createdPayments.push(existing);
      } else {
        const pay: Payment = {
          id: generateId('pay'),
          restaurantId,
          orderId: ord.id,
          orderNumber: ord.orderNumber,
          tableNumber: ord.tableNumber,
          method: input.method,
          amount: ord.total,
          status: 'CAPTURED',
          idempotencyKey: ordKey,
          reference: refCode,
          createdAt: nowIso,
        };
        db.payments.unshift(pay);
        idempotentPayments.set(ordKey, pay);
        createdPayments.push(pay);
      }
    }
  }

  if (createdPayments[0]) {
    idempotentPayments.set(baseKey, createdPayments[0]);
  }

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    'Table Payment Confirmed',
    `${preview.table.label}: ${preview.orders.map((o) => o.orderNumber).join(', ')} set to ${nextStatus} via ${input.method} (${refCode}).`
  );

  return {
    table: preview.table,
    orders: preview.orders,
    payments: createdPayments,
    paymentStatus: nextStatus,
    duplicate: false,
  };
}

export function generateInvoiceAuthoritative(
  restaurantId: string,
  input: {
    orderIds?: string[];
    tableId?: string;
    discountAmount?: number;
    discountPercent?: number;
    discountLabel?: string;
    allowProforma?: boolean;
    idempotencyKey?: string;
  },
  actorName: string,
  actorRole: UserRole
): { invoice: Invoice; duplicate: boolean } {
  if (input.idempotencyKey) {
    const cacheKey = `${restaurantId}:${input.idempotencyKey}`;
    const prior = idempotentInvoices.get(cacheKey);
    if (prior) return { invoice: prior, duplicate: true };
  }

  const restaurant = getRestaurantById(restaurantId);
  if (!restaurant) throw new Error('Restaurant not found.');

  const settings = getBillingSettings(restaurantId);
  const invoicedSet = getActiveInvoicedOrderIds(restaurantId);

  let targetOrders: Order[] = [];
  let isTableSessionBill = false;

  if (input.tableId) {
    isTableSessionBill = true;
    const table = db.tables.find((t) => t.id === input.tableId && t.restaurantId === restaurantId);
    if (!table) throw new Error('Table not found.');
    targetOrders = db.orders
      .filter(
        (o) =>
          o.restaurantId === restaurantId &&
          o.tableId === table.id &&
          !o.archived &&
          o.status !== OrderStatus.CANCELLED &&
          o.status !== OrderStatus.REJECTED &&
          !invoicedSet.has(o.id)
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (targetOrders.length === 0) {
      throw new Error('All orders for this table are already invoiced or none are active.');
    }
  } else if (input.orderIds && input.orderIds.length > 0) {
    const uniqueIds = [...new Set(input.orderIds)];
    for (const id of uniqueIds) {
      const ord = db.orders.find((o) => o.id === id && o.restaurantId === restaurantId);
      if (!ord) throw new Error('One or more orders were not found for this restaurant.');
      if (ord.status === OrderStatus.CANCELLED || ord.status === OrderStatus.REJECTED) {
        throw new Error(`Cannot invoice ${ord.status.toLowerCase()} order ${ord.orderNumber}.`);
      }
      if (invoicedSet.has(ord.id)) {
        throw new Error(`Order ${ord.orderNumber} already has a finalized tax invoice.`);
      }
      targetOrders.push(ord);
    }
    const uniqueTables = new Set(targetOrders.map((o) => o.tableId));
    if (uniqueTables.size > 1) {
      throw new Error('Combined invoices must belong to the same table.');
    }
    isTableSessionBill = targetOrders.length > 1;
  }

  if (targetOrders.length === 0) {
    throw new Error('No eligible orders selected for invoicing.');
  }

  const allPaid = targetOrders.every((o) => o.paymentStatus === PaymentStatus.PAID);
  const canIssueProforma = settings.invoiceWorkflowMode === 'ALLOW_UNPAID_PROFORMA';

  if (!allPaid && !canIssueProforma) {
    throw new Error(
      'Payment must be confirmed before issuing a final tax invoice. Confirm payment first or enable Proforma bills in Billing Settings.'
    );
  }

  const isProforma = !allPaid;
  const items = flattenOrdersToInvoiceLines(targetOrders);
  const totals = calculateInvoiceTotals(items, {
    taxRatePercent: settings.taxRate,
    discountAmount: input.discountAmount,
    discountPercent: input.discountPercent,
    serviceChargeRate: settings.serviceChargeRate,
    taxInclusive: settings.taxInclusive,
    splitGst: settings.splitGst,
  });

  // Allocate sequential invoice number ONLY after all validation passes
  const now = new Date();
  const nowIso = now.toISOString();
  const fiscalYear = getFiscalYearCode(now);
  const sequenceNumber = nextInvoiceSequence(restaurantId, fiscalYear);
  const invoiceNumber = formatInvoiceNumber(
    restaurant.slug,
    isProforma ? 'PRO' : settings.invoicePrefix,
    sequenceNumber,
    fiscalYear
  );

  const primaryTable = db.tables.find((t) => t.id === targetOrders[0].tableId);
  const paymentMethod = targetOrders.find((o) => o.paymentMethod)?.paymentMethod;
  const paymentRef = targetOrders.find((o) => o.paymentReference)?.paymentReference;

  const invoice: Invoice = {
    id: generateId('inv'),
    restaurantId,
    invoiceNumber,
    sequenceNumber,
    fiscalYear,
    status: InvoiceStatus.FINALIZED,
    isProforma,
    isTableSessionBill,
    tableId: targetOrders[0].tableId,
    tableNumber: targetOrders[0].tableNumber,
    tableLabel: primaryTable?.label || targetOrders[0].tableLabel,
    orderIds: targetOrders.map((o) => o.id),
    orderNumbers: targetOrders.map((o) => o.orderNumber),
    items,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    discountLabel: input.discountLabel?.trim() || (input.discountPercent ? `${input.discountPercent}% off` : undefined),
    taxableAmount: totals.taxableAmount,
    serviceCharge: totals.serviceCharge,
    cgst: totals.cgst,
    sgst: totals.sgst,
    taxTotal: totals.taxTotal,
    taxRate: settings.taxRate,
    taxInclusive: settings.taxInclusive,
    roundingAdjustment: totals.roundingAdjustment,
    grandTotal: totals.grandTotal,
    paymentMethod,
    paymentStatus: allPaid ? PaymentStatus.PAID : targetOrders[0].paymentStatus,
    paymentReference: paymentRef,
    paidAt: allPaid ? nowIso : undefined,
    snapshot: {
      legalName: settings.legalName,
      displayName: restaurant.name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      gstin: settings.gstin,
      logoDataUrl: settings.logoDataUrl,
      footerMessage: settings.footerMessage,
      paperWidth: settings.paperWidth,
      taxLabel: settings.taxLabel,
      splitGst: settings.splitGst,
      showLogo: settings.showLogo,
      showGstin: settings.showGstin,
      showOrderRefs: settings.showOrderRefs,
      showTaxBreakdown: settings.showTaxBreakdown,
      showPaymentDetails: settings.showPaymentDetails,
      compactMode: settings.compactMode,
      currencySymbol: restaurant.currencySymbol,
    },
    printCount: 0,
    idempotencyKey: input.idempotencyKey,
    issuedBy: actorName,
    issuedAt: nowIso,
    updatedAt: nowIso,
  };

  db.invoices.unshift(invoice);
  if (input.idempotencyKey) {
    idempotentInvoices.set(`${restaurantId}:${input.idempotencyKey}`, invoice);
  }

  // Close out settled table session cleanly after issuing a finalized paid invoice
  if (!isProforma && allPaid && primaryTable) {
    const remainingUninvoiced = db.orders.some(
      (o) =>
        o.restaurantId === restaurantId &&
        o.tableId === primaryTable.id &&
        !o.archived &&
        o.status !== OrderStatus.CANCELLED &&
        o.status !== OrderStatus.REJECTED &&
        !targetOrders.some((t) => t.id === o.id) &&
        !invoicedSet.has(o.id)
    );
    if (!remainingUninvoiced) {
      primaryTable.status = TableStatus.AVAILABLE;
      primaryTable.sessionId = undefined;
      primaryTable.sessionStartedAt = undefined;
    }
  }

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    isProforma ? 'Proforma Bill Issued' : 'Invoice Issued',
    `${invoice.invoiceNumber} issued for ${invoice.orderNumbers.join(', ')} (Table ${invoice.tableNumber}) — ₹${invoice.grandTotal}.`
  );

  return { invoice, duplicate: false };
}

export function queryInvoices(
  restaurantId: string,
  filters: {
    search?: string;
    date?: string;
    paymentStatus?: string;
    status?: string;
  }
): Invoice[] {
  let list = db.invoices.filter((inv) => inv.restaurantId === restaurantId);
  if (filters.status && filters.status !== 'ALL') {
    list = list.filter((inv) => inv.status === filters.status);
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'ALL') {
    list = list.filter((inv) => inv.paymentStatus === filters.paymentStatus);
  }
  if (filters.date) {
    list = list.filter((inv) => inv.issuedAt.slice(0, 10) === filters.date);
  }
  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.tableLabel.toLowerCase().includes(q) ||
        String(inv.tableNumber).includes(q) ||
        inv.orderNumbers.some((n) => n.toLowerCase().includes(q))
    );
  }
  return list.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
}

export function getInvoiceById(restaurantId: string, invoiceId: string): Invoice | undefined {
  return db.invoices.find((inv) => inv.restaurantId === restaurantId && inv.id === invoiceId);
}

export function recordInvoicePrint(
  restaurantId: string,
  invoiceId: string,
  actorName: string,
  actorRole: string,
  method = 'BROWSER'
): { invoice: Invoice; isReprint: boolean } {
  const invoice = getInvoiceById(restaurantId, invoiceId);
  if (!invoice) throw new Error('Invoice not found.');
  const isReprint = invoice.printCount > 0;
  const nowIso = new Date().toISOString();
  invoice.printCount += 1;
  invoice.lastPrintedAt = nowIso;
  invoice.lastPrintedBy = actorName;
  invoice.updatedAt = nowIso;

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    isReprint ? 'Invoice Reprinted' : 'Invoice Printed',
    `${invoice.invoiceNumber} print #${invoice.printCount} via ${method}.`
  );
  return { invoice, isReprint };
}

export function voidInvoiceControlled(
  restaurantId: string,
  invoiceId: string,
  reason: string,
  issueCreditNote: boolean,
  actorName: string,
  actorRole: UserRole
): { invoice: Invoice; creditNote?: Invoice } {
  const invoice = getInvoiceById(restaurantId, invoiceId);
  if (!invoice) throw new Error('Invoice not found.');
  if (invoice.status === InvoiceStatus.VOIDED) {
    throw new Error('This invoice is already voided.');
  }
  if (invoice.status === InvoiceStatus.CREDIT_NOTE) {
    throw new Error('Cannot void a credit note.');
  }

  const restaurant = getRestaurantById(restaurantId)!;
  const now = new Date();
  const nowIso = now.toISOString();

  invoice.status = InvoiceStatus.VOIDED;
  invoice.voidReason = reason;
  invoice.voidedAt = nowIso;
  invoice.voidedBy = actorName;
  invoice.updatedAt = nowIso;

  let creditNote: Invoice | undefined;
  if (issueCreditNote && !invoice.isProforma) {
    const fiscalYear = getFiscalYearCode(now);
    const seq = nextInvoiceSequence(restaurantId, fiscalYear);
    creditNote = {
      ...invoice,
      id: generateId('inv'),
      invoiceNumber: formatInvoiceNumber(restaurant.slug, 'CN', seq, fiscalYear),
      sequenceNumber: seq,
      fiscalYear,
      status: InvoiceStatus.CREDIT_NOTE,
      isProforma: false,
      subtotal: -Math.abs(invoice.subtotal),
      discountAmount: -Math.abs(invoice.discountAmount),
      taxableAmount: -Math.abs(invoice.taxableAmount),
      serviceCharge: -Math.abs(invoice.serviceCharge),
      cgst: -Math.abs(invoice.cgst),
      sgst: -Math.abs(invoice.sgst),
      taxTotal: -Math.abs(invoice.taxTotal),
      grandTotal: -Math.abs(invoice.grandTotal),
      paymentStatus: PaymentStatus.REFUNDED,
      creditNoteForInvoiceId: invoice.id,
      creditNoteInvoiceNumber: invoice.invoiceNumber,
      voidReason: reason,
      voidedAt: undefined,
      voidedBy: undefined,
      printCount: 0,
      lastPrintedAt: undefined,
      lastPrintedBy: undefined,
      issuedBy: actorName,
      issuedAt: nowIso,
      updatedAt: nowIso,
    };
    db.invoices.unshift(creditNote);
    invoice.creditNoteInvoiceNumber = creditNote.invoiceNumber;
  }

  addAuditLog(
    restaurantId,
    actorName,
    actorRole,
    creditNote ? 'Invoice Voided & Credit Note Issued' : 'Invoice Voided',
    `${invoice.invoiceNumber} voided (${reason})${creditNote ? ` — issued ${creditNote.invoiceNumber}` : ''}.`
  );

  return { invoice, creditNote };
}

export function getBillingSummary(restaurantId: string): BillingSummary {
  const todayKey = getBusinessDateKey();
  const invs = db.invoices.filter((i) => i.restaurantId === restaurantId);
  const todayFinalized = invs.filter(
    (i) =>
      i.status === InvoiceStatus.FINALIZED &&
      !i.isProforma &&
      getBusinessDateKey(new Date(i.issuedAt)) === todayKey
  );
  const todayCredits = invs.filter(
    (i) =>
      i.status === InvoiceStatus.CREDIT_NOTE &&
      getBusinessDateKey(new Date(i.issuedAt)) === todayKey
  );

  const invoicedOrderIds = getActiveInvoicedOrderIds(restaurantId);
  const unpaidOrders = db.orders.filter(
    (o) =>
      o.restaurantId === restaurantId &&
      !o.archived &&
      o.status !== OrderStatus.CANCELLED &&
      o.status !== OrderStatus.REJECTED &&
      o.paymentStatus !== PaymentStatus.PAID &&
      !invoicedOrderIds.has(o.id)
  );

  return {
    dailyInvoicedSales: roundMoney(
      todayFinalized.reduce((s, i) => s + i.grandTotal, 0) +
        todayCredits.reduce((s, i) => s + i.grandTotal, 0)
    ),
    dailyTaxCollected: roundMoney(
      todayFinalized.reduce((s, i) => s + i.taxTotal, 0) +
        todayCredits.reduce((s, i) => s + i.taxTotal, 0)
    ),
    dailyCreditNotes: roundMoney(
      Math.abs(todayCredits.reduce((s, i) => s + i.grandTotal, 0))
    ),
    finalizedCount: invs.filter((i) => i.status === InvoiceStatus.FINALIZED && !i.isProforma).length,
    voidedCount: invs.filter((i) => i.status === InvoiceStatus.VOIDED).length,
    proformaCount: invs.filter((i) => i.status === InvoiceStatus.FINALIZED && i.isProforma).length,
    unpaidBillsCount: unpaidOrders.length,
    unpaidBillsTotal: roundMoney(unpaidOrders.reduce((s, o) => s + o.total, 0)),
  };
}

