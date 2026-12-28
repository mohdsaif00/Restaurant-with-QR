# Restaurant OS — QR Ordering & Restaurant Management SaaS

Full-stack Restaurant Management and Smart QR Ordering platform featuring:

- **Customer QR Menu** (`/menu/spice-garden/:tableToken`): mobile-first browsing, search, veg filter, categories, cart drawer, special instructions, live Socket.IO order tracking, bill requests, and dining feedback.
- **Waiter Mobile Console** (`/waiter`): assigned tables, fast order builder, bill requests, and live kitchen status updates.
- **Kitchen Display System (KDS)** (`/kitchen`): real-time 4-column board (`New`, `Accepted`, `Preparing`, `Ready`) with station filters, Web Audio chimes, auto-reconnection, and polling fallback.
- **Admin & Super Admin Suite** (`/admin`): revenue & category charts, full menu/category CRUD, table & printable QR code generator with token rotation, staff & customer views, demo payment ledger, audit logs, restaurant settings, and multi-tenant management.
- **PWA Ready**: install prompt, Web App Manifest, and PNG icon suite.

## Demo Accounts (Development / Demo Mode)

Password for all demo accounts: `Demo@12345`

| Role | Email | Default Route |
| --- | --- | --- |
| Super Admin | `superadmin@demo.com` | `/admin` |
| Restaurant Admin | `admin@demo.com` | `/admin` |
| Waiter | `waiter@demo.com` | `/waiter` |
| Chef | `chef@demo.com` | `/kitchen` |

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

The Express + Socket.IO server runs on `http://localhost:3000`.

## Scripts

- `npm run dev` — Start full-stack Express + Socket.IO + Vite dev server
- `npm run build` — Build production frontend bundle to `dist/`
- `npm start` — Run server
- `npm run lint` — TypeScript check
- `npm run lint:rules` — Lint Firestore security rules
