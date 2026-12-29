import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import { formatOrderNumber, getBusinessDateKey } from './money.ts';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  type Order,
  type OrderItem,
  type OrderSource,
  type OrderStatusHistoryEntry,
} from '../types/restaurant.ts';

interface LiveOrderDoc {
  restaurantId: string;
  orderNumber: string;
  sequenceNumber?: number;
  businessDate?: string;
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
  paymentMethod?: PaymentMethod;
  paymentReference?: string;
  specialInstructions?: string;
  rejectedReason?: string;
  cancelledReason?: string;
  archived?: boolean;
  archivedAtMs?: number;
  idempotencyKey?: string;
  statusHistory?: OrderStatusHistoryEntry[];
  createdAtMs: number;
  updatedAtMs: number;
}

function liveOrdersCol(restaurantId: string) {
  return collection(db, 'restaurants', restaurantId, 'liveOrders');
}

function sanitizeIdempotencyDocId(key: string): string {
  // Produces a deterministic Firestore-safe ID (<= 120 chars, ^[a-zA-Z0-9_-]+$)
  const cleaned = key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length >= 6 ? cleaned : `idem_${Date.now()}`;
}

function toOrder(id: string, d: LiveOrderDoc): Order {
  const createdIso = new Date(d.createdAtMs || Date.now()).toISOString();
  const updatedIso = new Date(d.updatedAtMs || d.createdAtMs || Date.now()).toISOString();
  const history =
    Array.isArray(d.statusHistory) && d.statusHistory.length > 0
      ? d.statusHistory
      : [{ status: d.status, changedBy: 'Kitchen Live Sync', at: updatedIso }];

  return {
    id,
    restaurantId: d.restaurantId,
    orderNumber: d.orderNumber,
    sequenceNumber: d.sequenceNumber,
    businessDate: d.businessDate,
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
    paymentMethod: d.paymentMethod,
    paymentReference: d.paymentReference,
    specialInstructions: d.specialInstructions || undefined,
    rejectedReason: d.rejectedReason || undefined,
    cancelledReason: d.cancelledReason || undefined,
    archived: Boolean(d.archived),
    archivedAt: d.archivedAtMs ? new Date(d.archivedAtMs).toISOString() : undefined,
    idempotencyKey: d.idempotencyKey || undefined,
    history,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

function appendHistory(
  existing: OrderStatusHistoryEntry[] | undefined,
  entry: OrderStatusHistoryEntry
): OrderStatusHistoryEntry[] {
  const base = Array.isArray(existing) ? existing : [];
  const next = [
    ...base.map((h) => ({
      status: h.status,
      changedBy: String(h.changedBy || 'System').slice(0, 80),
      at: String(h.at || new Date().toISOString()).slice(0, 40),
    })),
    {
      status: entry.status,
      changedBy: String(entry.changedBy || 'System').slice(0, 80),
      at: String(entry.at || new Date().toISOString()).slice(0, 40),
    },
  ];
  return next.slice(-30);
}

/**
 * Atomically assigns the next sequential daily order number inside a Firestore transaction,
 * checks idempotency so double-clicks/retries never create duplicates or burn sequence numbers,
 * and writes the zero-PII live order for instant sync across all devices.
 */
export async function publishLiveOrder(
  order: Order,
  restaurantSlug?: string
): Promise<Order> {
  const restaurantId = order.restaurantId;
  const businessDate = getBusinessDateKey();
  const slug =
    restaurantSlug ||
    (restaurantId === 'rest_bombay_bistro' ? 'bombay-bistro' : 'spice-garden');
  const rawIdemKey = String(order.idempotencyKey || order.id).slice(0, 128);
  const idemDocId = sanitizeIdempotencyDocId(rawIdemKey);

  const seqRef = doc(db, 'restaurants', restaurantId, 'sequences', businessDate);
  const idemRef = doc(db, 'restaurants', restaurantId, 'idempotency', idemDocId);
  const path = `restaurants/${restaurantId}/liveOrders/${order.id}`;

  const maxRetries = 12;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const result = await runTransaction(
        db,
        async (tx) => {
          // 1. Check idempotency lock inside the transaction
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists()) {
            const lockData = idemSnap.data() as { orderId: string; orderNumber: string };
            const existingOrderRef = doc(db, 'restaurants', restaurantId, 'liveOrders', lockData.orderId);
            const existingSnap = await tx.get(existingOrderRef);
            if (existingSnap.exists()) {
              return { order: toOrder(existingSnap.id, existingSnap.data() as LiveOrderDoc), duplicate: true };
            }
          }

          // 2. Atomically increment per-restaurant daily sequence (starts at 1001)
          const seqSnap = await tx.get(seqRef);
          const nextSeq = seqSnap.exists()
            ? Number((seqSnap.data() as { lastSeq?: number }).lastSeq || 1000) + 1
            : 1001;
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const assignedOrderNumber = formatOrderNumber(slug, nextSeq);

          const createdAtMs = Number.isFinite(Date.parse(order.createdAt))
            ? Date.parse(order.createdAt)
            : nowMs;

          const docData: LiveOrderDoc = {
            restaurantId,
            orderNumber: assignedOrderNumber.slice(0, 40),
            sequenceNumber: nextSeq,
            businessDate,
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
            status: OrderStatus.PENDING,
            paymentStatus: PaymentStatus.UNPAID,
            archived: false,
            ...(rawIdemKey.length >= 6 ? { idempotencyKey: rawIdemKey } : {}),
            ...(order.specialInstructions
              ? { specialInstructions: String(order.specialInstructions).slice(0, 400) }
              : {}),
            statusHistory: [
              {
                status: OrderStatus.PENDING,
                changedBy:
                  order.source === 'QR'
                    ? `Guest (Table ${order.tableNumber})`
                    : String(order.createdBy || 'Waiter').slice(0, 80),
                at: nowIso,
              },
            ],
            createdAtMs,
            updatedAtMs: nowMs,
          };

          const orderRef = doc(db, 'restaurants', restaurantId, 'liveOrders', order.id);

          // 3. Atomic commit: sequence + idempotency lock + order document
          if (seqSnap.exists()) {
            tx.update(seqRef, { lastSeq: nextSeq, updatedAtMs: nowMs });
          } else {
            tx.set(seqRef, {
              restaurantId,
              businessDate,
              lastSeq: nextSeq,
              updatedAtMs: nowMs,
            });
          }
          tx.set(idemRef, {
            restaurantId,
            orderId: order.id,
            orderNumber: assignedOrderNumber.slice(0, 40),
            createdAtMs: nowMs,
          });
          tx.set(orderRef, docData);

          return { order: toOrder(order.id, docData), duplicate: false };
        },
        { maxAttempts: 5 }
      );

      return result.order;
    } catch (error) {
      lastError = error;
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code: unknown }).code)
          : '';
      const isRetryable =
        code === 'aborted' ||
        code === 'failed-precondition' ||
        code === 'permission-denied' ||
        code === 'unavailable';

      if (!isRetryable || attempt === maxRetries - 1) {
        break;
      }
      const jitterMs = 40 * (attempt + 1) + Math.floor(Math.random() * 140);
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
    }
  }

  handleFirestoreError(lastError, OperationType.CREATE, path);
}

