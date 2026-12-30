import type { Invoice, PrinterConfig, ThermalPaperWidth } from '../types/restaurant.ts';
import { InvoiceStatus } from '../types/restaurant.ts';

export interface PrinterCapabilities {
  browserPrint: boolean;
  webUsb: boolean;
  webBluetooth: boolean;
  localBridgeHint: string;
}

export function detectPrinterCapabilities(): PrinterCapabilities {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as Record<string, unknown>) : {};
  return {
    browserPrint: typeof window !== 'undefined' && typeof window.print === 'function',
    webUsb: Boolean(nav.usb),
    webBluetooth: Boolean(nav.bluetooth),
    localBridgeHint:
      'For direct USB/LAN ESC/POS printing from any browser, run a lightweight local print agent (e.g. QZ Tray or local Node ESC/POS bridge) on http://127.0.0.1:9100/print.',
  };
}

function asciiSafe(text: string): string {
  return String(text || '')
    .replace(/₹/g, 'Rs.')
    .replace(/×/g, 'x')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function padRow(left: string, right: string, width: number): string {
  const l = asciiSafe(left);
  const r = asciiSafe(right);
  if (l.length + r.length + 1 > width) {
    const maxLeft = Math.max(1, width - r.length - 1);
    return `${l.slice(0, maxLeft)} ${r}`;
  }
  return `${l}${' '.repeat(width - l.length - r.length)}${r}`;
}

function centerText(text: string, width: number): string {
  const t = asciiSafe(text).slice(0, width);
  const pad = Math.max(0, Math.floor((width - t.length) / 2));
  return `${' '.repeat(pad)}${t}`;
}

function wrapText(text: string, width: number): string[] {
  const words = asciiSafe(text).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= width) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates an ESC/POS byte stream for 58mm (32 chars/line) or 80mm (48 chars/line)
 * thermal receipt printers.
 */
export function buildEscPosPayload(
  invoice: Invoice,
  config: Partial<PrinterConfig> = {},
  options: { isReprint?: boolean; widthOverride?: ThermalPaperWidth } = {}
): Uint8Array {
  const widthMode = options.widthOverride || config.paperWidth || invoice.snapshot.paperWidth || '80mm';
  const cols = widthMode === '58mm' ? 32 : 48;
  const bytes: number[] = [];
  const pushStr = (s: string) => {
    const clean = asciiSafe(s);
    for (let i = 0; i < clean.length; i++) {
      bytes.push(clean.charCodeAt(i) & 0x7f);
    }
  };
  const pushLine = (s = '') => {
    pushStr(s);
    bytes.push(0x0a); // LF
  };

  // Initialize printer: ESC @
  bytes.push(0x1b, 0x40);

  // Set print density / heat if supported (custom GS ( K fallback-safe omitted if not standard)
  // Align center + bold + double height title
  bytes.push(0x1b, 0x61, 0x01); // center
  bytes.push(0x1b, 0x45, 0x01); // bold on
  bytes.push(0x1d, 0x21, 0x01); // double height
  pushLine(invoice.snapshot.displayName.toUpperCase());
  bytes.push(0x1d, 0x21, 0x00); // normal size
  bytes.push(0x1b, 0x45, 0x00); // bold off

  if (invoice.snapshot.legalName && invoice.snapshot.legalName !== invoice.snapshot.displayName) {
    pushLine(centerText(invoice.snapshot.legalName, cols));
  }
  for (const addrLine of wrapText(invoice.snapshot.address, cols)) {
    pushLine(addrLine);
  }
  if (invoice.snapshot.phone) pushLine(`Ph: ${invoice.snapshot.phone}`);
  if (invoice.snapshot.showGstin && invoice.snapshot.gstin) {
    pushLine(`GSTIN: ${invoice.snapshot.gstin}`);
  }

  const docTitle =
    invoice.status === InvoiceStatus.CREDIT_NOTE
      ? 'CREDIT NOTE'
      : invoice.status === InvoiceStatus.VOIDED
      ? 'VOIDED INVOICE'
      : invoice.isProforma
      ? 'PROFORMA BILL (UNPAID)'
      : 'TAX INVOICE';

  pushLine('-'.repeat(cols));
  bytes.push(0x1b, 0x45, 0x01);
  pushLine(docTitle);
  if (options.isReprint || invoice.printCount > 0) {
    pushLine('*** DUPLICATE COPY ***');
  }
  bytes.push(0x1b, 0x45, 0x00);
  pushLine('-'.repeat(cols));

  // Left align metadata
  bytes.push(0x1b, 0x61, 0x00);
  pushLine(padRow(`Inv: ${invoice.invoiceNumber}`, `Tbl: ${invoice.tableNumber}`, cols));
  pushLine(`Date: ${new Date(invoice.issuedAt).toLocaleString('en-IN')}`);
  if (invoice.snapshot.showOrderRefs && invoice.orderNumbers.length) {
    for (const ln of wrapText(`Orders: ${invoice.orderNumbers.join(', ')}`, cols)) {
      pushLine(ln);
    }
  }
  if (invoice.creditNoteInvoiceNumber && invoice.status === InvoiceStatus.CREDIT_NOTE) {
    pushLine(`Ref Inv: ${invoice.creditNoteInvoiceNumber}`);
  }
  pushLine('-'.repeat(cols));

  const sym = invoice.snapshot.currencySymbol === '₹' ? 'Rs.' : invoice.snapshot.currencySymbol;
  pushLine(padRow('ITEM  (QTY x RATE)', 'AMT', cols));
  pushLine('-'.repeat(cols));

  for (const item of invoice.items) {
    const qtyRate = `${item.quantity}x${item.unitPrice.toFixed(0)}`;
    const amt = `${item.lineTotal.toFixed(2)}`;
    if (cols <= 32) {
      pushLine(asciiSafe(item.name).slice(0, cols));
      pushLine(padRow(`  ${qtyRate}`, amt, cols));
    } else {
      pushLine(padRow(`${item.name} (${qtyRate})`, amt, cols));
    }
  }

  pushLine('-'.repeat(cols));
  pushLine(padRow('Subtotal', `${sym}${invoice.subtotal.toFixed(2)}`, cols));
  if (invoice.discountAmount !== 0) {
    pushLine(
      padRow(
        invoice.discountLabel ? `Discount (${invoice.discountLabel})` : 'Discount',
        `-${sym}${Math.abs(invoice.discountAmount).toFixed(2)}`,
        cols
      )
    );
  }
  if (invoice.serviceCharge !== 0) {
    pushLine(padRow('Service Charge', `${sym}${invoice.serviceCharge.toFixed(2)}`, cols));
  }
  if (invoice.snapshot.showTaxBreakdown) {
    if (invoice.snapshot.splitGst) {
      const half = (invoice.taxRate / 2).toFixed(1);
      pushLine(padRow(`CGST (${half}%)`, `${sym}${invoice.cgst.toFixed(2)}`, cols));
      pushLine(padRow(`SGST (${half}%)`, `${sym}${invoice.sgst.toFixed(2)}`, cols));
    } else {
      pushLine(padRow(`${invoice.snapshot.taxLabel} (${invoice.taxRate}%)`, `${sym}${invoice.taxTotal.toFixed(2)}`, cols));
    }
  }
  pushLine('='.repeat(cols));
  bytes.push(0x1b, 0x45, 0x01);
  pushLine(padRow('GRAND TOTAL', `${sym}${invoice.grandTotal.toFixed(2)}`, cols));
  bytes.push(0x1b, 0x45, 0x00);
  pushLine('='.repeat(cols));

  if (invoice.snapshot.showPaymentDetails) {
    pushLine(padRow(`Payment: ${invoice.paymentMethod || 'N/A'}`, invoice.paymentStatus, cols));
    if (invoice.paymentReference) pushLine(`Ref: ${invoice.paymentReference}`);
  }

  bytes.push(0x1b, 0x61, 0x01);
  pushLine('');
  for (const fl of wrapText(invoice.snapshot.footerMessage || 'Thank you!', cols)) {
    pushLine(fl);
  }
  pushLine('');
  pushLine('');
  pushLine('');

  // Optional cash drawer kick pulse: ESC p m t1 t2
  if (config.openCashDrawer) {
    bytes.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }
  // Optional partial cut: GS V 66 0
  if (config.cutPaper !== false) {
    bytes.push(0x1d, 0x56, 0x42, 0x00);
  }

  return new Uint8Array(bytes);
}

function uint8ToBase64(data: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < data.length; i++) {
    binary += String.fromCharCode(data[i]);
  }
  return btoa(binary);
}

