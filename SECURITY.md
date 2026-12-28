# Security Architecture & Production Hardening Guide

Restaurant OS implements layered security controls across authentication, authorization, ordering logic, QR codes, real-time sockets, and Firestore rules. No application is 100% immune to risk; review and harden these controls before public production deployment.

## Implemented Safeguards

- **Authentication & Sessions**
  - Staff passwords are salted and hashed with `crypto.scryptSync` and verified via `crypto.timingSafeEqual`.
  - Session tokens are signed with HMAC-SHA256 using `process.env.SESSION_SECRET` (with an ephemeral CSPRNG fallback during local development) and held strictly in JavaScript memory rather than `localStorage`.
  - Logout revokes the token server-side by `jti`.
  - Generic login errors prevent account enumeration.
  - Per-IP sliding-window rate limits protect `/api/auth/login` and public QR endpoints.
- **Role-Based Access Control (RBAC) & Tenant Isolation**
  - Every operational, admin, and super-admin endpoint checks verified roles on the server.
  - Non-Super-Admin requests are strictly scoped to `req.auth.restaurantId`, preventing cross-tenant access.
  - Customers querying `/api/public/menu/:slug/:tableToken` only receive orders tied to their own table token.
- **Business Logic & Payments**
  - Order subtotals, GST, and totals are always computed on the server from authoritative menu prices; client totals are ignored.
  - `idempotencyKey` guards prevent duplicate orders and duplicate demo payment captures.
  - Order transitions are validated against `ALLOWED_ORDER_TRANSITIONS`.
  - Optional `/api/admin/payments/razorpay/verify` performs timing-safe HMAC-SHA256 signature verification against `process.env.RAZORPAY_KEY_SECRET`.
- **QR Code Security**
  - Table tokens are generated using `crypto.randomBytes(12).toString('base64url')` (no sequential IDs exposed in public URLs).
  - Admins can revoke and rotate any table's QR token immediately.
- **Input Validation & Web Headers**
  - All API inputs are validated with Zod schemas and capped at `1mb` JSON payloads.
  - Responses include `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security` in production.
- **Firestore Security Rules**
  - `firestore.rules` enforces default-deny, verified emails, `isValidId()` path validation, strict key allowlists (`hasAll`/`hasOnly`), timestamp integrity, and owner/admin PII isolation. Rules are validated with `@firebase/eslint-plugin-security-rules`.

## Required Production Hardening

1. Set a strong random `SESSION_SECRET` and set `DEMO_MODE=false` to disable seeded demo accounts.
2. Back sessions, orders, rate-limit counters, and Socket.IO adapters with persistent PostgreSQL/Firestore + Redis for multi-instance deployments.
3. Configure verified Razorpay webhook handlers and store keys exclusively in your secret manager.
4. Restrict CORS origins to your deployed HTTPS domain and terminate TLS at your reverse proxy or load balancer.
5. Run periodic `npm audit` scans and review/update Firestore security rules before broadening access.
