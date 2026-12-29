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
