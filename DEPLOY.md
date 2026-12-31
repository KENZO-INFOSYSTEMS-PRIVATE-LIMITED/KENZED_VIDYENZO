# Putting Vidyenzo online

This puts the server and portal in `src/` and `public/` on one machine: password, OTP, MPIN and fingerprint sign-in, the database and all uploads. `apps/web` and `apps/api` hold only the settings for Vercel and Railway, plus an older version of the app that is no longer deployed.

You need:

- a Linux server that stays on and keeps its disk. 2 CPU cores and 4 GB of memory is a sensible start for one institute. An Indian data centre keeps student data in the country.
- a domain name, such as `erp.college.edu`, pointing to the server, with ports 80 and 443 open
- a mail account the server can send from, for sign-in codes

**Choose the address carefully.** Fingerprint sign-in is tied to it. If it changes, everyone must set up their fingerprint again.

Do not copy the demo `data` folder to the server. Its logins share a published password, and the app refuses to serve it online.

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
   sudo install -d -o vidyenzo -m 700 /var/lib/vidyenzo /var/backups/vidyenzo
   sudo install -m 600 deploy/env.example /etc/vidyenzo.env
   sudo nano /etc/vidyenzo.env
   sudo -u vidyenzo VIDYENZO_DATA=/var/lib/vidyenzo node dist/scripts/init.js admin@college.edu "College name"
   ```
   In `/etc/vidyenzo.env`, set `WEBAUTHN_ORIGIN` to the full address, with `https://`.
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
5. Add a daily backup with `sudo crontab -u vidyenzo -e`:
   ```
   30 1 * * * VIDYENZO_DATA=/var/lib/vidyenzo node /opt/vidyenzo/dist/scripts/backup.js /var/backups/vidyenzo 14
   ```

## Option C: Railway, with or without Vercel

This runs the same server and pages as options A and B. Railway alone is enough: its address shows the whole portal. Vercel can sit in front and shows the same pages.

1. In the Railway service settings, leave Root Directory empty and use:
   - Build command: `npm run build --workspace=@vidyenzo/api`
   - Start command: `npm run start --workspace=@vidyenzo/api`
   - Watch paths: empty. If it lists only `apps/api`, Railway skips changes to `src/` and `public/` and falls behind Vercel.
2. Attach a volume to the service with the mount path `/data`. Without it, every record is lost at each deploy.
3. Add the variable `TZ` = `Asia/Kolkata`. You can also set `ADMIN_EMAIL` and `INSTITUTE_NAME` before the first start; without them the administrator signs in as `admin` and you set the name later under Institute Setup, Settings. Do not set `HOST` or `PORT`.
4. Deploy. The first start prints the administrator's username and one-time password in the deploy log. Sign in and change it straight away.
5. Generate a public domain under Networking and open it.
6. For sign-in codes, add `SMTP_URL` and `MAIL_FROM` as in `deploy/env.example`. Check that your Railway plan allows outgoing SMTP; if not, use a gateway address in Settings.
7. For Vercel: Root Directory `apps/web`, preset Next.js. It uses the Railway address written in `apps/web/next.config.ts`; to use another server, set the variable `API_URL` and redeploy.

Give people one address only. Fingerprint sign-in is tied to the address where it was set up.

Keep one replica: the database is a file on the volume. Turn on volume backups in Railway.

## First sign-in and codes

1. Open the address, choose **Sign in with password instead**, and use the administrator email and one-time password.
2. Add campus and departments, employees, programs, batches, courses and students. Codes go to the email or mobile number on each person's record, so check that these are right and not shared.
3. Create logins for them. People can then sign in with a code and choose an MPIN, without needing the one-time password.

**Email** works as soon as `SMTP_URL` is set. Messages reach inboxes more reliably if the sender's domain has SPF and DKIM records; your mail provider explains how.

**SMS** needs a provider account, and in India the sender name and message text must be registered (DLT). Vidyenzo posts `{channel, to, subject, body}` as JSON to the address under Institute Setup, Settings, Email & SMS gateway. Providers each expect their own format, so a small connector for yours is needed. Until then, people who enter a mobile number are told to use their email.

Whether each code was sent is shown under Messaging & Notifications, Email & SMS queue. The code itself is never stored there. Other notices wait in that queue until staff send them.

## Backups

Copy the backup folder to another machine or cloud storage as well: a backup on the same disk is lost with it. Backups hold every record, plus the Koha and gateway passwords as plain text, so protect them like the server.

**To restore**, stop the app, replace the contents of the data folder with `vidyenzo.db` and `uploads` from one backup, delete any `vidyenzo.db-wal` and `vidyenzo.db-shm` left there, and start the app. With Docker:

```
docker compose stop app backup
docker compose run --rm --no-deps -v ./backups:/backups app sh -c "rm -rf /data/* && cp -r /backups/BACKUP-NAME/* /data/"
docker compose up -d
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
