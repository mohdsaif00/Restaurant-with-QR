import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type { Order, OrderItem, OrderSource, OrderStatus, PaymentStatus } from '../types/restaurant.ts';

interface LiveOrderDoc {
  restaurantId: string;
  orderNumber: string;
  tableId: string;
  tableNumber: number;
  tableLabel: string;
  source: OrderSource;
  items: OrderItem[];
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  specialInstructions?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

function liveOrdersCol(restaurantId: string) {
  return collection(db, 'restaurants', restaurantId, 'liveOrders');
}

function toOrder(id: string, d: LiveOrderDoc): Order {
  const createdIso = new Date(d.createdAtMs || Date.now()).toISOString();
  const updatedIso = new Date(d.updatedAtMs || d.createdAtMs || Date.now()).toISOString();
  return {
    id,
    restaurantId: d.restaurantId,
    orderNumber: d.orderNumber,
    tableId: d.tableId,
    tableNumber: d.tableNumber,
    tableLabel: d.tableLabel,
    source: d.source,
    createdBy: d.source === 'QR' ? `Guest (Table ${d.tableNumber})` : `Waiter (Table ${d.tableNumber})`,
    items: Array.isArray(d.items) ? d.items : [],
    subtotal: Number(d.subtotal) || 0,
    tax: Number(d.tax) || 0,
    discount: Number(d.discount) || 0,
    total: Number(d.total) || 0,
    status: d.status,
    paymentStatus: d.paymentStatus,
    specialInstructions: d.specialInstructions || undefined,
    history: [{ status: d.status, changedBy: 'Kitchen Live Sync', at: updatedIso }],
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

/**
 * Publishes an order directly to Firestore so separate phones (QR guest -> Chef Display -> Waiter)
 * sync instantly even when deployed as a static frontend on Vercel.
 * Intentionally excludes customer PII (name/phone).
 */
export async function publishLiveOrder(order: Order): Promise<void> {
  const nowMs = Date.now();
  const createdAtMs = Number.isFinite(Date.parse(order.createdAt))
    ? Date.parse(order.createdAt)
    : nowMs;

  const docData: LiveOrderDoc = {
    restaurantId: order.restaurantId,
    orderNumber: String(order.orderNumber).slice(0, 40),
    tableId: String(order.tableId).slice(0, 128),
    tableNumber: Math.max(1, Math.min(500, Math.floor(Number(order.tableNumber) || 1))),
    tableLabel: String(order.tableLabel || `Table ${order.tableNumber}`).slice(0, 60),
    source: order.source,
    items: order.items.slice(0, 30).map((it) => ({
      menuItemId: String(it.menuItemId).slice(0, 128),
      name: String(it.name).slice(0, 120),
      unitPrice: Number(it.unitPrice) || 0,
      quantity: Math.max(1, Math.min(50, Math.floor(Number(it.quantity) || 1))),
      isVeg: Boolean(it.isVeg),
      station: it.station,
      ...(it.specialInstructions
        ? { specialInstructions: String(it.specialInstructions).slice(0, 200) }
        : {}),
    })),
    subtotal: Math.max(0, Number(order.subtotal) || 0),
    tax: Math.max(0, Number(order.tax) || 0),
    discount: Math.max(0, Number(order.discount) || 0),
    total: Math.max(0, Number(order.total) || 0),
    status: 'PENDING' as OrderStatus,
    paymentStatus: 'UNPAID' as PaymentStatus,
    ...(order.specialInstructions
      ? { specialInstructions: String(order.specialInstructions).slice(0, 400) }
      : {}),
    createdAtMs,
    updatedAtMs: nowMs,
  };

  const path = `restaurants/${order.restaurantId}/liveOrders/${order.id}`;
  try {
    await setDoc(doc(db, 'restaurants', order.restaurantId, 'liveOrders', order.id), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLiveOrderStatus(
  restaurantId: string,
  orderId: string,
  status: OrderStatus,
  paymentStatus?: PaymentStatus
): Promise<{ updated: boolean }> {
  const path = `restaurants/${restaurantId}/liveOrders/${orderId}`;
  const ref = doc(db, 'restaurants', restaurantId, 'liveOrders', orderId);
  const payload: { status: OrderStatus; paymentStatus?: PaymentStatus; updatedAtMs: number } = {
    status,
    ...(paymentStatus ? { paymentStatus } : {}),
    updatedAtMs: Date.now(),
  };
  try {
    await updateDoc(ref, payload);
    return { updated: true };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
    if (code === 'not-found') {
      console.warn('Firestore order doc not found (local-only order):', path);
      return { updated: false };
    }
    console.error('Firestore status update failed:', path, error);
    const message = error instanceof Error ? error.message : 'Unable to sync order status.';
    throw new Error(message);
  }
}

export async function fetchLiveOrders(restaurantId: string): Promise<Order[]> {
  const path = `restaurants/${restaurantId}/liveOrders`;
  try {
    const q = query(
      liveOrdersCol(restaurantId),
      where('restaurantId', '==', restaurantId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => toOrder(d.id, d.data() as LiveOrderDoc))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    console.warn('Firestore fetchLiveOrders fallback:', path, error);
    return [];
  }
}

export function subscribeLiveOrders(
  restaurantId: string,
  onOrders: (orders: Order[], meta: { isInitial: boolean }) => void
): Unsubscribe {
  const path = `restaurants/${restaurantId}/liveOrders`;
  let isInitial = true;
  const q = query(
    liveOrdersCol(restaurantId),
    where('restaurantId', '==', restaurantId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const orders = snap.docs
        .map((d) => toOrder(d.id, d.data() as LiveOrderDoc))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onOrders(orders, { isInitial });
      isInitial = false;
    },
    (error) => {
      console.warn('Firestore subscribeLiveOrders error:', path, error);
    }
  );
}
