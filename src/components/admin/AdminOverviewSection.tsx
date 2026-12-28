import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency, type AnalyticsSummary } from '../../types/restaurant.ts';

interface Props {
  analytics: AnalyticsSummary;
  symbol: string;
}

export function AdminOverviewSection({ analytics, symbol }: Props) {
  const kpis = [
    { label: 'Total revenue', value: formatCurrency(analytics.totalRevenue, symbol) },
    { label: "Today's orders", value: String(analytics.todaysOrders) },
    { label: 'Active tables', value: `${analytics.activeTables} / ${analytics.totalTables}` },
    { label: 'Pending orders', value: String(analytics.pendingOrders) },
    { label: 'Completed orders', value: String(analytics.completedOrders) },
    { label: 'Avg order value', value: formatCurrency(analytics.averageOrderValue, symbol) },
  ];

  return (
    <div className="space-y-6">
      {/* Flat KPI Grid with crisp tabular figures */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{k.label}</p>
            <p className="mt-2 font-mono text-xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {k.value}
            </p>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                Revenue trend (14 days)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Combined QR &amp; waiter order revenue
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.dailySales}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ea580c" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#ea580c" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" opacity={0.4} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#71717a" />
                <YAxis tick={{ fontSize: 11 }} stroke="#71717a" />
                <Tooltip
                  formatter={(value: unknown) => [
                    formatCurrency(Number(value), symbol),
                    'Revenue',
                  ]}
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #e4e4e7',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#ea580c"
                  strokeWidth={2}
                  fill="url(#revGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
            Category sales
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
            Live order share by menu group
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.categorySales} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" opacity={0.35} />
                <XAxis type="number" tick={{ fontSize: 11 }} stroke="#71717a" />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={90}
                  tick={{ fontSize: 11 }}
                  stroke="#71717a"
                />
                <Tooltip
                  formatter={(value: unknown) => [
                    formatCurrency(Number(value), symbol),
                    'Sales',
                  ]}
                />
                <Bar dataKey="revenue" fill="#18181b" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Tables Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
              Best-selling items
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                <tr>
                  <th className="py-2.5 px-5 font-medium">Dish</th>
                  <th className="py-2.5 px-5 font-medium text-right">Qty</th>
                  <th className="py-2.5 px-5 font-medium text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {analytics.topItems.map((it) => (
                  <tr key={it.name} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="py-2.5 px-5 font-medium">{it.name}</td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums">{it.count}</td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums">
                      {formatCurrency(it.revenue, symbol)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 grid gap-6">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
            <h3 className="font-display text-sm font-bold mb-3">Order source breakdown</h3>
            <div className="space-y-3 text-sm tabular-nums">
              {analytics.sourceBreakdown.map((src) => (
                <div key={src.source} className="flex items-center justify-between">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {src.source === 'QR' ? 'Customer QR' : 'Waiter mobile'}
                  </span>
                  <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
                    {src.count} orders · {formatCurrency(src.revenue, symbol)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
            <h3 className="font-display text-sm font-bold mb-3">Payment methods</h3>
            <div className="space-y-3 text-sm tabular-nums">
              {analytics.paymentBreakdown.length === 0 ? (
                <p className="text-xs text-zinc-500">No captured payments yet.</p>
              ) : (
                analytics.paymentBreakdown.map((p) => (
                  <div key={p.method} className="flex items-center justify-between">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">{p.method}</span>
                    <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
                      {p.count} tx · {formatCurrency(p.amount, symbol)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
