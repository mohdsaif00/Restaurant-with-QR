/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { getSession, subscribeSession, validateSession } from './lib/api.ts';
import { testConnection } from './lib/firebase.ts';
import { UserRole, type AuthSession } from './types/restaurant.ts';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { CustomerMenuView } from './components/CustomerMenuView.tsx';
import { KitchenView } from './components/KitchenView.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { LoginView } from './components/LoginView.tsx';
import { StandaloneMenuPage } from './components/StandaloneMenuPage.tsx';
import { WaiterView } from './components/WaiterView.tsx';
import { ErrorBoundary } from './components/shared/ErrorBoundary.tsx';

function AccessDenied({
  message,
  onNavigate,
}: {
  message: string;
  onNavigate: (path: string) => void;
}) {
  return (
    <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 text-center">
        <h1 className="font-display text-xl font-bold text-zinc-900 dark:text-zinc-100">
          Access restricted
        </h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{message}</p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-sm font-medium"
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium"
          >
            Switch account
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [session, setSessionState] = useState<AuthSession | null>(() => getSession());
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('restro_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    void testConnection();
    void validateSession();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem('restro_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage quota errors
    }
  }, [isDark]);

  useEffect(() => {
    const unsub = subscribeSession(setSessionState);
    const onPopState = () => setPathname(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => {
      unsub();
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0 });
  }, []);

  const toggleTheme = useCallback(() => setIsDark((v) => !v), []);

  const renderRoute = () => {
    const params = new URLSearchParams(window.location.search);

    // Dedicated external menu-only ordering page: /order or /?page=order
    if (pathname.startsWith('/order') || params.get('page') === 'order') {
      const slug = params.get('menu');
      const safeSlug = slug && /^[a-z0-9-]+$/.test(slug) ? slug : 'spice-garden';
      return <StandaloneMenuPage restaurantSlug={safeSlug} />;
    }

    // Public QR Menu route: /menu/:slug/:tableToken or /menu/:slug?table=N or /?menu=:slug&table=:tableToken
    const menuMatch = pathname.match(/^\/menu\/([a-z0-9-]+)\/([a-zA-Z0-9_-]+)\/?$/);
    if (menuMatch) {
      return (
        <CustomerMenuView
          restaurantSlug={menuMatch[1]}
          tableToken={menuMatch[2]}
          tableLocked
          onNavigate={navigate}
        />
      );
    }

    const menuSlugMatch = pathname.match(/^\/menu\/([a-z0-9-]+)\/?$/);
    if (menuSlugMatch) {
      const qTableRaw = params.get('table');
      const tableNumber = qTableRaw && /^\d{1,3}$/.test(qTableRaw) ? Number(qTableRaw) : undefined;
      return (
        <CustomerMenuView
          restaurantSlug={menuSlugMatch[1]}
          tableNumber={tableNumber}
          tableLocked={Boolean(tableNumber)}
          onNavigate={navigate}
        />
      );
    }

    const qMenu = params.get('menu');
    const qTable = params.get('table');
    if (qMenu && /^[a-z0-9-]+$/.test(qMenu)) {
      if (qTable && /^\d{1,3}$/.test(qTable)) {
        return (
          <CustomerMenuView
            restaurantSlug={qMenu}
            tableNumber={Number(qTable)}
            tableLocked
            onNavigate={navigate}
          />
        );
      }
      const hasToken = Boolean(qTable && /^[a-zA-Z0-9_-]+$/.test(qTable));
      const safeTable = hasToken
        ? (qTable as string)
        : qMenu === 'bombay-bistro'
        ? 'bb_t1_4xK9pM2vR7qN'
        : 'sg_t1_9kF2mQ7pX4vR';
      return (
        <CustomerMenuView
          restaurantSlug={qMenu}
          tableToken={safeTable}
          tableLocked={hasToken}
          onNavigate={navigate}
        />
      );
    }

    if (pathname.startsWith('/login')) {
      return <LoginView onNavigate={navigate} />;
    }

    if (pathname.startsWith('/waiter')) {
      if (!session) return <LoginView onNavigate={navigate} redirectTo="/waiter" />;
      if (
        ![
          UserRole.WAITER,
          UserRole.RESTAURANT_OWNER,
          UserRole.RESTAURANT_ADMIN,
          UserRole.SUPER_ADMIN,
        ].includes(session.user.role)
      ) {
        return (
          <AccessDenied
            message="This workspace is reserved for waiters and restaurant administrators."
            onNavigate={navigate}
          />
        );
      }
      return <WaiterView session={session} onNavigate={navigate} />;
    }

    if (pathname.startsWith('/kitchen')) {
      if (!session) return <LoginView onNavigate={navigate} redirectTo="/kitchen" />;
      if (
        ![
          UserRole.CHEF,
          UserRole.RESTAURANT_OWNER,
          UserRole.RESTAURANT_ADMIN,
          UserRole.SUPER_ADMIN,
        ].includes(session.user.role)
      ) {
        return (
          <AccessDenied
            message="This display is reserved for kitchen staff and restaurant administrators."
            onNavigate={navigate}
          />
        );
      }
      return <KitchenView session={session} onNavigate={navigate} />;
    }

    if (pathname.startsWith('/admin')) {
      if (!session) return <LoginView onNavigate={navigate} redirectTo="/admin" />;
      if (
        ![
          UserRole.CASHIER,
          UserRole.RESTAURANT_OWNER,
          UserRole.RESTAURANT_ADMIN,
          UserRole.SUPER_ADMIN,
        ].includes(session.user.role)
      ) {
        return (
          <AccessDenied
            message="Admin dashboards require Cashier, Restaurant Admin, Owner, or Super Admin permissions."
            onNavigate={navigate}
          />
        );
      }
      return (
        <AdminDashboard
          session={session}
          onNavigate={navigate}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />
      );
    }

    return (
      <LandingPage
        onNavigate={navigate}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />
    );
  };

  return <ErrorBoundary>{renderRoute()}</ErrorBoundary>;
}
