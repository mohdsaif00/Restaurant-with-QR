/**
 * Integer minor-unit (paise / cents) monetary math helpers to avoid floating-point drift,
 * plus business-day key helpers for per-restaurant sequential order numbering.
 */

export function toMinorUnits(major: number): number {
  const n = Number(major);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromMinorUnits(minor: number): number {
  if (!Number.isFinite(minor)) return 0;
  return Math.round(minor) / 100;
}

export function calculateOrderTotals(
  items: Array<{ unitPrice: number; quantity: number }>,
  taxRatePercent: number,
  discountMajor = 0
): { subtotal: number; tax: number; discount: number; total: number } {
  const subtotalMinor = items.reduce(
    (sum, line) => sum + toMinorUnits(line.unitPrice) * Math.max(0, Math.floor(line.quantity)),
    0
  );
  const clampedRate = Math.max(0, Math.min(30, Number(taxRatePercent) || 0));
  const taxMinor = Math.round((subtotalMinor * clampedRate) / 100);
  const discountMinor = Math.max(0, Math.min(subtotalMinor, toMinorUnits(discountMajor)));
  const totalMinor = Math.max(0, subtotalMinor + taxMinor - discountMinor);

  return {
    subtotal: fromMinorUnits(subtotalMinor),
    tax: fromMinorUnits(taxMinor),
    discount: fromMinorUnits(discountMinor),
    total: fromMinorUnits(totalMinor),
  };
}

/**
 * Returns the restaurant's business day key in YYYY-MM-DD format (Asia/Kolkata default).
 * Used to scope sequential daily order numbers per restaurant.
 */
export function getBusinessDateKey(date: Date = new Date(), timeZone = 'Asia/Kolkata'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback to UTC date
  }
  return date.toISOString().slice(0, 10);
}

export function formatOrderNumber(restaurantSlug: string, sequenceNumber: number): string {
  const prefix =
    restaurantSlug === 'spice-garden'
      ? 'SG'
      : restaurantSlug === 'bombay-bistro'
      ? 'BB'
      : restaurantSlug
          .split('-')
          .map((s) => s[0] || '')
          .join('')
          .slice(0, 3)
          .toUpperCase() || 'ORD';
  return `${prefix}-${sequenceNumber}`;
}
