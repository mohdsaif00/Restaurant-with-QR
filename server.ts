import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import QRCode from 'qrcode';
import { Server as SocketIOServer } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import {
  billingSettingsSchema,
  bulkArchiveSchema,
  categorySchema,
  createInvoiceSchema,
  createOrderSchema,
  createRestaurantSchema,
  demoPaymentSchema,
  feedbackSchema,
  loginSchema,
  menuItemSchema,
  orderReasonSchema,
  printerConfigSchema,
  restaurantSettingsSchema,
  staffSchema,
  tableBillConfirmPaymentSchema,
  tablePatchSchema,
  tableSchema,
  updateOrderPaymentSchema,
  updateOrderStatusSchema,
  voidInvoiceSchema,
} from './src/lib/validation.ts';
import { OrderSource, OrderStatus, UserRole } from './src/types/restaurant.ts';
import {
  createRateLimiter,
  logEvent,
  requestIdMiddleware,
  requireAuth,
  requireRoles,
  revokeSessionToken,
  securityHeadersMiddleware,
  signSessionToken,
  verifyPassword,
  verifyRazorpaySignature,
  type AuthenticatedRequest,
  type RequestWithId,
} from './server/security.ts';
import {
  archiveOrder,
  bulkArchiveOrders,
  confirmTableSessionPayment,
  createOrderAuthoritative,
  createRestaurant,
  createTable,
  deleteCategory,
  deleteMenuItem,
  deleteOrderSafe,
  deleteTable,
  findStaffByEmail,
  generateInvoiceAuthoritative,
  getAnalytics,
  getAuditLogs,
  getBillingSettings,
  getBillingSummary,
  getCategories,
  getCustomers,
  getFeedback,
  getInvoiceById,
  getMenuItems,
  getOrderById,
  getOrders,
  getPayments,
  getPrinterConfig,
  getPublicMenuByToken,
  getPublicTableByNumber,
  getRestaurantById,
  getRestaurantBySlug,
  getRestaurants,
  getStaffMembers,
  getTableBillPreview,
  getTablePublicDemoList,
  getTables,
  processDemoPayment,
  queryInvoices,
  queryOrders,
  recordInvoicePrint,
  regenerateTableQrToken,
  requestTableBill,
  resetDemoDatabase,
  resetTableSession,
  submitFeedback,
  toggleRestaurantStatus,
  updateBillingSettings,
  updateOrderPayment,
  updateOrderStatus,
  updatePrinterConfig,
  updateRestaurantSettings,
  updateTable,
  upsertCategory,
  upsertMenuItem,
  upsertStaffMember,
  voidInvoiceControlled,
} from './server/store.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';

function resolveRestaurantId(req: AuthenticatedRequest): string | null {
  const requested =
    (typeof req.query.restaurantId === 'string' && req.query.restaurantId.trim()) ||
    (typeof req.headers['x-restaurant-id'] === 'string' && req.headers['x-restaurant-id'].trim()) ||
    '';

  if (requested) {
    if (req.auth?.role === UserRole.SUPER_ADMIN) {
      const rest = getRestaurantById(requested);
      return rest ? rest.id : null;
    }
    if (requested !== req.auth!.restaurantId) {
      return null;
    }
  }
  return req.auth!.restaurantId;
}

function getScopedRestaurantId(req: AuthenticatedRequest, res: express.Response): string | null {
  const restaurantId = resolveRestaurantId(req);
  if (!restaurantId) {
    safeError(res, 403, 'Access denied for this restaurant.');
    return null;
  }
  return restaurantId;
}