export async function dispatchThermalPrint(
  invoice: Invoice,
  config: PrinterConfig,
  options: { isReprint?: boolean; widthOverride?: ThermalPaperWidth } = {}
): Promise<{ ok: boolean; method: string; message: string }> {
  const width = options.widthOverride || config.paperWidth || invoice.snapshot.paperWidth || '80mm';

  if (config.connectionType === 'LOCAL_BRIDGE') {
    const url = (config.bridgeUrl || '').trim();
    if (!url) {
      throw new Error('Configure a Local Print Bridge URL in Printer Settings first.');
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error('Local Print Bridge URL is invalid.');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Bridge URL must use http:// or https://.');
    }
    const raw = buildEscPosPayload(invoice, config, { ...options, widthOverride: width });
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        printerName: config.printerName,
        paperWidth: width,
        encoding: config.encoding,
        density: config.printDensity,
        copies: config.copies || 1,
        escPosBase64: uint8ToBase64(raw),
      }),
    });
    if (!res.ok) {
      throw new Error(`Print bridge returned status ${res.status}. Ensure your local print agent is running.`);
    }
    return { ok: true, method: 'LOCAL_BRIDGE', message: `Sent to ${config.printerName} via local bridge.` };
  }

  if (config.connectionType === 'WEBUSB') {
    const usb = (navigator as unknown as { usb?: { requestDevice: (opts: unknown) => Promise<{
      open: () => Promise<void>;
      selectConfiguration: (n: number) => Promise<void>;
      claimInterface: (n: number) => Promise<void>;
      transferOut: (ep: number, data: Uint8Array) => Promise<void>;
      close: () => Promise<void>;
      configuration: { interfaces: Array<{ interfaceNumber: number; alternate: { endpoints: Array<{ direction: string; endpointNumber: number }> } }> } | null;
    }> } }).usb;
    if (!usb) {
      throw new Error('WebUSB is not supported in this browser. Switch to Browser Print or Local Bridge.');
    }
    const device = await usb.requestDevice({ filters: [] });
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    const iface = device.configuration?.interfaces[0];
    if (!iface) throw new Error('No printable USB interface found on device.');
    await device.claimInterface(iface.interfaceNumber);
    const outEndpoint = iface.alternate.endpoints.find((e) => e.direction === 'out');
    if (!outEndpoint) throw new Error('Selected USB device has no bulk output endpoint.');
    const raw = buildEscPosPayload(invoice, config, { ...options, widthOverride: width });
    const copies = Math.max(1, Math.min(5, config.copies || 1));
    for (let i = 0; i < copies; i++) {
      await device.transferOut(outEndpoint.endpointNumber, raw);
    }
    await device.close();
    return { ok: true, method: 'WEBUSB', message: `Printed ${copies} copy via WebUSB.` };
  }

  if (config.connectionType === 'WEBBLUETOOTH') {
    const bt = (navigator as unknown as { bluetooth?: { requestDevice: (opts: unknown) => Promise<{
      gatt?: {
        connect: () => Promise<{
          getPrimaryServices: () => Promise<Array<{
            getCharacteristics: () => Promise<Array<{
              properties: { write?: boolean; writeWithoutResponse?: boolean };
              writeValue: (data: Uint8Array) => Promise<void>;
            }>>;
          }>>;
        }>;
      };
    }> } }).bluetooth;
    if (!bt) {
      throw new Error('WebBluetooth is not supported in this browser. Switch to Browser Print or Local Bridge.');
    }
    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb'],
    });
    const server = await device.gatt?.connect();
    if (!server) throw new Error('Unable to connect to Bluetooth printer.');
    const services = await server.getPrimaryServices();
    let writable: { writeValue: (data: Uint8Array) => Promise<void> } | null = null;
    for (const svc of services) {
      const chars = await svc.getCharacteristics();
      const hit = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      if (hit) {
        writable = hit;
        break;
      }
    }
    if (!writable) throw new Error('No writable thermal print characteristic found.');
    const raw = buildEscPosPayload(invoice, config, { ...options, widthOverride: width });
    // Chunk to 180-byte MTU-safe packets
    for (let i = 0; i < raw.length; i += 180) {
      await writable.writeValue(raw.slice(i, i + 180));
    }
    return { ok: true, method: 'WEBBLUETOOTH', message: 'Sent receipt over Bluetooth.' };
  }

  // Default: Browser Print with dynamic @page width
  triggerBrowserThermalPrint(width);
  return { ok: true, method: 'BROWSER', message: `Opened ${width} thermal print dialog.` };
}

/**
 * Injects an exact `@page { size: <58mm|80mm> auto; margin: 0; }` stylesheet,
 * isolates the thermal receipt portal, and opens the browser print dialog.
 */
export function triggerBrowserThermalPrint(paperWidth: ThermalPaperWidth): void {
  const styleId = 'thermal-print-page-style';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@media print { @page { size: ${paperWidth} auto; margin: 0; } }`;

  document.body.classList.add('thermal-printing');
  const cleanup = () => {
    document.body.classList.remove('thermal-printing');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  window.setTimeout(() => {
    window.print();
    // Fallback cleanup in case afterprint doesn't fire in sandboxed iframes
    window.setTimeout(cleanup, 1200);
  }, 60);
}
