import { useState, type FormEvent } from 'react';
import { Download, ExternalLink, Printer, QrCode, RefreshCw, RotateCcw, X } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { DiningTable, Restaurant } from '../../types/restaurant.ts';
import { TableStatusText } from '../shared/StatusLabels.tsx';

interface Props {
  restaurant: Restaurant;
  tables: DiningTable[];
  onRefresh: () => Promise<void>;
  onNavigate: (path: string) => void;
  onToast: (msg: string) => void;
}

export function AdminTablesQRSection({
  restaurant,
  tables,
  onRefresh,
  onNavigate,
  onToast,
}: Props) {
  const [number, setNumber] = useState(String((tables[tables.length - 1]?.number ?? 0) + 1));
  const [label, setLabel] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [creating, setCreating] = useState(false);

  const [qrModal, setQrModal] = useState<{
    table: DiningTable;
    url: string;
    dataUrl: string;
  } | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch('/api/admin/tables', {
        method: 'POST',
        body: JSON.stringify({
          number: Number(number),
          label: label.trim() || `Table ${number}`,
          capacity: Number(capacity) || 4,
        }),
      });
      setLabel('');
      setNumber(String(Number(number) + 1));
      await onRefresh();
      onToast('Dining table created with unique QR token.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create table.');
    } finally {
      setCreating(false);
    }
  };

  const openQr = async (table: DiningTable) => {
    try {
      const res = await apiFetch<{ url: string; dataUrl: string; table: DiningTable }>(
        `/api/admin/tables/${table.id}/qr`
      );
      setQrModal(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load QR code.');
    }
  };

  const handleRotate = async (tableId: string) => {
    try {
      await apiFetch(`/api/admin/tables/${tableId}/rotate-qr`, { method: 'POST' });
      await onRefresh();
      if (qrModal?.table.id === tableId) {
        const res = await apiFetch<{ url: string; dataUrl: string; table: DiningTable }>(
          `/api/admin/tables/${tableId}/qr`
        );
        setQrModal(res);
      }
      onToast('Previous QR revoked and new token issued.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to rotate QR.');
    }
  };

  const handleResetSession = async (tableId: string) => {
    try {
      await apiFetch(`/api/admin/tables/${tableId}/reset-session`, { method: 'POST' });
      await onRefresh();
      onToast('Table session reset to Available.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to reset session.');
    }
  };

  const downloadQr = () => {
    if (!qrModal) return;
    const a = document.createElement('a');
    a.href = qrModal.dataUrl;
    a.download = `${restaurant.slug}-table-${qrModal.table.number}-qr.png`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-wrap items-end gap-3"
      >
        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
            Table #
          </label>
          <input
            type="number"
            min={1}
            max={500}
            required
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            className="w-24 h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
          />
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
            Label
          </label>
          <input
            type="text"
            placeholder="e.g. Patio 11"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
            Seats
          </label>
          <input
            type="number"
            min={1}
            max={40}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            className="w-24 h-10 px-3 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm font-mono"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="h-10 px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold hover:bg-orange-600 dark:hover:bg-orange-500 dark:hover:text-white transition"
        >
          {creating ? 'Adding...' : 'Add table'}
        </button>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {tables.map((t) => (
          <div
            key={t.id}
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-zinc-500 tabular-nums">
                  Table {t.number}
                </span>
                <TableStatusText status={t.status} />
              </div>
              <h3 className="mt-1 font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                {t.label}
              </h3>
              <p className="text-xs text-zinc-500 tabular-nums">
                {t.capacity} seats · Token: <span className="font-mono">{t.qrToken.slice(0, 8)}…</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void openQr(t)}
                className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <QrCode className="w-3.5 h-3.5" />
                View QR
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/menu/${restaurant.slug}/${t.qrToken}`)}
                className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open
              </button>
              <button
                type="button"
                onClick={() => void handleRotate(t.id)}
                className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium inline-flex items-center justify-center gap-1 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900"
              >
                <RefreshCw className="w-3 h-3" />
                Rotate QR
              </button>
              <button
                type="button"
                onClick={() => void handleResetSession(t.id)}
                className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium inline-flex items-center justify-center gap-1 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* QR Code Preview / Print Modal */}
      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 text-center">
            <div className="flex items-center justify-between no-print">
              <h3 className="font-display text-base font-bold">
                {qrModal.table.label} QR Code
              </h3>
              <button type="button" onClick={() => setQrModal(null)} className="p-1.5">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 p-4 rounded-xl bg-white border border-zinc-200 inline-block">
              <img
                src={qrModal.dataUrl}
                alt={`QR code for ${qrModal.table.label}`}
                className="w-56 h-56 mx-auto"
              />
              <p className="mt-2 font-display text-sm font-bold text-zinc-900">
                {restaurant.name}
              </p>
              <p className="text-xs text-zinc-600">
                Table {qrModal.table.number} · Scan to order
              </p>
            </div>

            <p className="mt-3 font-mono text-[11px] text-zinc-500 break-all no-print">
              {qrModal.url}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2 no-print">
              <button
                type="button"
                onClick={downloadQr}
                className="h-10 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-10 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
