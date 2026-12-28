import { useState, type FormEvent } from 'react';
import { ExternalLink, RotateCcw } from 'lucide-react';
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

  const handleResetSession = async (tableId: string) => {
    try {
      await apiFetch(`/api/admin/tables/${tableId}/reset-session`, { method: 'POST' });
      await onRefresh();
      onToast('Table session reset to Available.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to reset session.');
    }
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
                onClick={() => onNavigate(`/menu/${restaurant.slug}/${t.qrToken}`)}
                className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open menu
              </button>
              <button
                type="button"
                onClick={() => void handleResetSession(t.id)}
                className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
