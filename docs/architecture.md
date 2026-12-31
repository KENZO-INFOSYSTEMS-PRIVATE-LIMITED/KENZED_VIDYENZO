# Architecture

Vidyenzo is a zero-dependency Node.js (v24+) Education ERP backed by PostgreSQL.

## Request flow

```text
HTTP Request
   │
   ▼
src/server.js              (HTTP listener & top-level error boundary)
   │
   ▼
src/routes/router.js       (Static files, /verify, CSRF guard, auth check, API dispatch)
   ├── Static assets   ──► public/ (index.html, css/, js/, assets/, sw.js, app.webmanifest)
   ├── Public & Auth   ──► src/routes/public.js & src/core/auth.js
   ├── Boot payload    ──► src/routes/boot.js
   ├── Generic CRUD    ──► src/core/repository.js ──► src/domain/hooks.js
   ├── Named actions   ──► src/domain/actions/*   ──► src/domain/helpers.js
   ├── Files           ──► src/core/files.js
   ├── Print & Tally   ──► src/services/print.js
   └── External APIs   ──► src/services/integrations.js
                                    │
                                    ▼
                             src/core/db.ts (PostgreSQL through db-worker.ts + schema synced from src/domain/model.ts)
```

## Layer responsibilities

| Layer | Responsibility |
|---|---|
| `src/config/` | Environment variables, resolved paths (`ROOT`, `DATA`, `PUBLIC`), upload limits, MIME maps, and CSP/security headers. |
| `src/core/` | Framework-free infrastructure: database wrapper & schema sync, error types & database error mapping, scrypt auth & RBAC, HTTP/CSV helpers, generic entity repository, and file upload/streaming authorization. |
| `src/domain/` | All ERP business rules: `model.js` defines modules, tables, fields, and roles; `hooks.js` enforces invariants on generic CRUD saves/deletes; `helpers.js` provides shared calculations (ledger postings, invoices, SGPA/CGPA, clearance); `actions/` exposes named business operations split by functional area. |
| `src/services/` | Output rendering and external integrations: printable HTML documents, certificate verification page, Tally XML export, Koha REST search, and outbound email/SMS gateway flushing. |
| `src/routes/` | HTTP request routing, public application submission with IP rate limiting, and session boot payload assembly. |
| `src/db/` | Database bootstrap defaults (`base()`) and deterministic fictional demo institute seeder (`seed()`). |
| `public/` | Zero-build browser portal organized into `css/`, `js/`, and `assets/`, with PWA shell entry files at root. |

## Adding a new field or entity

1. Define the field or entity in [`src/domain/model.js`](../src/domain/model.js). On next server start, `src/core/db.js` automatically creates new tables or runs `ALTER TABLE ... ADD COLUMN` for missing columns.
2. Add any save/delete validation or side effects in [`src/domain/hooks.js`](../src/domain/hooks.js).
3. If the feature needs a multi-step operation beyond CRUD, add it to the appropriate module under `src/domain/actions/` and add read-only action names to `READS` (or async actions to `ASYNC`) in `src/domain/actions/index.js`.
4. Add or update end-to-end checks in [`test/e2e.js`](../test/e2e.js) and run `npm test`.
