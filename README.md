# Vidyenzo

Education ERP developed by **Kenzo Infosystems Private Limited**. The name joins *Vidya* (knowledge) and *Kenzo*.

It covers 45 modules in one web portal, which also installs on phones as the student and faculty app.

## Run the demo

Needs [Node.js](https://nodejs.org) 24 or newer. Run `npm install` once (it installs TypeScript), then:

```bash
npm start
```

`npm start` compiles the TypeScript sources in `src/` into `dist/` and starts the server.

Open http://127.0.0.1:4600 (on Windows, double-click `start.bat`). The first start creates a fictional institute. Use the "Try the demo as" buttons to sign in as any role. Demo logins can also be typed in; their shared password is `DEMO_PASSWORD` in `src/db/seed.js`.

To start the demo again from scratch, stop the server and delete the `data` folder.

## Set up a real institute

```bash
set VIDYENZO_DATA=D:\vidyenzo-data
npm run init -- admin@college.edu "College name"
npm start
```

This creates an empty database and prints a one-time administrator password. Then add, in this order: campus and departments, employees, programs, batches, courses, students. Most tables accept CSV import.

See [`.env.example`](.env.example) for all configuration options.

| Variable | Meaning | Default |
|---|---|---|
| `VIDYENZO_DATA` | Folder for the database and uploads. Back up this whole folder. | `data` |
| `PORT`, `HOST` | Address to listen on. Use `HOST=0.0.0.0` to serve a network. | `4600`, `127.0.0.1` |
| `HTTPS=1` | Set when an HTTPS proxy is in front, so cookies are marked secure. | off |
| `ALLOW_DEMO=1` | Allow running a demo database on a non-loopback address (not recommended). | off |
| `TRUST_PROXY=1` | Set when the proxy in front adds `X-Forwarded-For`, so attempt limits apply to each visitor. | off |
| `WEBAUTHN_ORIGIN` | The public address, such as `https://erp.college.edu`. Fingerprint sign-in is tied to it. | from the request |
| `SMTP_URL`, `MAIL_FROM` | Mail server and sender address for sign-in codes and email notices. | off |

To put it online for real users, follow [DEPLOY.md](DEPLOY.md). A database with demo logins refuses to start on a network address or behind a proxy.

## Modules

| Area | Modules |
|---|---|
| Overview | Analytics |
| Admissions | Enquiries, Admission, Campaign |
| Academics | Calendar, Time Table, Attendance, Assignment, Examinations & Mark-sheet, Completion, Program, Course, Outcome-Based Education |
| Student life | Student Information, Certificates & Documents, Grievance, Medical Care, Placement, Disciplinary, Scholarship, Alumni, Elections, Survey & Feedback |
| People | Employee, Human Resource, Task, Committee |
| Finance | Fees, Inventory, Integration with Accounting |
| Campus | Library (Koha), Transport, Hostel, Front Desk, Event, Security Gate |
| Administration | Institute Setup, User & Roles, Messaging & Notifications, File |
| Portals & apps | Student Portal, Faculty Portal, Applicant Portal, Student Mobile App, Faculty Mobile App |

## Connections that need your accounts

- **Koha**: enter the staff address and an API user under Institute Setup, Settings. Searches titles and imports them. Not yet tried against a live Koha server.
- **Email**: set `SMTP_URL` to send through any mail server.
- **SMS**, and email without `SMTP_URL`: notices wait in a queue until staff press send; sign-in codes go at once. Vidyenzo posts each one as JSON (`channel`, `to`, `subject`, `body`) to the gateway address you set.
- **Tally**: download the XML under Integration with Accounting. Try it on a test company first; it has not been imported into a live Tally.

## Not included

- Online fee payment. Receipts are recorded by the accounts office; a payment gateway needs a merchant account.
- Statutory payroll (PF, ESI, TDS). Deductions are a single amount for each employee.
- App store versions. The phone app installs from the browser.

## Project structure

```text
.
├── src/                   # TypeScript sources (compiled to dist/)
│   ├── server.ts          # HTTP server bootstrap & startup checks
│   ├── config/            # Environment variables, paths, MIME types, security headers
│   ├── core/              # Infrastructure: SQLite DB, errors, auth/RBAC, HTTP helpers, CRUD repo, files
│   ├── domain/
│   │   ├── model.js       # Modules, entities, fields, roles, and default permissions
│   │   ├── helpers.js     # Shared domain helpers (ledger, invoices, results, clearance, etc.)
│   │   ├── hooks.js       # Entity lifecycle hooks (before / after / remove)
│   │   └── actions/       # Business actions grouped by domain (admissions, academics, finance, hr, ...)
│   ├── routes/            # Request router, public application flow, boot payload builder
│   ├── services/          # Printable HTML documents, Tally XML export, Koha & gateway integrations
│   └── db/seed.js         # Base defaults & demo institute seed data
├── public/
│   ├── index.html         # Portal HTML shell
│   ├── app.webmanifest    # PWA manifest
│   ├── sw.js              # Offline shell service worker
│   ├── css/               # Portal & print stylesheets
│   ├── js/                # Portal UI, module views, print trigger
│   └── assets/            # App icons
├── scripts/init.ts        # CLI to initialize a production database
├── docs/architecture.md   # Architecture and request flow notes
└── test/e2e.ts            # End-to-end test suite (~1,000 checks)
```

## Verification

Run the full end-to-end test suite against a temporary SQLite database:

```bash
npm test
```

Data is stored in SQLite, which suits one institute on one server. Serving many institutes from one installation would need a different database.