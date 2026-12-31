# Putting Vidyenzo online

This puts the server and portal in `src/` and `public/` on one machine: password, OTP, MPIN and fingerprint sign-in. Every record and uploaded file is kept in a PostgreSQL database, such as Neon. `apps/web` and `apps/api` hold only the settings for Vercel and Railway, plus an older version of the app that is no longer deployed.

You need:

- a PostgreSQL database, and its address (`DATABASE_URL`)
- a server, in the same region as the database. Each page asks the database several questions one after another, so distance makes every page slow. Choosing India for both keeps student data in the country.
- a domain name, such as `erp.college.edu`, pointing to the server, with ports 80 and 443 open
- a mail account the server can send from, for sign-in codes

**Choose the address carefully.** Fingerprint sign-in is tied to it. If it changes, everyone must set up their fingerprint again.

The demo logins share a published password, so the app refuses to serve a demo database online.

## Option A: with Docker (recommended)

1. Get the code and fill in the settings:
   ```
   git clone <repository address> vidyenzo && cd vidyenzo
   cp deploy/env.example .env && chmod 600 .env
   nano .env
   ```
2. Create your institute. This prints a one-time administrator password.
   ```
   mkdir -p backups && sudo chown 1000 backups && sudo chmod 700 backups
   docker compose build
   docker compose run --rm app node dist/scripts/init.js admin@college.edu "College name"
   ```
3. Start it:
   ```
   docker compose up -d
   ```

Caddy fetches and renews the HTTPS certificate. A backup is made when the service starts and then daily, in `backups`. The last 14 are kept.

## Option B: without Docker

1. Install Node.js 24 or newer and Caddy, then build:
   ```
   sudo git clone <repository address> /opt/vidyenzo && cd /opt/vidyenzo
   sudo npm ci --workspaces=false && sudo npm run build
   ```
2. Create the service user, folders, settings and institute:
   ```
   sudo useradd --system vidyenzo
   sudo install -d -o vidyenzo -m 700 /var/backups/vidyenzo
   sudo install -m 600 deploy/env.example /etc/vidyenzo.env
   sudo nano /etc/vidyenzo.env
   sudo sh -c 'set -a; . /etc/vidyenzo.env; exec node dist/scripts/init.js "$@"' init admin@college.edu "College name"
   ```
   In `/etc/vidyenzo.env`, put quotes around `DATABASE_URL` and set `WEBAUTHN_ORIGIN` to the full address, with `https://`.
3. Start the service (check that `which node` says `/usr/bin/node`, or change the path in the file):
   ```
   sudo cp deploy/vidyenzo.service /etc/systemd/system/
   sudo systemctl enable --now vidyenzo
   ```
4. Put this in `/etc/caddy/Caddyfile`, then run `sudo systemctl reload caddy`:
   ```
   erp.college.edu {
       encode gzip
       reverse_proxy 127.0.0.1:4600
   }
   ```
5. Add a daily backup with `sudo crontab -e`:
   ```
   30 1 * * * set -a; . /etc/vidyenzo.env; node /opt/vidyenzo/dist/scripts/backup.js /var/backups/vidyenzo 14
   ```

## Option C: Render, with or without Vercel

This runs the same server and pages as options A and B. Render alone is enough: its address shows the whole portal. Vercel can sit in front and shows the same pages.

1. Create a Web Service from the repository, **in the same region as the database** (Ohio for a Neon address containing `us-east-2`). The region cannot be changed later.
   - Root Directory: empty
   - Build command: `npm ci --include=dev && npm run build`
   - Start command: `node dist/src/server.js`
   - Health check path: `/healthz`
2. Environment variable: `DATABASE_URL`. The app recognises Render and sets the rest itself. For an empty database you can add `ADMIN_EMAIL` and `INSTITUTE_NAME`. Do not set `HOST` or `PORT`. No disk is needed.
3. Deploy. If the database was empty, the log shows the administrator's one-time password. Sign in and change it straight away.
4. For sign-in codes, add `SMTP_URL` and `MAIL_FROM` as in `deploy/env.example`. Render's free services cannot use the email ports.
5. For Vercel: Root Directory `apps/web`, preset Next.js. It uses the Render address written in `apps/web/next.config.ts`; to use another server, set the variable `API_URL` and redeploy.

Railway works the same way, with `DATABASE_URL` as a service variable.

Give people one address only. Fingerprint sign-in is tied to the address where it was set up.

## First sign-in and codes

1. Open the address, choose **Sign in with password instead**, and use the administrator email and one-time password.
2. Add campus and departments, employees, programs, batches, courses and students. Codes go to the email or mobile number on each person's record, so check that these are right and not shared.
3. Create logins for them. People can then sign in with a code and choose an MPIN, without needing the one-time password.

**Email** works as soon as `SMTP_URL` is set. Messages reach inboxes more reliably if the sender's domain has SPF and DKIM records; your mail provider explains how.

**SMS** needs a provider account, and in India the sender name and message text must be registered (DLT). Vidyenzo posts `{channel, to, subject, body}` as JSON to the address under Institute Setup, Settings, Email & SMS gateway. Providers each expect their own format, so a small connector for yours is needed. Until then, people who enter a mobile number are told to use their email.

Whether each code was sent is shown under Messaging & Notifications, Email & SMS queue. The code itself is never stored there. Other notices wait in that queue until staff send them.

## Backups

Options A and B make a daily backup file. With option C, use your database provider's backups, and also run `npm run backup -- <folder>` now and then on a computer with `DATABASE_URL` set.

Copy the backup folder to another machine or cloud storage as well: a backup on the same disk is lost with it. Backups hold every record, plus the Koha and gateway passwords as plain text, so protect them like the server.

**To restore**, create a new, empty database, set `DATABASE_URL` to it, and run the command below. It refuses a database that already has users. Then start the app with the new address.

```
node dist/scripts/restore.js backups/BACKUP-NAME.json.gz
```

Practise this once before you go live.

## Before real people sign in

- [ ] The address opens with a padlock, and `/healthz` answers `{"ok":true}`
- [ ] The administrator's one-time password has been changed
- [ ] A code arrives by email, and fingerprint sign-in works on an Android phone and an iPhone
- [ ] A backup has been restored successfully on another machine
- [ ] Role permissions match who should see what. Staff who can edit someone's email can receive that person's sign-in codes.
- [ ] The institute has a privacy notice and consent process covering students and guardians (Digital Personal Data Protection Act)

## Updating

Take a backup first. New database columns are added automatically.

```
git pull && docker compose up -d --build
```

Without Docker: `sudo git pull && sudo npm ci --workspaces=false && sudo npm run build && sudo systemctl restart vidyenzo`.
