export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  RESTAURANT_OWNER = 'RESTAURANT_OWNER',
  RESTAURANT_ADMIN = 'RESTAURANT_ADMIN',
  CASHIER = 'CASHIER',
  WAITER = 'WAITER',
  CHEF = 'CHEF',
  CUSTOMER = 'CUSTOMER',
}

export enum OrderStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  PREPARING = 'PREPARING',
  READY = 'READY',
  SERVED = 'SERVED',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentStatus {
  UNPAID = 'UNPAID',
  PENDING = 'PENDING',
  PAID = 'PAID',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

export enum PaymentMethod {
  CASH = 'CASH',
  UPI = 'UPI',
  ONLINE = 'ONLINE',
  CARD = 'CARD',
  RAZORPAY_TEST = 'RAZORPAY_TEST',
}

export enum OrderSource {
  QR = 'QR',
  WAITER = 'WAITER',
}

export enum TableStatus {
  AVAILABLE = 'AVAILABLE',
  OCCUPIED = 'OCCUPIED',
  BILL_REQUESTED = 'BILL_REQUESTED',
}

export enum KitchenStation {
  TANDOOR = 'TANDOOR',
  MAIN = 'MAIN',
  CHINESE = 'CHINESE',
  PIZZA = 'PIZZA',
  BEVERAGE = 'BEVERAGE',
  DESSERT = 'DESSERT',
}

export type SubscriptionPlan = 'STARTER' | 'GROWTH' | 'ENTERPRISE';

export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  location: string;
  currency: string;
  currencySymbol: string;
  taxRate: number; // e.g. 5 for 5%
  status: 'ACTIVE' | 'SUSPENDED';
  plan: SubscriptionPlan;
  phone: string;
  email: string;
  address: string;
  openHours: string;
  allowGuestOrdering: boolean;
  demoMode: boolean;
  createdAt: string;
}

export interface MenuCategory {
  id: string;
  restaurantId: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  isVeg: boolean;
  isBestseller: boolean;
  available: boolean;
  prepMinutes: number;
  station: KitchenStation;
  imageUrl?: string;
}

export interface DiningTable {
  id: string;
  restaurantId: string;
  number: number;
  label: string;
  capacity: number;
  qrToken: string;
  status: TableStatus;
  assignedWaiterId?: string;
  sessionId?: string;
  sessionStartedAt?: string;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  isVeg: boolean;
  station: KitchenStation;
  specialInstructions?: string;
}

export interface OrderStatusHistoryEntry {
  status: OrderStatus;
  changedBy: string;
  at: string;
}

export interface Order {
  id: string;
  restaurantId: string;
  orderNumber: string;
  sequenceNumber?: number;
  businessDate?: string;
  tableId: string;
  tableNumber: number;
  tableLabel: string;
  source: OrderSource;
  createdBy: string;
  customerId?: string;
  items: OrderItem[];
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  paymentReference?: string;
  specialInstructions?: string;
  rejectedReason?: string;
  cancelledReason?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  idempotencyKey?: string;
  history: OrderStatusHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  restaurantId: string;
  orderId: string;
  orderNumber: string;
  tableNumber: number;
  method: PaymentMethod;
  amount: number;
  status: 'PENDING' | 'CAPTURED' | 'FAILED';
  idempotencyKey: string;
  reference: string;
  createdAt: string;
}

export interface StaffMember {
  id: string;
  restaurantId: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  assignedTableNumbers: number[];
  createdAt: string;
}

export interface CustomerRecord {
  id: string;
  restaurantId: string;
  name: string;
  phone: string;
  visits: number;
  totalSpent: number;
  lastVisitAt: string;
}

export interface FeedbackEntry {
  id: string;
  restaurantId: string;
  orderId?: string;
  tableNumber: number;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  restaurantId: string;
  actorName: string;
  actorRole: string;
  action: string;
  details: string;
  createdAt: string;
}

export interface HistoricalDaySale {
  date: string;
  label: string;
  revenue: number;
  orders: number;
  qrOrders: number;
  waiterOrders: number;
}

export interface AuthSession {
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    restaurantId: string;
    restaurantSlug: string;
    assignedTableNumbers: number[];
  };
  expiresAt: string;
}

export interface PublicMenuPayload {
  restaurant: Restaurant;
  table: DiningTable;
  categories: MenuCategory[];
  items: MenuItem[];
  activeOrders: Order[];
}

export interface AnalyticsSummary {
  totalRevenue: number;
  todaysOrders: number;
  activeTables: number;
  totalTables: number;
  pendingOrders: number;
  completedOrders: number;
  averageOrderValue: number;
  dailySales: HistoricalDaySale[];
  topItems: { name: string; count: number; revenue: number }[];
  categorySales: { name: string; revenue: number; count: number }[];
  sourceBreakdown: { source: string; count: number; revenue: number }[];
  paymentBreakdown: { method: string; amount: number; count: number }[];
}

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING]: [OrderStatus.ACCEPTED, OrderStatus.REJECTED, OrderStatus.CANCELLED],
  [OrderStatus.ACCEPTED]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [OrderStatus.READY, OrderStatus.CANCELLED],
  [OrderStatus.READY]: [OrderStatus.SERVED, OrderStatus.COMPLETED, OrderStatus.CANCELLED],
  [OrderStatus.SERVED]: [OrderStatus.COMPLETED],
  [OrderStatus.COMPLETED]: [],
  [OrderStatus.REJECTED]: [],
  [OrderStatus.CANCELLED]: [],
};

export const TERMINAL_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.COMPLETED,
  OrderStatus.REJECTED,
  OrderStatus.CANCELLED,
];

export function formatCurrency(amount: number, symbol = '₹'): string {
  return `${symbol}${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}
