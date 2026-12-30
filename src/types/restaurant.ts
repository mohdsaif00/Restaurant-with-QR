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

// --- POS BILLING & THERMAL PRINTING ---

export type ThermalPaperWidth = '58mm' | '80mm';

export enum InvoiceStatus {
  FINALIZED = 'FINALIZED',
  VOIDED = 'VOIDED',
  CREDIT_NOTE = 'CREDIT_NOTE',
}

export type InvoiceWorkflowMode = 'PAID_ONLY' | 'ALLOW_UNPAID_PROFORMA';

export type PrinterConnectionType = 'BROWSER' | 'LOCAL_BRIDGE' | 'WEBUSB' | 'WEBBLUETOOTH';

export type PrinterEncoding = 'UTF-8' | 'CP437' | 'CP1252' | 'PC850';

export interface BillingSettings {
  restaurantId: string;
  paperWidth: ThermalPaperWidth;
  logoDataUrl?: string;
  legalName: string;
  address: string;
  phone: string;
  email?: string;
  gstin?: string;
  taxLabel: string;
  taxRate: number;
  splitGst: boolean;
  taxInclusive: boolean;
  serviceChargeRate: number;
  invoicePrefix: string;
  invoiceWorkflowMode: InvoiceWorkflowMode;
  footerMessage: string;
  showLogo: boolean;
  showGstin: boolean;
  showOrderRefs: boolean;
  showTaxBreakdown: boolean;
  showPaymentDetails: boolean;
  compactMode: boolean;
  autoPrintOnPayment: boolean;
  updatedAt: string;
}

export interface PrinterConfig {
  restaurantId: string;
  printerName: string;
  connectionType: PrinterConnectionType;
  bridgeUrl?: string;
  paperWidth: ThermalPaperWidth;
  encoding: PrinterEncoding;
  printDensity: number; // 1–15
  autoPrint: boolean;
  cutPaper: boolean;
  openCashDrawer: boolean;
  copies: number;
  updatedAt: string;
}

export interface InvoiceLineItem {
  menuItemId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  orderNumber?: string;
}

export interface InvoiceSnapshot {
  legalName: string;
  displayName: string;
  address: string;
  phone: string;
  email?: string;
  gstin?: string;
  logoDataUrl?: string;
  footerMessage: string;
  paperWidth: ThermalPaperWidth;
  taxLabel: string;
  splitGst: boolean;
  showLogo: boolean;
  showGstin: boolean;
  showOrderRefs: boolean;
  showTaxBreakdown: boolean;
  showPaymentDetails: boolean;
  compactMode: boolean;
  currencySymbol: string;
}

export interface Invoice {
  id: string;
  restaurantId: string;
  invoiceNumber: string;
  sequenceNumber: number;
  fiscalYear: string;
  status: InvoiceStatus;
  isProforma: boolean;
  isTableSessionBill: boolean;
  tableId: string;
  tableNumber: number;
  tableLabel: string;
  orderIds: string[];
  orderNumbers: string[];
  items: InvoiceLineItem[];
  subtotal: number;
  discountAmount: number;
  discountLabel?: string;
  taxableAmount: number;
  serviceCharge: number;
  cgst: number;
  sgst: number;
  taxTotal: number;
  taxRate: number;
  taxInclusive: boolean;
  roundingAdjustment: number;
  grandTotal: number;
  paymentMethod?: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference?: string;
  paidAt?: string;
  snapshot: InvoiceSnapshot;
  printCount: number;
  lastPrintedAt?: string;
  lastPrintedBy?: string;
  creditNoteForInvoiceId?: string;
  creditNoteInvoiceNumber?: string;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  idempotencyKey?: string;
  issuedBy: string;
  issuedAt: string;
  updatedAt: string;
}

export interface TableBillPreview {
  table: DiningTable;
  orders: Order[];
  items: InvoiceLineItem[];
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  serviceCharge: number;
  cgst: number;
  sgst: number;
  taxTotal: number;
  taxRate: number;
  taxInclusive: boolean;
  roundingAdjustment: number;
  grandTotal: number;
  allPaid: boolean;
  eligibleOrderIds: string[];
  alreadyInvoicedOrderIds: string[];
}

export interface BillingSummary {
  dailyInvoicedSales: number;
  dailyTaxCollected: number;
  dailyCreditNotes: number;
  finalizedCount: number;
  voidedCount: number;
  proformaCount: number;
  unpaidBillsCount: number;
  unpaidBillsTotal: number;
}

