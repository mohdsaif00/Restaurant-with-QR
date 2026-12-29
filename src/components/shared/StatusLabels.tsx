import { OrderStatus, PaymentMethod, PaymentStatus, TableStatus } from '../../types/restaurant.ts';

const ORDER_STATUS_META: Record<OrderStatus, { label: string; className: string }> = {
  [OrderStatus.PENDING]: { label: 'New', className: 'text-amber-700 dark:text-amber-400' },
  [OrderStatus.ACCEPTED]: { label: 'Accepted', className: 'text-blue-700 dark:text-blue-400' },
  [OrderStatus.PREPARING]: { label: 'Preparing', className: 'text-orange-700 dark:text-orange-400' },
  [OrderStatus.READY]: { label: 'Ready', className: 'text-emerald-700 dark:text-emerald-400' },
  [OrderStatus.SERVED]: { label: 'Served', className: 'text-zinc-700 dark:text-zinc-300' },
  [OrderStatus.COMPLETED]: { label: 'Completed', className: 'text-zinc-500 dark:text-zinc-400' },
  [OrderStatus.REJECTED]: { label: 'Rejected', className: 'text-rose-700 dark:text-rose-400' },
  [OrderStatus.CANCELLED]: { label: 'Cancelled', className: 'text-red-700 dark:text-red-400' },
};

const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; className: string }> = {
  [PaymentStatus.UNPAID]: { label: 'Unpaid', className: 'text-amber-700 dark:text-amber-400' },
  [PaymentStatus.PENDING]: { label: 'Payment pending', className: 'text-blue-700 dark:text-blue-400' },
  [PaymentStatus.PAID]: { label: 'Paid', className: 'text-emerald-700 dark:text-emerald-400' },
  [PaymentStatus.FAILED]: { label: 'Failed', className: 'text-red-700 dark:text-red-400' },
  [PaymentStatus.REFUNDED]: { label: 'Refunded', className: 'text-zinc-500 dark:text-zinc-400' },
};

export function PaymentStatusText({
  status,
  method,
}: {
  status: PaymentStatus;
  method?: PaymentMethod;
}) {
  const meta = PAYMENT_STATUS_META[status] || PAYMENT_STATUS_META[PaymentStatus.UNPAID];
  return (
    <span className={`text-[11px] font-semibold whitespace-nowrap ${meta.className}`}>
      {meta.label}
      {method ? ` · ${method === 'RAZORPAY_TEST' ? 'Online' : method}` : ''}
    </span>
  );
}

export function OrderStatusText({ status }: { status: OrderStatus }) {
  const meta = ORDER_STATUS_META[status];
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${meta.className}`}>
      {meta.label}
    </span>
  );
}

const TABLE_STATUS_META: Record<TableStatus, { label: string; className: string }> = {
  [TableStatus.AVAILABLE]: { label: 'Available', className: 'text-emerald-700 dark:text-emerald-400' },
  [TableStatus.OCCUPIED]: { label: 'Occupied', className: 'text-orange-700 dark:text-orange-400' },
  [TableStatus.BILL_REQUESTED]: { label: 'Bill requested', className: 'text-red-700 dark:text-red-400' },
};

export function TableStatusText({ status }: { status: TableStatus }) {
  const meta = TABLE_STATUS_META[status];
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${meta.className}`}>
      {meta.label}
    </span>
  );
}

export function VegIndicator({ isVeg }: { isVeg: boolean }) {
  return (
    <span
      title={isVeg ? 'Vegetarian' : 'Non-vegetarian'}
      aria-label={isVeg ? 'Vegetarian' : 'Non-vegetarian'}
      className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border shrink-0 ${
        isVeg
          ? 'border-emerald-600 dark:border-emerald-500'
          : 'border-red-600 dark:border-red-500'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isVeg ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-red-600 dark:bg-red-500'
        }`}
      />
    </span>
  );
}

export function formatTimeAgo(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
