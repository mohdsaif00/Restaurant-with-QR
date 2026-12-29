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
  categorySchema,
  createOrderSchema,
  createRestaurantSchema,
  demoPaymentSchema,
  feedbackSchema,
  loginSchema,
  menuItemSchema,
  restaurantSettingsSchema,
  staffSchema,
  tableSchema,
  updateOrderStatusSchema,
} from './src/lib/validation.ts';
import { OrderSource, UserRole } from './src/types/restaurant.ts';
import {
  createRateLimiter,
  requireAuth,
  requireRoles,
  revokeSessionToken,
  securityHeadersMiddleware,
  signSessionToken,
  verifyPassword,
  verifyRazorpaySignature,
  type AuthenticatedRequest,
} from './server/security.ts';
import {
  createOrderAuthoritative,
  createRestaurant,
  createTable,
  deleteCategory,
  deleteMenuItem,
  findStaffByEmail,
  getAnalytics,
  getAuditLogs,
  getCategories,
  getCustomers,
  getFeedback,
  getMenuItems,
  getOrders,
  getPayments,
  getPublicMenuByToken,
  getRestaurantById,
  getRestaurantBySlug,
  getRestaurants,
  getStaffMembers,
  getTablePublicDemoList,
  getTables,
  processDemoPayment,
  regenerateTableQrToken,
  requestTableBill,
  resetDemoDatabase,
  resetTableSession,
  submitFeedback,
  toggleRestaurantStatus,
  updateOrderStatus,
  updateRestaurantSettings,
  upsertCategory,
  upsertMenuItem,
  upsertStaffMember,
} from './server/store.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';

function resolveRestaurantId(req: AuthenticatedRequest): string {
  const requested =
    (typeof req.query.restaurantId === 'string' && req.query.restaurantId.trim()) ||
    (typeof req.headers['x-restaurant-id'] === 'string' && req.headers['x-restaurant-id'].trim()) ||
    '';

  if (req.auth?.role === UserRole.SUPER_ADMIN && requested) {
    const rest = getRestaurantById(requested);
    if (rest) return rest.id;
  }
  return req.auth!.restaurantId;
}

function safeError(res: express.Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: true,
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

  app.use(securityHeadersMiddleware);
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

  // --- WAITER & KITCHEN OPERATIONS ---
  app.get(
    '/api/ops/bootstrap',
    requireAuth,
    requireRoles(UserRole.WAITER, UserRole.CHEF, UserRole.RESTAURANT_ADMIN, UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res) => {
      const restaurantId = resolveRestaurantId(req);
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
    }
  );

  app.post(
    '/api/ops/orders',
    requireAuth,
    requireRoles(UserRole.WAITER, UserRole.RESTAURANT_ADMIN, UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res) => {
      const parsed = createOrderSchema.safeParse({
        ...req.body,
        source: OrderSource.WAITER,
      });
      if (!parsed.success) {
        safeError(res, 400, 'Please review the selected items and try again.');
        return;
      }
      const restaurantId = resolveRestaurantId(req);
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
    }
  );

  app.patch(
    '/api/ops/orders/:orderId/status',
    requireAuth,
    requireRoles(UserRole.CHEF, UserRole.WAITER, UserRole.RESTAURANT_ADMIN, UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res) => {
      const parsed = updateOrderStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        safeError(res, 400, 'Invalid status value.');
        return;
      }
      const restaurantId = resolveRestaurantId(req);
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
          req.auth!.role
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
    }
  );

  app.post(
    '/api/ops/tables/:tableId/request-bill',
    requireAuth,
    requireRoles(UserRole.WAITER, UserRole.RESTAURANT_ADMIN, UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res) => {
      const restaurantId = resolveRestaurantId(req);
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
    }
  );

  // --- ADMIN DASHBOARD ---
  const adminOnly = requireRoles(UserRole.RESTAURANT_ADMIN, UserRole.SUPER_ADMIN);

  app.get('/api/admin/overview', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const restaurantId = resolveRestaurantId(req);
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
    try {
      const restaurantId = resolveRestaurantId(req);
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
    try {
      const restaurantId = resolveRestaurantId(req);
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
    try {
      const restaurantId = resolveRestaurantId(req);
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
    try {
      const category = upsertCategory(
        resolveRestaurantId(req),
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
    try {
      deleteCategory(
        resolveRestaurantId(req),
        req.params.categoryId,
        req.auth!.name,
        req.auth!.role
      );
      res.json({ ok: true });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to delete category.');
    }
  });

  app.post('/api/admin/tables', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = tableSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid table details.');
      return;
    }
    try {
      const table = createTable(
        resolveRestaurantId(req),
        parsed.data,
        req.auth!.name,
        req.auth!.role
      );
      res.status(201).json({ table });
    } catch (error) {
      safeError(res, 400, error instanceof Error ? error.message : 'Unable to create table.');
    }
  });

  app.post(
    '/api/admin/tables/:tableId/rotate-qr',
    requireAuth,
    adminOnly,
    (req: AuthenticatedRequest, res) => {
      try {
        const restaurantId = resolveRestaurantId(req);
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
      try {
        const restaurantId = resolveRestaurantId(req);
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
    const restaurantId = resolveRestaurantId(req);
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

  app.post('/api/admin/payments/demo', requireAuth, adminOnly, (req: AuthenticatedRequest, res) => {
    const parsed = demoPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      safeError(res, 400, 'Invalid payment details.');
      return;
    }
    try {
      const restaurantId = resolveRestaurantId(req);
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
    try {
      const member = upsertStaffMember(
        resolveRestaurantId(req),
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
    try {
      const member = upsertStaffMember(
        resolveRestaurantId(req),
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
    try {
      const restaurant = updateRestaurantSettings(
        resolveRestaurantId(req),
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

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Restaurant OS server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Restaurant OS server:', err);
  process.exit(1);
});
