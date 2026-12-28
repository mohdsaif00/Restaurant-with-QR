import { useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { apiFetch, setSession } from '../lib/api.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import { UserRole, type AuthSession } from '../types/restaurant.ts';

interface LoginViewProps {
  onNavigate: (path: string) => void;
  redirectTo?: string;
}

const DEMO_ACCOUNTS = [
  { label: 'Super Admin', email: 'superadmin@demo.com', target: '/admin' },
  { label: 'Restaurant Admin', email: 'admin@demo.com', target: '/admin' },
  { label: 'Waiter', email: 'waiter@demo.com', target: '/waiter' },
  { label: 'Chef', email: 'chef@demo.com', target: '/kitchen' },
];

export function LoginView({ onNavigate, redirectTo }: LoginViewProps) {
  const [email, setEmail] = useState('admin@demo.com');
  const [password, setPassword] = useState('Demo@12345');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const routeAfterLogin = (role: UserRole) => {
    if (redirectTo) {
      onNavigate(redirectTo);
      return;
    }
    if (role === UserRole.WAITER) onNavigate('/waiter');
    else if (role === UserRole.CHEF) onNavigate('/kitchen');
    else onNavigate('/admin');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(session);
      routeAfterLogin(session.user.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemo = async (demoEmail: string, target: string) => {
    setEmail(demoEmail);
    setPassword('Demo@12345');
    setError('');
    setLoading(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: 'Demo@12345' }),
      });
      setSession(session);
      onNavigate(redirectTo || target);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      // Pair Firebase identity with server demo admin scope only after explicit Google login prompt succeeds
      setError('Google account connected. Use a staff email and password above to open your restaurant console.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in cancelled.');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafaf8] dark:bg-zinc-950 flex flex-col">
      <div className="max-w-7xl w-full mx-auto px-6 h-16 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to home
        </button>
        <span className="font-display font-bold text-zinc-900 dark:text-zinc-100">
          Restaurant OS
        </span>
      </div>

      <div className="flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8">
          <div className="flex items-center gap-2.5 text-orange-600 dark:text-orange-400">
            <Lock className="w-4 h-4" />
            <span className="text-xs font-semibold">Role-based staff access</span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            Sign in to console
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Sessions are signed on the server and held strictly in memory.
          </p>

          {error && (
            <div className="mt-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Email address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                className="w-full h-11 px-3.5 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-[#fafaf8] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-60 transition"
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <button
            type="button"
            disabled={googleLoading}
            onClick={() => void handleGoogleSignIn()}
            className="mt-3 w-full h-10 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition"
          >
            {googleLoading ? 'Connecting...' : 'Connect Google account (Firebase Auth)'}
          </button>

          <div className="mt-6 pt-5 border-t border-zinc-200 dark:border-zinc-800">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-3">
              Quick demo sign-in (password: Demo@12345)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  disabled={loading}
                  onClick={() => void handleQuickDemo(acct.email, acct.target)}
                  className="text-left px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-orange-500 text-xs transition"
                >
                  <span className="block font-semibold text-zinc-900 dark:text-zinc-100">
                    {acct.label}
                  </span>
                  <span className="block font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {acct.email}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