export async function updateLiveOrderStatus(
  restaurantId: string,
  orderId: string,
  status: OrderStatus,
  options?: {
    paymentStatus?: PaymentStatus;
    paymentMethod?: PaymentMethod;
    paymentReference?: string;
    reason?: string;
    actorName?: string;
    existingHistory?: OrderStatusHistoryEntry[];
  }
): Promise<{ updated: boolean }> {
  const path = `restaurants/${restaurantId}/liveOrders/${orderId}`;
  const ref = doc(db, 'restaurants', restaurantId, 'liveOrders', orderId);
  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    status,
    updatedAtMs: nowMs,
  };

  if (options?.paymentStatus) payload.paymentStatus = options.paymentStatus;
  if (options?.paymentMethod) payload.paymentMethod = options.paymentMethod;
  if (options?.paymentReference) {
    payload.paymentReference = String(options.paymentReference).slice(0, 128);
  }
  if (status === OrderStatus.REJECTED && options?.reason) {
    payload.rejectedReason = String(options.reason).slice(0, 300);
  }
  if (status === OrderStatus.CANCELLED && options?.reason) {
    payload.cancelledReason = String(options.reason).slice(0, 300);
  }
  if (options?.actorName) {
    payload.statusHistory = appendHistory(options.existingHistory, {
      status,
      changedBy: options.actorName,
      at: new Date(nowMs).toISOString(),
    });
  }

  try {
    await updateDoc(ref, payload);
    return { updated: true };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'not-found') {
      console.warn('Firestore order doc not found (local-only order):', path);
      return { updated: false };
    }
    console.error('Firestore status update failed:', path, error);
    const message = error instanceof Error ? error.message : 'Unable to sync order status.';
    throw new Error(message);
  }
}

