import { z } from 'zod';
import {
  KitchenStation,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  UserRole,
} from '../types/restaurant.ts';

export const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(6).max(128),
});

export const orderItemInputSchema = z.object({
  menuItemId: z.string().min(1).max(120),
  quantity: z.number().int().min(1).max(50),
  specialInstructions: z.string().trim().max(240).optional(),
});

export const createOrderSchema = z.object({
  restaurantSlug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/),
  tableToken: z.string().trim().min(6).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  source: z.nativeEnum(OrderSource),
  items: z.array(orderItemInputSchema).min(1).max(40),
  specialInstructions: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(6).max(128),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().max(20).optional(),
});

export const updateOrderStatusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
  reason: z.string().trim().max(300).optional(),
});

export const updateOrderPaymentSchema = z.object({
  paymentStatus: z.nativeEnum(PaymentStatus),
  paymentMethod: z.nativeEnum(PaymentMethod).optional(),
  reference: z.string().trim().max(128).optional(),
  confirmReceived: z.boolean().optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const orderReasonSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const bulkArchiveSchema = z.object({
  orderIds: z.array(z.string().min(1).max(120)).min(1).max(100),
});

export const demoPaymentSchema = z.object({
  orderId: z.string().min(1).max(120),
  method: z.nativeEnum(PaymentMethod),
  idempotencyKey: z.string().trim().min(6).max(128),
});

export const menuItemSchema = z.object({
  categoryId: z.string().min(1).max(120),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).default(''),
  price: z.number().min(1).max(100000),
  isVeg: z.boolean(),
  isBestseller: z.boolean().default(false),
  available: z.boolean().default(true),
  prepMinutes: z.number().int().min(1).max(180).default(15),
  station: z.nativeEnum(KitchenStation),
  imageUrl: z.string().trim().max(500).optional().refine(
    (val) => !val || val.startsWith('/') || val.startsWith('https://') || val.startsWith('http://'),
    'Image URL must be relative or http(s)'
  ),
});

export const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(999).default(10),
  active: z.boolean().default(true),
});

export const tableSchema = z.object({
  number: z.number().int().min(1).max(500),
  label: z.string().trim().min(1).max(40),
  capacity: z.number().int().min(1).max(40).default(4),
  assignedWaiterId: z.string().max(120).optional(),
});

export const tablePatchSchema = z.object({
  number: z.number().int().min(1).max(500).optional(),
  label: z.string().trim().min(1).max(40).optional(),
  capacity: z.number().int().min(1).max(40).optional(),
  assignedWaiterId: z.string().max(120).optional(),
});

export const staffSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(180),
  role: z.enum([
    UserRole.RESTAURANT_OWNER,
    UserRole.RESTAURANT_ADMIN,
    UserRole.CASHIER,
    UserRole.WAITER,
    UserRole.CHEF,
  ]),
  password: z.string().min(8).max(128).optional(),
  assignedTableNumbers: z.array(z.number().int().min(1).max(500)).max(100).default([]),
  active: z.boolean().default(true),
});

export const restaurantSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  tagline: z.string().trim().max(180),
  location: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(30),
  email: z.string().trim().email().max(180),
  address: z.string().trim().max(300),
  openHours: z.string().trim().max(80),
  taxRate: z.number().min(0).max(30),
  currency: z.string().trim().min(1).max(8),
  currencySymbol: z.string().trim().min(1).max(5),
  allowGuestOrdering: z.boolean(),
});

export const feedbackSchema = z.object({
  restaurantSlug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/),
  tableToken: z.string().trim().min(6).max(128),
  orderId: z.string().max(120).optional(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).default(''),
});

export const createRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(60).regex(/^[a-z0-9-]+$/),
  location: z.string().trim().min(2).max(160),
  plan: z.enum(['STARTER', 'GROWTH', 'ENTERPRISE']).default('GROWTH'),
  taxRate: z.number().min(0).max(30).default(5),
});

