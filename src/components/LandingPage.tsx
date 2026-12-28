import { useEffect, useState } from 'react';
import { ArrowRight, ChefHat, LayoutDashboard, QrCode, Smartphone } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { PWAInstallButton } from './shared/PWAInstallButton.tsx';
import { QrPreviewModal } from './shared/QrPreviewModal.tsx';
import { TableStatusText } from './shared/StatusLabels.tsx';
import type { TableStatus } from '../types/restaurant.ts';

interface TableSummary {
  number: number;
  label: string;
  capacity: number;
  status: TableStatus;
  qrToken: string;
}

interface LandingPageProps {
  onNavigate: (path: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const HERO_IMG = '/src/assets/images/hero_spice_garden_1798498503100.jpg';

export function LandingPage({ onNavigate, isDark, onToggleTheme }: LandingPageProps) {
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrTable, setQrTable] = useState<TableSummary | null>(null);

  useEffect(() => {
    apiFetch<{ tables: TableSummary[] }>('/api/public/restaurants/spice-garden/tables')
      .then((res) => setTables(res.tables))
      .catch(() => setTables([]))
      .finally(() => setLoading(false));
  }, []);

  const firstToken = tables[0]?.qrToken || 'sg_t1_9kF2mQ7pX4vR';

  return (
    <div className="min-h-screen bg-[#fafaf8] text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="border-b border-zinc-200 dark:border-zinc-800 bg-[#fafaf8]/90 dark:bg-zinc-950/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
          >
            Restaurant OS
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600 dark:text-zinc-400">
            <button
              type="button"
              onClick={() => onNavigate(`/menu/spice-garden/${firstToken}`)}
              className="hover:text-zinc-900 dark:hover:text-zinc-100 transition whitespace-nowrap shrink-0"
            >
              QR Menu
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/waiter')}
              className="hover:text-zinc-900 dark:hover:text-zinc-100 transition whitespace-nowrap shrink-0"
            >
              Waiter
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/kitchen')}
              className="hover:text-zinc-900 dark:hover:text-zinc-100 transition whitespace-nowrap shrink-0"
            >
              Kitchen
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="hover:text-zinc-900 dark:hover:text-zinc-100 transition whitespace-nowrap shrink-0"
            >
              Admin
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium hover:bg-zinc-800 dark:hover:bg-white transition whitespace-nowrap shrink-0"
          >
            Sign in
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6">
        {/* Hero Split */}
        <section className="py-12 lg:py-16 grid lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-between gap-8">
            <div>
              <p className="text-xs font-medium text-orange-600 dark:text-orange-400">
                Spice Garden · New Delhi
              </p>
              <h1
                className="mt-3 font-display font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-[1.06]"
                style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.6rem)', textWrap: 'balance' }}
              >
                Every table, order, and kitchen station in sync.
              </h1>
              <p className="mt-5 text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-[46ch]">
                Guests scan a table QR to order straight to the kitchen. Waiters capture floor
                tickets on mobile. Chefs run live station boards while managers track revenue and
                table turnover.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate(`/menu/spice-garden/${firstToken}`)}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-orange-600 text-white text-sm font-semibold hover:bg-orange-700 transition whitespace-nowrap shrink-0"
                >
                  Open customer QR menu
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setQrTable(
                      tables[0] || {
                        number: 1,
                        label: 'Window 1',
                        capacity: 2,
                        status: 'AVAILABLE' as TableStatus,
                        qrToken: firstToken,
                      }
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                  Scan QR code
                </button>
              </div>
            </div>

            <div className="pt-6 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                <span>27 dishes</span>
                <span aria-hidden="true">·</span>
                <span>10 tables</span>
                <span aria-hidden="true">·</span>
                <span>Live kitchen sync</span>
              </div>
              <div className="flex items-center gap-2">
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition whitespace-nowrap shrink-0"
                >
                  {isDark ? 'Light mode' : 'Dark mode'}
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 relative min-h-[300px] lg:min-h-[460px] rounded-2xl overflow-hidden bg-zinc-900">
            <img
              src={HERO_IMG}
              alt="Spice Garden contemporary Indian dining table with copper bowls and tandoori platter"
              referrerPolicy="no-referrer"
              className="w-full h-full lg:h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent flex items-end p-6 lg:p-8">
              <div className="text-white">
                <p className="text-xs font-medium text-orange-300">Demo Restaurant · Connaught Place</p>
                <p className="mt-1 font-display text-2xl font-semibold">
                  Spice Garden — Smart Ordering
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4-Column Workspace Launcher Strip */}
        <section className="py-10 border-t border-zinc-200 dark:border-zinc-800">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                icon: QrCode,
                title: 'Customer QR Menu',
                desc: 'Browse categories, customize spice notes, place orders, track status, and request bills.',
                action: 'Launch Table 1',
                path: `/menu/spice-garden/${firstToken}`,
              },
              {
                icon: Smartphone,
                title: 'Waiter Mobile',
                desc: 'View assigned tables, build tickets fast on phone, and route orders to the kitchen.',
                action: 'Open waiter app',
                path: '/waiter',
              },
              {
                icon: ChefHat,
                title: 'Kitchen Display (KDS)',
                desc: 'Live 4-column queue with audio alerts, station filtering, and instant status updates.',
                action: 'Open kitchen board',
                path: '/kitchen',
              },
              {
                icon: LayoutDashboard,
                title: 'Admin & Analytics',
                desc: 'Manage menus, QR rotation, staff, payments, revenue charts, and multi-tenant brands.',
                action: 'Open dashboard',
                path: '/admin',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  className="group text-left bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 hover:border-orange-500/60 transition flex flex-col justify-between min-h-[190px]"
                >
                  <div>
                    <Icon className="w-5 h-5 text-orange-600 dark:text-orange-400" strokeWidth={1.8} />
                    <h2 className="mt-4 font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                      {item.title}
                    </h2>
                    <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100 group-hover:text-orange-600 dark:group-hover:text-orange-400 transition">
                    {item.action}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live QR Table Preview Grid */}
        <section className="py-12 border-t border-zinc-200 dark:border-zinc-800">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                Preview any table QR menu
              </h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Each dining table carries a cryptographically random, revocable token scoped to Spice Garden.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="text-sm font-medium text-orange-600 dark:text-orange-400 hover:underline whitespace-nowrap shrink-0"
            >
              Manage &amp; print QR codes
            </button>
          </div>

          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            {loading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-24 rounded-xl bg-zinc-200/70 dark:bg-zinc-900 animate-pulse"
                  />
                ))
              : tables.map((t) => (
                  <div
                    key={t.qrToken}
                    className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 hover:border-zinc-400 dark:hover:border-zinc-600 transition flex flex-col justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate(`/menu/spice-garden/${t.qrToken}`)}
                      className="text-left w-full"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                          T{String(t.number).padStart(2, '0')}
                        </span>
                        <TableStatusText status={t.status} />
                      </div>
                      <p className="mt-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {t.label}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {t.capacity} seats
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrTable(t)}
                      className="w-full h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      Show QR
                    </button>
                  </div>
                ))}
          </div>
        </section>

        {/* Demo Account Reference */}
        <section className="py-12 border-t border-zinc-200 dark:border-zinc-800">
          <div className="grid lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4">
              <h2 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                Demo staff access
              </h2>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Sign in with any role below to test role-based permissions, multi-tenant switching,
                and real-time kitchen sync. Demo credentials are disabled when demo mode is turned off.
              </p>
            </div>
            <div className="lg:col-span-8 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-4 font-medium">Email</th>
                    <th className="py-3 px-4 font-medium">Workspace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {[
                    { role: 'Super Admin', email: 'superadmin@demo.com', area: 'All restaurants & subscriptions' },
                    { role: 'Restaurant Admin', email: 'admin@demo.com', area: 'Spice Garden management & analytics' },
                    { role: 'Waiter', email: 'waiter@demo.com', area: 'Mobile floor ordering & bills' },
                    { role: 'Chef', email: 'chef@demo.com', area: 'Real-time kitchen display board' },
                  ].map((row) => (
                    <tr key={row.email} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className="py-3 px-4 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                        {row.role}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                        {row.email}
                      </td>
                      <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                        {row.area}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span>
                  Demo password: <code className="font-mono text-zinc-900 dark:text-zinc-100">Demo@12345</code>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="font-medium text-orange-600 dark:text-orange-400 hover:underline"
                >
                  Open sign-in page
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800 mt-8">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
          <span>Restaurant OS · Smart QR Ordering &amp; Operations</span>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => onNavigate('/waiter')} className="hover:text-zinc-900 dark:hover:text-zinc-100">
              Waiter
            </button>
            <button type="button" onClick={() => onNavigate('/kitchen')} className="hover:text-zinc-900 dark:hover:text-zinc-100">
              Kitchen
            </button>
            <button type="button" onClick={() => onNavigate('/admin')} className="hover:text-zinc-900 dark:hover:text-zinc-100">
              Admin
            </button>
          </div>
        </div>
      </footer>

      {qrTable && (
        <QrPreviewModal
          title={`${qrTable.label} QR Code`}
          subtitle={`Spice Garden · Table ${qrTable.number} · Scan to open menu`}
          url={`${window.location.origin}/menu/spice-garden/${qrTable.qrToken}`}
          fileName={`spice-garden-table-${qrTable.number}-qr.png`}
          onClose={() => setQrTable(null)}
          onOpen={() => onNavigate(`/menu/spice-garden/${qrTable.qrToken}`)}
        />
      )}
    </div>
  );
}
