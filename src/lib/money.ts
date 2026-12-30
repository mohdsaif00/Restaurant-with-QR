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

export interface InvoiceTotalsInput {
  taxRatePercent: number;
  discountAmount?: number;
  discountPercent?: number;
  serviceChargeRate?: number;
  taxInclusive?: boolean;
  splitGst?: boolean;
}

export interface InvoiceTotalsResult {
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  serviceCharge: number;
  cgst: number;
  sgst: number;
  taxTotal: number;
  roundingAdjustment: number;
  grandTotal: number;
}

/**
 * Authoritative integer minor-unit (paise) invoice calculation supporting discounts,
 * optional service charge, tax-inclusive or tax-exclusive pricing, and CGST/SGST split.
 */
export function calculateInvoiceTotals(
  items: Array<{ unitPrice: number; quantity: number }>,
  opts: InvoiceTotalsInput
): InvoiceTotalsResult {
  const subtotalMinor = items.reduce(
    (sum, line) => sum + toMinorUnits(line.unitPrice) * Math.max(0, Math.floor(line.quantity)),
    0
  );

  const clampedTaxRate = Math.max(0, Math.min(30, Number(opts.taxRatePercent) || 0));
  const clampedServiceRate = Math.max(0, Math.min(20, Number(opts.serviceChargeRate) || 0));

  let discountMinor = 0;
  if (opts.discountPercent && opts.discountPercent > 0) {
    const clampedPct = Math.max(0, Math.min(100, Number(opts.discountPercent)));
    discountMinor = Math.round((subtotalMinor * clampedPct) / 100);
  } else if (opts.discountAmount && opts.discountAmount > 0) {
    discountMinor = Math.min(subtotalMinor, toMinorUnits(opts.discountAmount));
  }
  discountMinor = Math.max(0, Math.min(subtotalMinor, discountMinor));

  const afterDiscountMinor = Math.max(0, subtotalMinor - discountMinor);
  const serviceChargeMinor = Math.round((afterDiscountMinor * clampedServiceRate) / 100);

  let taxableMinor = afterDiscountMinor + serviceChargeMinor;
  let taxTotalMinor = 0;

  if (opts.taxInclusive) {
    // Extract tax portion included in discounted prices + service charge
    taxTotalMinor =
      clampedTaxRate > 0
        ? Math.round((taxableMinor * clampedTaxRate) / (100 + clampedTaxRate))
        : 0;
    taxableMinor = Math.max(0, taxableMinor - taxTotalMinor);
  } else {
    taxTotalMinor = Math.round((taxableMinor * clampedTaxRate) / 100);
  }

  const cgstMinor = opts.splitGst ? Math.floor(taxTotalMinor / 2) : 0;
  const sgstMinor = opts.splitGst ? taxTotalMinor - cgstMinor : 0;

  const rawGrandMinor = opts.taxInclusive
    ? afterDiscountMinor + serviceChargeMinor
    : afterDiscountMinor + serviceChargeMinor + taxTotalMinor;

  return {
    subtotal: fromMinorUnits(subtotalMinor),
    discountAmount: fromMinorUnits(discountMinor),
    taxableAmount: fromMinorUnits(taxableMinor),
    serviceCharge: fromMinorUnits(serviceChargeMinor),
    cgst: fromMinorUnits(cgstMinor),
    sgst: fromMinorUnits(sgstMinor),
    taxTotal: fromMinorUnits(taxTotalMinor),
    roundingAdjustment: 0,
    grandTotal: fromMinorUnits(rawGrandMinor),
  };
}

export function getFiscalYearCode(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  return String(year);
}

export function formatInvoiceNumber(
  restaurantSlug: string,
  prefix: string,
  sequenceNumber: number,
  fiscalYear = getFiscalYearCode()
): string {
  const slugTag =
    restaurantSlug === 'spice-garden'
      ? 'SG'
      : restaurantSlug === 'bombay-bistro'
      ? 'BB'
      : restaurantSlug
          .split('-')
          .map((s) => s[0] || '')
          .join('')
          .slice(0, 3)
          .toUpperCase() || 'POS';
  const cleanPrefix = (prefix || 'INV')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 8) || 'INV';
  const padded = String(Math.max(1, Math.floor(sequenceNumber))).padStart(4, '0');
  return `${slugTag}-${cleanPrefix}-${fiscalYear}-${padded}`;
}

