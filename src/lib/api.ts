import type { AuthSession } from '../types/restaurant.ts';
import { handleStaticDemoRequest } from './staticDemoApi.ts';

// Session token lives strictly in memory (never written to localStorage/sessionStorage).
let activeSession: AuthSession | null = null;
let staticDemoMode = false;
const listeners = new Set<(session: AuthSession | null) => void>();

export function getSession(): AuthSession | null {
  return activeSession;
}

export function setSession(session: AuthSession | null): void {
  activeSession = session;
  for (const fn of listeners) fn(session);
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
    return handleStaticDemoRequest<T>(path, options, activeSession);
  }

  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : null) || `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}