function safeError(res: express.Response, status: number, message: string, requestId?: string): void {
  res.status(status).json(requestId ? { error: message, requestId } : { error: message });
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) origins.add(appUrl.replace(/\/+$/, ''));
  const extra = process.env.CORS_ORIGINS?.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean) || [];
  for (const o of extra) origins.add(o);
  return origins;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = getAllowedOrigins();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || !isProduction || allowedOrigins.has(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: false,
    },
    transports: ['websocket', 'polling'],
  });

  // Real-time room isolation
  io.on('connection', (socket) => {
    socket.on('join:restaurant', (slug: unknown) => {
      if (typeof slug === 'string' && /^[a-z0-9-]{2,80}$/.test(slug)) {
        socket.join(`restaurant:${slug}`);
      }
    });
    socket.on('join:kitchen', (slug: unknown) => {
      if (typeof slug === 'string' && /^[a-z0-9-]{2,80}$/.test(slug)) {
        socket.join(`kitchen:${slug}`);
        socket.join(`restaurant:${slug}`);
      }
    });
    socket.on('join:table', (payload: unknown) => {
      if (
        payload &&
        typeof payload === 'object' &&
        'tableToken' in payload &&
        typeof (payload as { tableToken: unknown }).tableToken === 'string'
      ) {
        const token = (payload as { tableToken: string }).tableToken;
        if (/^[a-zA-Z0-9_-]{6,128}$/.test(token)) {
          socket.join(`table:${token}`);
        }
      }
    });
  });

  app.use(requestIdMiddleware);
  app.use(securityHeadersMiddleware);
  app.use((req: RequestWithId, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const sameOrigin = origin && (origin === `${req.protocol}://${req.get('host')}`);
    if (origin && (sameOrigin || allowedOrigins.has(origin) || !isProduction)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Restaurant-Id, X-Request-Id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    const startMs = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api/')) {
        logEvent('info', 'http_request', {
          requestId: req.requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          ms: Date.now() - startMs,
        });
      }
    });
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  const loginLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 15,
    keyPrefix: 'login',
  });
  const publicLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 120,
    keyPrefix: 'public',
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', demoMode: process.env.DEMO_MODE !== 'false' });
  });

  // --- AUTH ---
  app.post('/api/auth/login', loginLimiter, (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Please enter a valid email and password.');
      return;
    }
    const account = findStaffByEmail(parsed.data.email);
    if (!account || !account.active || !verifyPassword(parsed.data.password, account.passwordHash)) {
      safeError(res, 401, 'Invalid email or password.');
      return;
    }
    const restaurant = getRestaurantById(account.restaurantId);
    if (!restaurant || (restaurant.status !== 'ACTIVE' && account.role !== UserRole.SUPER_ADMIN)) {
      safeError(res, 403, 'Restaurant account is currently inactive.');
      return;
    }

    const { token, expiresAt } = signSessionToken({
      sub: account.id,
      name: account.name,
      email: account.email,
      role: account.role,
      restaurantId: account.restaurantId,
      restaurantSlug: restaurant.slug,
      assignedTableNumbers: account.assignedTableNumbers,
    });

    res.json({
      token,
      expiresAt,
      user: {
        id: account.id,
        name: account.name,
        email: account.email,
        role: account.role,
        restaurantId: account.restaurantId,
        restaurantSlug: restaurant.slug,
        assignedTableNumbers: account.assignedTableNumbers,
      },
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    res.json({
      user: {
        id: auth.sub,
        name: auth.name,
        email: auth.email,
        role: auth.role,
        restaurantId: auth.restaurantId,
        restaurantSlug: auth.restaurantSlug,
        assignedTableNumbers: auth.assignedTableNumbers,
      },
    });
  });

  app.post('/api/auth/refresh', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const restaurant = getRestaurantById(auth.restaurantId);
    if (!restaurant || (restaurant.status !== 'ACTIVE' && auth.role !== UserRole.SUPER_ADMIN)) {
      safeError(res, 403, 'Restaurant account is currently inactive.');
      return;
    }
    const { token, expiresAt } = signSessionToken({
      sub: auth.sub,
      name: auth.name,
      email: auth.email,
      role: auth.role,
      restaurantId: auth.restaurantId,
      restaurantSlug: restaurant.slug,
      assignedTableNumbers: auth.assignedTableNumbers,
    });
    res.json({
      token,
      expiresAt,
      user: {
        id: auth.sub,
        name: auth.name,
        email: auth.email,
        role: auth.role,
        restaurantId: auth.restaurantId,
        restaurantSlug: restaurant.slug,
        assignedTableNumbers: auth.assignedTableNumbers,
      },
    });
  });

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    const header = req.headers.authorization || '';
    const token = header.slice('Bearer '.length).trim();
    if (token) revokeSessionToken(token);
    res.json({ ok: true });
  });

  // --- PUBLIC RESTAURANT & QR MENU ---
  app.get('/api/public/restaurants/:slug/tables', publicLimiter, (req, res) => {
    const slug = req.params.slug;
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) {
      safeError(res, 400, 'Invalid restaurant slug.');
      return;
    }
    const restaurant = getRestaurantBySlug(slug);
    if (!restaurant || restaurant.status !== 'ACTIVE') {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    res.json({
      restaurant: {
        id: restaurant.id,
        slug: restaurant.slug,
        name: restaurant.name,
        tagline: restaurant.tagline,
        location: restaurant.location,
        currencySymbol: restaurant.currencySymbol,
        taxRate: restaurant.taxRate,
        openHours: restaurant.openHours,
      },
      tables: getTablePublicDemoList(slug),
    });
  });

  app.get('/api/public/menu/:slug/:tableToken', publicLimiter, (req, res) => {
    const { slug, tableToken } = req.params;
    if (!/^[a-z0-9-]{2,80}$/.test(slug) || !/^[a-zA-Z0-9_-]{6,128}$/.test(tableToken)) {
      safeError(res, 400, 'Invalid QR code link.');
      return;
    }
    const data = getPublicMenuByToken(slug, tableToken);
    if (!data) {
      safeError(res, 404, 'This table QR code is invalid or has been revoked.');
      return;
    }
    res.json(data);
  });

  app.get('/api/public/menu-by-number/:slug/:tableNumber', publicLimiter, (req, res) => {
    const { slug, tableNumber } = req.params;
    const num = Number(tableNumber);
    if (!/^[a-z0-9-]{2,80}$/.test(slug) || !Number.isInteger(num) || num < 1 || num > 999) {
      safeError(res, 400, 'Invalid restaurant or table number.');
      return;
    }
    const table = getPublicTableByNumber(slug, num);
    if (!table) {
      safeError(res, 404, `Table ${num} was not found for this restaurant.`);
      return;
    }
    const data = getPublicMenuByToken(slug, table.qrToken);
    if (!data) {
      safeError(res, 404, 'Menu is currently unavailable.');
      return;
    }
    res.json(data);
  });

  app.post('/api/public/orders', publicLimiter, (req, res) => {
    const parsed = createOrderSchema.safeParse({
      ...req.body,
      source: OrderSource.QR,
    });
    if (!parsed.success) {
      safeError(res, 400, 'Please check your order items and try again.');
      return;
    }
    try {
      const result = createOrderAuthoritative({
        ...parsed.data,
        source: OrderSource.QR,
        createdBy: parsed.data.customerName?.trim()
          ? `${parsed.data.customerName.trim()} (QR)`
          : 'Guest (QR)',
      });
      if (!result.duplicate) {
        io.to(`kitchen:${result.restaurant.slug}`).emit('order:created', result.order);
        io.to(`restaurant:${result.restaurant.slug}`).emit('table:updated', result.table);
        io.to(`table:${result.table.qrToken}`).emit('order:created', result.order);
      }
      res.status(result.duplicate ? 200 : 201).json({
        order: result.order,
        duplicate: result.duplicate,
      });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to place order.');
    }
  });

  app.post('/api/public/bill-request/:slug/:tableToken', publicLimiter, (req, res) => {
    const result = requestTableBill(req.params.slug, req.params.tableToken);
    if (!result) {
      safeError(res, 404, 'Invalid table QR code.');
      return;
    }
    io.to(`restaurant:${result.restaurant.slug}`).emit('table:updated', result.table);
    io.to(`restaurant:${result.restaurant.slug}`).emit('bill:requested', {
      tableId: result.table.id,
      tableNumber: result.table.number,
      tableLabel: result.table.label,
      at: new Date().toISOString(),
    });
    res.json({ ok: true, table: result.table });
  });

  app.post('/api/public/feedback', publicLimiter, (req, res) => {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Please provide a valid rating (1–5).');
      return;
    }
    try {
      const entry = submitFeedback(parsed.data);
      res.status(201).json({ feedback: entry });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to save feedback.');
    }
  });

  // --- ROLE GROUPS ---
  const opsBootstrapRoles = requireRoles(
    UserRole.WAITER,
    UserRole.CHEF,
    UserRole.CASHIER,
    UserRole.RESTAURANT_ADMIN,
    UserRole.RESTAURANT_OWNER,
    UserRole.SUPER_ADMIN
  );
  const waiterRoles = requireRoles(
    UserRole.WAITER,
    UserRole.RESTAURANT_ADMIN,
    UserRole.RESTAURANT_OWNER,
    UserRole.SUPER_ADMIN
  );
  const kitchenRoles = requireRoles(
    UserRole.CHEF,
    UserRole.RESTAURANT_ADMIN,
    UserRole.RESTAURANT_OWNER,
    UserRole.SUPER_ADMIN
  );
  const statusRoles = requireRoles(
    UserRole.CHEF,
    UserRole.WAITER,
    UserRole.RESTAURANT_ADMIN,
    UserRole.RESTAURANT_OWNER,
    UserRole.SUPER_ADMIN
  );
  const paymentRoles = requireRoles(
    UserRole.CASHIER,
    UserRole.RESTAURANT_ADMIN,
    UserRole.RESTAURANT_OWNER,
    UserRole.SUPER_ADMIN
  );
  const adminOnly = requireRoles(
    UserRole.RESTAURANT_OWNER,
    UserRole.RESTAURANT_ADMIN,
    UserRole.SUPER_ADMIN
  );

  // --- WAITER, CASHIER & KITCHEN OPERATIONS ---
  app.get('/api/ops/bootstrap', requireAuth, opsBootstrapRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant) {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    res.json({
      restaurant,
      categories: getCategories(restaurantId),
      items: getMenuItems(restaurantId),
      tables: getTables(restaurantId),
      orders: getOrders(restaurantId),
    });
  });

  app.get('/api/orders', requireAuth, opsBootstrapRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const tableNumRaw = req.query.tableNumber ? Number(req.query.tableNumber) : undefined;
    const archivedRaw = String(req.query.archived || 'exclude');
    const archived =
      archivedRaw === 'only' || archivedRaw === 'include' ? archivedRaw : 'exclude';
    const result = queryOrders(restaurantId, {
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      tableNumber: tableNumRaw && Number.isInteger(tableNumRaw) ? tableNumRaw : undefined,
      paymentMethod:
        typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      archived,
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 50,
    });
    res.json(result);
  });

  app.get('/api/orders/:orderId', requireAuth, opsBootstrapRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const order = getOrderById(restaurantId, req.params.orderId);
    if (!order) {
      safeError(res, 404, 'Order not found.');
      return;
    }
    res.json({ order });
  });

  app.get('/api/kitchen/orders', requireAuth, kitchenRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const orders = getOrders(restaurantId).filter((o) => !o.archived);
    res.json({ orders });
  });

  const handleOrderStatusPatch = (req: AuthenticatedRequest, res: express.Response) => {
    const parsed = updateOrderStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid status value.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant) {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    try {
      const { order, table } = updateOrderStatus(
        restaurantId,
        req.params.orderId,
        parsed.data.status,
        req.auth!.name,
        req.auth!.role,
        parsed.data.reason
      );
      io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', order);
      if (table) {
        io.to(`restaurant:${restaurant.slug}`).emit('table:updated', table);
        io.to(`table:${table.qrToken}`).emit('order:status_changed', order);
      }
      res.json({ order, table });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Status update failed.');
    }
  };

  app.post('/api/ops/orders', requireAuth, waiterRoles, (req: AuthenticatedRequest, res) => {
    const parsed = createOrderSchema.safeParse({
      ...req.body,
      source: OrderSource.WAITER,
    });
    if (!parsed.success) {
      safeError(res, 400, 'Please review the selected items and try again.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant || restaurant.slug !== parsed.data.restaurantSlug) {
      safeError(res, 403, 'Access denied for this restaurant.');
      return;
    }
    try {
      const result = createOrderAuthoritative({
        ...parsed.data,
        source: OrderSource.WAITER,
        createdBy: req.auth!.name,
      });
      if (!result.duplicate) {
        io.to(`kitchen:${result.restaurant.slug}`).emit('order:created', result.order);
        io.to(`restaurant:${result.restaurant.slug}`).emit('table:updated', result.table);
        io.to(`table:${result.table.qrToken}`).emit('order:created', result.order);
      }
      res.status(result.duplicate ? 200 : 201).json({ order: result.order });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to submit order.');
    }
  });

  app.patch('/api/ops/orders/:orderId/status', requireAuth, statusRoles, handleOrderStatusPatch);
  app.patch('/api/kitchen/orders/:orderId/status', requireAuth, kitchenRoles, handleOrderStatusPatch);

  app.post('/api/ops/orders/:orderId/reject', requireAuth, kitchenRoles, (req: AuthenticatedRequest, res) => {
    const parsed = orderReasonSchema.safeParse(req.body || {});
    if (!parsed.success) {
      safeError(res, 400, 'Invalid rejection reason.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant) {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    try {
      const { order, table } = updateOrderStatus(
        restaurantId,
        req.params.orderId,
        OrderStatus.REJECTED,
        req.auth!.name,
        req.auth!.role,
        parsed.data.reason
      );
      io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', order);
      if (table) {
        io.to(`restaurant:${restaurant.slug}`).emit('table:updated', table);
        io.to(`table:${table.qrToken}`).emit('order:status_changed', order);
      }
      res.json({ order, table });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to reject order.');
    }
  });

  app.post('/api/ops/orders/:orderId/cancel', requireAuth, waiterRoles, (req: AuthenticatedRequest, res) => {
    const parsed = orderReasonSchema.safeParse(req.body || {});
    if (!parsed.success) {
      safeError(res, 400, 'Invalid cancellation reason.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant) {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    try {
      const { order, table } = updateOrderStatus(
        restaurantId,
        req.params.orderId,
        OrderStatus.CANCELLED,
        req.auth!.name,
        req.auth!.role,
        parsed.data.reason
      );
      io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', order);
      if (table) {
        io.to(`restaurant:${restaurant.slug}`).emit('table:updated', table);
        io.to(`table:${table.qrToken}`).emit('order:status_changed', order);
      }
      res.json({ order, table });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to cancel order.');
    }
  });

  app.patch('/api/ops/orders/:orderId/payment', requireAuth, paymentRoles, (req: AuthenticatedRequest, res) => {
    const parsed = updateOrderPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid payment update payload.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant) {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    try {
      const result = updateOrderPayment(
        restaurantId,
        req.params.orderId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', result.order);
      res.json(result);
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to update payment.');
    }
  });

  app.post('/api/ops/orders/:orderId/archive', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant) {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    const archived = req.body?.archived !== false;
    try {
      const order = archiveOrder(
        restaurantId,
        req.params.orderId,
        archived,
        req.auth!.name,
        req.auth!.role
      );
      io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', order);
      res.json({ order });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to archive order.');
    }
  });

  app.post('/api/ops/tables/:tableId/request-bill', requireAuth, waiterRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    const table = getTables(restaurantId).find((t) => t.id === req.params.tableId);
    if (!restaurant || !table) {
      safeError(res, 404, 'Table not found.');
      return;
    }
    const result = requestTableBill(restaurant.slug, table.qrToken);
    if (result) {
      io.to(`restaurant:${restaurant.slug}`).emit('table:updated', result.table);
      io.to(`restaurant:${restaurant.slug}`).emit('bill:requested', {
        tableId: result.table.id,
        tableNumber: result.table.number,
        tableLabel: result.table.label,
        at: new Date().toISOString(),
      });
    }
    res.json({ ok: true, table: result?.table });
  });

  // --- ANALYTICS ---
  app.get('/api/analytics/overview', requireAuth, paymentRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    res.json({ analytics: getAnalytics(restaurantId) });
  });

  app.get('/api/analytics/sales', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const analytics = getAnalytics(restaurantId);
    res.json({
      totalRevenue: analytics.totalRevenue,
      averageOrderValue: analytics.averageOrderValue,
      dailySales: analytics.dailySales,
      categorySales: analytics.categorySales,
      paymentBreakdown: analytics.paymentBreakdown,
    });
  });

  app.get('/api/analytics/orders', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const analytics = getAnalytics(restaurantId);
    res.json({
      todaysOrders: analytics.todaysOrders,
      pendingOrders: analytics.pendingOrders,
      completedOrders: analytics.completedOrders,
      sourceBreakdown: analytics.sourceBreakdown,
      topItems: analytics.topItems,
    });
  });

  // --- ADMIN DASHBOARD ---
  app.get('/api/admin/overview', requireAuth, paymentRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    if (!restaurant) {
      safeError(res, 404, 'Restaurant not found.');
      return;
    }
    res.json({
      restaurant,
      analytics: getAnalytics(restaurantId),
      categories: getCategories(restaurantId),
      items: getMenuItems(restaurantId),
      tables: getTables(restaurantId),
      orders: getOrders(restaurantId),
      payments: getPayments(restaurantId),
      staff: getStaffMembers(restaurantId),
      customers: getCustomers(restaurantId),
      feedback: getFeedback(restaurantId),
      auditLogs: getAuditLogs(restaurantId),
      restaurants: req.auth!.role === UserRole.SUPER_ADMIN ? getRestaurants() : [restaurant],
    });
  });

  app.post('/api/admin/menu-items', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = menuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Please fill in all required menu item fields correctly.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const item = upsertMenuItem(restaurantId, parsed.data, req.auth!.name, req.auth!.role);
      const restaurant = getRestaurantById(restaurantId);
      if (restaurant) io.to(`restaurant:${restaurant.slug}`).emit('menu:updated', item);
      res.status(201).json({ item });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to add item.');
    }
  });

  app.put('/api/admin/menu-items/:itemId', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = menuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid menu item payload.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const item = upsertMenuItem(
        restaurantId,
        parsed.data,
        req.auth!.name,
        req.auth!.role,
        req.params.itemId
      );
      const restaurant = getRestaurantById(restaurantId);
      if (restaurant) io.to(`restaurant:${restaurant.slug}`).emit('menu:updated', item);
      res.json({ item });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to update item.');
    }
  });

  app.delete('/api/admin/menu-items/:itemId', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      deleteMenuItem(restaurantId, req.params.itemId, req.auth!.name, req.auth!.role);
      res.json({ ok: true });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to delete item.');
    }
  });

  app.post('/api/admin/categories', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid category details.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const category = upsertCategory(
        restaurantId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      res.status(201).json({ category });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to create category.');
    }
  });

  app.delete('/api/admin/categories/:categoryId', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      deleteCategory(
        restaurantId,
        req.params.categoryId,
        req.auth!.name,
        req.auth!.role
      );
      res.json({ ok: true });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to delete category.');
    }
  });

  app.post('/api/admin/orders/bulk-archive', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = bulkArchiveSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Please select at least one order to archive.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const result = bulkArchiveOrders(
      restaurantId,
      parsed.data.orderIds,
      req.auth!.name,
      req.auth!.role
    );
    res.json(result);
  });

  app.delete('/api/admin/orders/:orderId', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const result = deleteOrderSafe(
        restaurantId,
        req.params.orderId,
        req.auth!.name,
        req.auth!.role
      );
      const restaurant = getRestaurantById(restaurantId);
      if (restaurant) io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', result.order);
      res.json(result);
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to delete order.');
    }
  });

  app.post('/api/admin/tables', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = tableSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid table details.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const table = createTable(
        restaurantId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      res.status(201).json({ table });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to create table.');
    }
  });

  app.patch('/api/admin/tables/:tableId', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = tablePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid table update details.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const table = updateTable(
        restaurantId,
        req.params.tableId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      res.json({ table });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to update table.');
    }
  });

  app.delete('/api/admin/tables/:tableId', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      deleteTable(restaurantId, req.params.tableId, req.auth!.name, req.auth!.role);
      res.json({ ok: true });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to delete table.');
    }
  });

  app.post(
    '/api/admin/tables/:tableId/rotate-qr',
    requireAuth,
    adminOnly,
    (req: AuthenticatedRequest, res) => {
      const restaurantId = getScopedRestaurantId(req, res);
      if (!restaurantId) return;
      try {
        const table = regenerateTableQrToken(
          restaurantId,
          req.params.tableId,
          req.auth!.name,
          req.auth!.role
        );
        res.json({ table });
      } catch (error) {
        safeError(res, 400, error instanceof Error ? error.message : 'Unable to regenerate QR token.');
      }
    }
  );

  app.post(
    '/api/admin/tables/:tableId/reset-session',
    requireAuth,
    adminOnly,
    (req: AuthenticatedRequest, res) => {
      const restaurantId = getScopedRestaurantId(req, res);
      if (!restaurantId) return;
      try {
        const table = resetTableSession(
          restaurantId,
          req.params.tableId,
          req.auth!.name,
          req.auth!.role
        );
        const restaurant = getRestaurantById(restaurantId);
        if (restaurant) io.to(`restaurant:${restaurant.slug}`).emit('table:updated', table);
        res.json({ table });
      } catch (error) {
        safeError(res, 400, error instanceof Error ? error.message : 'Unable to reset session.');
      }
    }
  );

  app.get('/api/admin/tables/:tableId/qr', requireAuth, adminOnly, async (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const restaurant = getRestaurantById(restaurantId);
    const table = getTables(restaurantId).find((t) => t.id === req.params.tableId);
    if (!restaurant || !table) {
      safeError(res, 404, 'Table not found.');
      return;
    }
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const targetUrl = `${baseUrl}/?menu=${encodeURIComponent(restaurant.slug)}&table=${encodeURIComponent(table.qrToken)}`;
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: 360,
      margin: 2,
      color: { dark: '#18181b', light: '#ffffff' },
    });
    res.json({ url: targetUrl, dataUrl, table });
  });

  app.post('/api/admin/payments/demo', requireAuth, paymentRoles, (req: AuthenticatedRequest, res) => {
    const parsed = demoPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid payment details.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const result = processDemoPayment(
        restaurantId,
        parsed.data.orderId,
        parsed.data.method,
        parsed.data.idempotencyKey,
        req.auth!.name,
        req.auth!.role
      );
      const restaurant = getRestaurantById(restaurantId);
      if (restaurant) {
        io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', result.order);
      }
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Payment processing failed.');
    }
  });

  app.post('/api/admin/payments/razorpay/verify', requireAuth, adminOnly, (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body ?? {};
    if (
      typeof razorpay_order_id !== 'string' ||
      typeof razorpay_payment_id !== 'string' ||
      typeof razorpay_signature !== 'string'
    ) {
      safeError(res, 400, 'Missing Razorpay verification fields.');
      return;
    }
    if (!process.env.RAZORPAY_KEY_SECRET) {
      safeError(res, 503, 'Razorpay test secret is not configured. Use Demo Payment mode instead.');
      return;
    }
    const valid = verifyRazorpaySignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    );
    if (!valid) {
      safeError(res, 400, 'Invalid Razorpay signature.');
      return;
    }
    res.json({ verified: true });
  });

  app.post('/api/admin/staff', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid staff account details.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const member = upsertStaffMember(
        restaurantId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      res.status(201).json({ staff: member });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to add staff.');
    }
  });

  app.put('/api/admin/staff/:staffId', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid staff update details.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const member = upsertStaffMember(
        restaurantId,
        parsed.data,
        req.auth!.name,
        req.auth!.role,
        req.params.staffId
      );
      res.json({ staff: member });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to update staff.');
    }
  });

  app.put('/api/admin/settings', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = restaurantSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Please verify all restaurant settings fields.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const restaurant = updateRestaurantSettings(
        restaurantId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      res.json({ restaurant });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to update settings.');
    }
  });

  app.post('/api/admin/reset-demo', requireAuth, adminOnly, (_req, res) => {
    if (process.env.DEMO_MODE === 'false') {
      safeError(res, 403, 'Demo reset is disabled outside demo mode.');
      return;
    }
    resetDemoDatabase();
    res.json({ ok: true });
  });

  // --- POS BILLING, INVOICES & THERMAL PRINTER CONFIG ---
  const billingAccessRoles = requireRoles(
    UserRole.WAITER,
    UserRole.CASHIER,
    UserRole.RESTAURANT_ADMIN,
    UserRole.RESTAURANT_OWNER,
    UserRole.SUPER_ADMIN
  );

  app.get('/api/billing/settings', requireAuth, billingAccessRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    res.json({ settings: getBillingSettings(restaurantId) });
  });

  app.put('/api/billing/settings', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = billingSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, parsed.error.issues[0]?.message || 'Invalid billing settings.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const settings = updateBillingSettings(
      restaurantId,
      parsed.data,
      req.auth!.name,
      req.auth!.role
    );
    res.json({ settings });
  });

  app.get('/api/billing/printer', requireAuth, billingAccessRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    res.json({ printer: getPrinterConfig(restaurantId) });
  });

  app.put('/api/billing/printer', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = printerConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, parsed.error.issues[0]?.message || 'Invalid printer configuration.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const printer = updatePrinterConfig(
      restaurantId,
      parsed.data,
      req.auth!.name,
      req.auth!.role
    );
    res.json({ printer });
  });

  app.get('/api/billing/summary', requireAuth, paymentRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    res.json({ summary: getBillingSummary(restaurantId) });
  });

  app.get('/api/billing/invoices', requireAuth, paymentRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const invoices = queryInvoices(restaurantId, {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      paymentStatus:
        typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });
    res.json({ invoices });
  });

  app.get('/api/billing/invoices/:invoiceId', requireAuth, billingAccessRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const invoice = getInvoiceById(restaurantId, req.params.invoiceId);
    if (!invoice) {
      safeError(res, 404, 'Invoice not found.');
      return;
    }
    res.json({ invoice });
  });

  app.post('/api/billing/invoices', requireAuth, billingAccessRoles, (req: AuthenticatedRequest, res) => {
    const parsed = createInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, parsed.error.issues[0]?.message || 'Invalid invoice request.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const result = generateInvoiceAuthoritative(
        restaurantId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      const restaurant = getRestaurantById(restaurantId);
      if (restaurant && !result.duplicate) {
        io.to(`restaurant:${restaurant.slug}`).emit('table:updated', { id: result.invoice.tableId });
      }
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to generate invoice.';
      const status = msg.includes('already has a finalized') ? 409 : 400;
      safeError(res, status, msg);
    }
  });

  app.post('/api/billing/invoices/:invoiceId/print', requireAuth, billingAccessRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const methodRaw = typeof req.body?.method === 'string' ? req.body.method.toUpperCase().slice(0, 24) : 'BROWSER';
    try {
      const result = recordInvoicePrint(
        restaurantId,
        req.params.invoiceId,
        req.auth!.name,
        req.auth!.role,
        methodRaw
      );
      res.json(result);
    } catch (error) {
      safeError(res, 404, error instanceof Error ? error.message : 'Invoice not found.');
    }
  });

  app.post('/api/billing/invoices/:invoiceId/void', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = voidInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, parsed.error.issues[0]?.message || 'Please provide a valid void reason.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const result = voidInvoiceControlled(
        restaurantId,
        req.params.invoiceId,
        parsed.data.reason,
        parsed.data.issueCreditNote,
        req.auth!.name,
        req.auth!.role
      );
      res.json(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to void invoice.';
      safeError(res, msg.toLowerCase().includes('not found') ? 404 : 400, msg);
    }
  });

  app.get('/api/billing/tables/:tableId/preview', requireAuth, billingAccessRoles, (req: AuthenticatedRequest, res) => {
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    const discountAmount = req.query.discountAmount ? Number(req.query.discountAmount) : undefined;
    const discountPercent = req.query.discountPercent ? Number(req.query.discountPercent) : undefined;
    try {
      const preview = getTableBillPreview(restaurantId, req.params.tableId, {
        discountAmount: Number.isFinite(discountAmount) ? discountAmount : undefined,
        discountPercent: Number.isFinite(discountPercent) ? discountPercent : undefined,
      });
      res.json({ preview, settings: getBillingSettings(restaurantId) });
    } catch (error) {
      safeError(res, 404, error instanceof Error ? error.message : 'Table not found.');
    }
  });

  app.post('/api/billing/tables/:tableId/confirm-payment', requireAuth, billingAccessRoles, (req: AuthenticatedRequest, res) => {
    const parsed = tableBillConfirmPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, parsed.error.issues[0]?.message || 'Invalid table payment payload.');
      return;
    }
    const restaurantId = getScopedRestaurantId(req, res);
    if (!restaurantId) return;
    try {
      const result = confirmTableSessionPayment(
        restaurantId,
        req.params.tableId,
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      const restaurant = getRestaurantById(restaurantId);
      if (restaurant) {
        for (const o of result.orders) {
          io.to(`restaurant:${restaurant.slug}`).emit('order:status_changed', o);
        }
        io.to(`restaurant:${restaurant.slug}`).emit('table:updated', result.table);
      }
      res.json(result);
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to confirm table payment.');
    }
  });

  // --- SUPER ADMIN ---
  app.post(
    '/api/superadmin/restaurants',
    requireAuth,
    requireRoles(UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res) => {
      const parsed = createRestaurantSchema.safeParse(req.body);
      if (!parsed.success) {
        safeError(res, 400, 'Invalid restaurant tenant details.');
        return;
      }
      try {
        const restaurant = createRestaurant({
          ...parsed.data,
          actorName: req.auth!.name,
          actorRole: req.auth!.role,
        });
        res.status(201).json({ restaurant });
      } catch (error) {
        safeError(res, 400, error instanceof Error ? error.message : 'Unable to create tenant.');
      }
    }
  );

  app.patch(
    '/api/superadmin/restaurants/:id/status',
    requireAuth,
    requireRoles(UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res) => {
      const status = req.body?.status;
      if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
        safeError(res, 400, 'Invalid status value.');
        return;
      }
      try {
        const restaurant = toggleRestaurantStatus(
          req.params.id,
          status,
          req.auth!.name,
          req.auth!.role
        );
        res.json({ restaurant });
      } catch (error) {
        safeError(res, 400, error instanceof Error ? error.message : 'Unable to update tenant.');
      }
    }
  );

  // --- VITE / STATIC FRONTEND ---
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        safeError(res, 404, 'API endpoint not found.');
        return;
      }
      if (req.path === '/order' || req.path === '/order/' || req.path === '/menu.html') {
        const menuFile = path.join(distPath, 'menu.html');
        if (fs.existsSync(menuFile)) {
          res.sendFile(menuFile);
          return;
        }
      }
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  // Global Express error handler (prevents leaking stack traces to clients)
  app.use((err: unknown, req: RequestWithId, res: express.Response, _next: express.NextFunction) => {
    logEvent('error', 'unhandled_error', {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      message: err instanceof Error ? err.message : 'Unknown error',
    });
    if (!res.headersSent) {
      safeError(res, 500, 'An unexpected server error occurred.', req.requestId);
    }
  });

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    logEvent('info', 'server_started', { port, mode: isProduction ? 'production' : 'development' });
  });
}

startServer().catch((err) => {
  console.error('Failed to start Restaurant OS server:', err);
  process.exit(1);
});
