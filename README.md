# Vidyenzo

Education ERP developed by **Kenzo Infosystems Private Limited**. The name joins *Vidya* (knowledge) and *Kenzo*.

It covers 45 modules in one web portal, which also installs on phones as the student and faculty app.

## Run the demo

Needs [Node.js](https://nodejs.org) 24 or newer. There is nothing else to install.

```
node server.js
```

Open http://127.0.0.1:4600 (on Windows, double-click `start.bat`). The first start creates a fictional institute. Use the "Try the demo as" buttons to sign in as any role. Demo logins can also be typed in; their shared password is `DEMO_PASSWORD` in `lib/seed.js`.

To start the demo again from scratch, stop the server and delete the `data` folder.

## Set up a real institute

```
set VIDYENZO_DATA=D:\vidyenzo-data
node scripts/init.js admin@college.edu "College name"
node server.js
```

This creates an empty database and prints a one-time administrator password. Then add, in this order: campus and departments, employees, programs, batches, courses, students. Most tables accept CSV import.

| Variable | Meaning | Default |
|---|---|---|
| `VIDYENZO_DATA` | Folder for the database and uploads. Back up this whole folder. | `data` |
| `PORT`, `HOST` | Address to listen on. Use `HOST=0.0.0.0` to serve a network. | `4600`, `127.0.0.1` |
| `HTTPS=1` | Set when an HTTPS proxy is in front, so cookies are marked secure. | off |

Put an HTTPS proxy (Caddy, Nginx or IIS) in front before real users sign in. A database with demo logins refuses to start on a network address.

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
- **Email and SMS**: messages wait in a queue. Vidyenzo posts each one as JSON (`channel`, `to`, `subject`, `body`) to the gateway address you set.
- **Tally**: download the XML under Integration with Accounting. Try it on a test company first; it has not been imported into a live Tally.

## Not included

- Online fee payment. Receipts are recorded by the accounts office; a payment gateway needs a merchant account.
- Statutory payroll (PF, ESI, TDS). Deductions are a single amount for each employee.
- App store versions. The phone app installs from the browser.

## How it is built

| File | Purpose |
|---|---|
| `lib/model.js` | Every module, table, field, role and access rule. Add a field here and the form, table and database column follow. |
| `lib/actions.js` | Business rules: admission, fees, results, payroll, voting and so on |
| `lib/auth.js` | Passwords, sessions and permissions |
| `lib/db.js`, `lib/print.js`, `lib/seed.js` | Database, printed documents and Tally export, demo data |
| `server.js` | Web server and API |
| `public/` | The portal |
| `test/e2e.js` | About 1,000 end-to-end checks; run with `node test/e2e.js` |

Data is stored in SQLite, which suits one institute on one server. Serving many institutes from one installation would need a different database.