export async function updateLiveOrderPayment(
  restaurantId: string,
  orderId: string,
  paymentStatus: PaymentStatus,
  options?: {
    paymentMethod?: PaymentMethod;
    paymentReference?: string;
    actorName?: string;
    existingStatus?: OrderStatus;
    existingHistory?: OrderStatusHistoryEntry[];
  }
): Promise<{ updated: boolean }> {
  const path = `restaurants/${restaurantId}/liveOrders/${orderId}`;
  const ref = doc(db, 'restaurants', restaurantId, 'liveOrders', orderId);
  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    paymentStatus,
    updatedAtMs: nowMs,
  };
  if (options?.paymentMethod) payload.paymentMethod = options.paymentMethod;
  if (options?.paymentReference) {
    payload.paymentReference = String(options.paymentReference).slice(0, 128);
  }
  if (options?.actorName && options?.existingStatus) {
    const note = options.paymentMethod
      ? `${options.actorName} (Payment: ${paymentStatus} via ${options.paymentMethod})`
      : `${options.actorName} (Payment: ${paymentStatus})`;
    payload.statusHistory = appendHistory(options.existingHistory, {
      status: options.existingStatus,
      changedBy: note,
      at: new Date(nowMs).toISOString(),
    });
  }

  try {
    await updateDoc(ref, payload);
    return { updated: true };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'not-found') return { updated: false };
    const message = error instanceof Error ? error.message : 'Unable to sync payment status.';
    throw new Error(message);
  }
}

export async function archiveLiveOrder(
  restaurantId: string,
  orderId: string,
  archived = true,
  options?: {
    actorName?: string;
    existingStatus?: OrderStatus;
    existingHistory?: OrderStatusHistoryEntry[];
  }
): Promise<{ updated: boolean }> {
  const ref = doc(db, 'restaurants', restaurantId, 'liveOrders', orderId);
  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    archived,
    archivedAtMs: archived ? nowMs : 0,
    updatedAtMs: nowMs,
  };
  if (options?.actorName && options?.existingStatus) {
    payload.statusHistory = appendHistory(options.existingHistory, {
      status: options.existingStatus,
      changedBy: `${options.actorName} (${archived ? 'Archived' : 'Restored'})`,
      at: new Date(nowMs).toISOString(),
    });
  }

  try {
    await updateDoc(ref, payload);
    return { updated: true };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'not-found') return { updated: false };
    const message = error instanceof Error ? error.message : 'Unable to archive order.';
    throw new Error(message);
  }
}

export async function fetchLiveOrderById(
  restaurantId: string,
  orderId: string
): Promise<Order | null> {
  try {
    const snap = await getDoc(doc(db, 'restaurants', restaurantId, 'liveOrders', orderId));
    return snap.exists() ? toOrder(snap.id, snap.data() as LiveOrderDoc) : null;
  } catch {
    return null;
  }
}

export async function fetchLiveOrders(restaurantId: string): Promise<Order[]> {
  const path = `restaurants/${restaurantId}/liveOrders`;
  try {
    const q = query(
      liveOrdersCol(restaurantId),
      where('restaurantId', '==', restaurantId),
      limit(150)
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
    limit(150)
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
