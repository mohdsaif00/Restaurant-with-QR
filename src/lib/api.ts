import type { AuthSession } from '../types/restaurant.ts';
import { handleStaticDemoRequest } from './staticDemoApi.ts';

const SESSION_KEY = 'rest_os_staff_session_v1';
const STATIC_MODE_KEY = 'rest_os_static_mode_v1';

function loadStoredSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.token || !parsed?.user?.role || !parsed?.expiresAt) return null;
    if (Date.now() >= new Date(parsed.expiresAt).getTime()) {
      window.localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function loadStaticMode(): boolean {
  try {
    return window.localStorage.getItem(STATIC_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

let activeSession: AuthSession | null = typeof window !== 'undefined' ? loadStoredSession() : null;
let staticDemoMode = typeof window !== 'undefined' ? loadStaticMode() : false;
const listeners = new Set<(session: AuthSession | null) => void>();

export function getSession(): AuthSession | null {
  return activeSession;
}

export function setSession(session: AuthSession | null): void {
  activeSession = session;
  try {
    if (session) {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
  for (const fn of listeners) fn(session);
}

export function isStaticDemoMode(): boolean {
  return staticDemoMode;
}

export function subscribeSession(fn: (session: AuthSession | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (staticDemoMode && path.startsWith('/api/')) {
    return handleStaticDemoRequest<T>(path, options, activeSession);
  }

  const headers = new Headers(options.headers);
  if (activeSession?.token) {
    headers.set('Authorization', `Bearer ${activeSession.token}`);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';

  // Static deployments (e.g. Vercel without server.ts) return non-JSON 404/405 for /api/* routes.
  // Automatically engage the local demo engine so all roles, menus, and QR previews keep working.
  if (
    path.startsWith('/api/') &&
    (res.status === 404 || res.status === 405) &&
    !contentType.includes('application/json')
  ) {
    staticDemoMode = true;
    try {
      window.localStorage.setItem(STATIC_MODE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    return handleStaticDemoRequest<T>(path, options, activeSession);
  }

  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    if (res.status === 401 && path.startsWith('/api/') && path !== '/api/auth/login') {
      setSession(null);
    }
    const message =
      (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : null) || `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

/**
 * Checks whether a stored staff session is still valid on the backend.
 * On static deployments (where /api/* returns non-JSON 404), apiFetch
 * switches to static demo mode and leaves the local session intact.
 */
export async function validateSession(): Promise<void> {
  if (!activeSession || staticDemoMode) return;
  try {
    await apiFetch<{ user: AuthSession['user'] }>('/api/auth/me');
  } catch {
    // 401 already clears activeSession inside apiFetch; ignore transient network errors.
  }
}

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}