const safeLogoDataUrl = z
  .string()
  .max(360_000, 'Logo image must be under 250 KB.')
  .refine(
    (val) =>
      val === '' ||
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(val) ||
      /^https?:\/\/[^\s"'<>]+$/.test(val),
    'Logo must be a valid PNG, JPEG, or WebP image.'
  );

export const billingSettingsSchema = z.object({
  paperWidth: z.enum(['58mm', '80mm']),
  logoDataUrl: safeLogoDataUrl.optional(),
  legalName: z.string().trim().min(2).max(140),
  address: z.string().trim().min(3).max(320),
  phone: z.string().trim().min(5).max(30),
  email: z.string().trim().email().max(180).or(z.literal('')).optional(),
  gstin: z
    .string()
    .trim()
    .max(20)
    .refine(
      (v) => v === '' || /^[0-9A-Za-z]{8,20}$/.test(v),
      'GSTIN/Tax ID must be 8–20 alphanumeric characters.'
    )
    .optional(),
  taxLabel: z.string().trim().min(1).max(24).default('GST'),
  taxRate: z.number().min(0).max(30),
  splitGst: z.boolean().default(true),
  taxInclusive: z.boolean().default(false),
  serviceChargeRate: z.number().min(0).max(20).default(0),
  invoicePrefix: z
    .string()
    .trim()
    .min(2)
    .max(8)
    .regex(/^[A-Za-z0-9]+$/, 'Prefix must be alphanumeric (2–8 chars).'),
  invoiceWorkflowMode: z.enum(['PAID_ONLY', 'ALLOW_UNPAID_PROFORMA']).default('PAID_ONLY'),
  footerMessage: z.string().trim().max(260).default('Thank you for dining with us!'),
  showLogo: z.boolean().default(true),
  showGstin: z.boolean().default(true),
  showOrderRefs: z.boolean().default(true),
  showTaxBreakdown: z.boolean().default(true),
  showPaymentDetails: z.boolean().default(true),
  compactMode: z.boolean().default(false),
  autoPrintOnPayment: z.boolean().default(false),
});

export const printerConfigSchema = z.object({
  printerName: z.string().trim().min(1).max(100),
  connectionType: z.enum(['BROWSER', 'LOCAL_BRIDGE', 'WEBUSB', 'WEBBLUETOOTH']),
  bridgeUrl: z
    .string()
    .trim()
    .max(240)
    .refine((val) => {
      if (!val) return true;
      try {
        const u = new URL(val);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'Bridge URL must start with http:// or https://')
    .optional(),
  paperWidth: z.enum(['58mm', '80mm']),
  encoding: z.enum(['UTF-8', 'CP437', 'CP1252', 'PC850']).default('UTF-8'),
  printDensity: z.number().int().min(1).max(15).default(8),
  autoPrint: z.boolean().default(false),
  cutPaper: z.boolean().default(true),
  openCashDrawer: z.boolean().default(false),
  copies: z.number().int().min(1).max(5).default(1),
});

export const createInvoiceSchema = z
  .object({
    orderIds: z.array(z.string().min(1).max(120)).min(1).max(50).optional(),
    tableId: z.string().min(1).max(120).optional(),
    discountAmount: z.number().min(0).max(100000).optional(),
    discountPercent: z.number().min(0).max(100).optional(),
    discountLabel: z.string().trim().max(80).optional(),
    allowProforma: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(6).max(128).optional(),
  })
  .refine((data) => Boolean(data.orderIds?.length || data.tableId), {
    message: 'Provide either orderIds or tableId to generate an invoice.',
  });

export const tableBillConfirmPaymentSchema = z.object({
  method: z.nativeEnum(PaymentMethod),
  reference: z.string().trim().max(128).optional(),
  confirmReceived: z.boolean().default(true),
  discountAmount: z.number().min(0).max(100000).optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  discountLabel: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const voidInvoiceSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a reason (at least 3 characters).').max(300),
  issueCreditNote: z.boolean().default(true),
});

