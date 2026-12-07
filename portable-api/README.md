# Smart Room portable mail API

This service runs on a domain-joined Windows PC, uses the local SQL Server only for email audit records, and keeps the existing Firebase Hosting and Firestore booking data.

## Isolated local development

Use Node.js 22 and a SQL Server instance dedicated to local testing. Configure its TCP listener on `127.0.0.1:14330` and create `SmartRoomLocal` with a separate `smartroom_local_dev` login and a new password. Apply the SQL schema to that database with synthetic data. Some scripts, including `005_sql_bookings.sql`, `006_sql_operational_data.sql`, and `011_booking_actual_end_time.sql`, contain `USE [SmartRoom]` directives. Change those directives to `USE [SmartRoomLocal]` in temporary copies before running them against the local instance. For scheduling and the background worker, include the email audit and queue tables. Add at least one fixture room to see the schedule.

Portable Admin login and protected requests require the session table from `sql/010_admin_sessions.sql`. Grant the isolated API login the Admin session table permissions for the local database. Admins whose tokens lack a matching SQL row must sign in again.

For creator cancellation, apply `sql/012_booking_management.sql` to the selected `SmartRoomLocal` database after the booking and actual-end schemas. The migration adds the booking version and an action history that also queues notifications. The worker records ambiguous deliveries as `uncertain` for review before any resend.

For Phase 5A, apply `sql/013_local_booking_notifications.sql` to `SmartRoomLocal` before running the local API. The migration rejects other database names. The local API makes a confirmation event visible to the worker when each booking commits. The existing email queue still schedules reminders, including skipping reminders when the booking starts in 15 minutes or less. Both previews go to the loopback mail stub and are discarded. The outgoing envelope retains the existing Power Automate fields, including the serialized `teamsCard`. The local event table uses stable IDs to deduplicate notification occurrences and holds uncertain deliveries for review.

Both templates carry a disabled `teamsCancellation` descriptor outside the card's interactive actions. It contains `enabled: false`, the translated action title, `action: "cancel-booking"`, `bookingId`, and `eventId`. Treat all card and callback fields as untrusted input. A future Teams integration must authenticate the calling workflow and verify a Microsoft-issued responder identity with a trusted tenant ID and immutable responder object ID, bound to the callback and recipient of the recorded event. Resolve that recipient through a server-verified employee mapping. Require an explicit confirmation with the current server-issued booking version and a unique request ID, then use the shared transactional cancellation service. Forwarded cards and self-reported email addresses must not authorize cancellation. Phase 5A exposes no Teams callback or interactive cancellation action.

### Phase 5B local callback simulation

Apply `sql/014_local_notification_recipient.sql` to `SmartRoomLocal` after migration 013 and before starting the updated local API. The migration adds a nullable recipient snapshot to notification events. Previously accepted events keep their original data and are ineligible for simulation because their delivery recipients were never recorded.

The simulated `POST /api/local/teams/cancellation` route is off by default. It is available only when the API is running in the isolated local profile, the direct connection is from `127.0.0.1` without a browser Origin header, and the process environment has a dedicated random 32-byte key encoded as 64 hex characters in `SMARTROOM_LOCAL_TEAMS_SECRET`. Keep the key outside tracked files. Real notifications still carry disabled cancellation descriptors.

- The JSON body is `{ "assertion": "<claims>.<signature>" }`. Encode the UTF-8 JSON claims as base64url and sign the literal `callback:` followed by that encoded string using HMAC-SHA256 with the simulator key. Encode the signature as base64url. Claims use `iss: "smartroom-local-simulator"`, `aud: "smartroom-local-teams-callback"`, a millisecond `iat` and `exp` with a maximum lifetime of 60 seconds, and `responder: { tenantId, objectId }`. The IDs must match the synthetic fixture mapping in `src/local-teams-callback.js`.
- Sign `step: "prepare"` with `bookingId` and `eventId`. An eligible request receives a confirmation bound to the saved booking version, notification event, verified fixture identity, action, and server-issued request ID. It expires after two minutes or at booking start, whichever comes first. A server-only key protects it and a restart expires outstanding confirmations.
- After explicit confirmation, sign a new assertion containing those same IDs, `step: "confirm"`, `confirmed: true`, and the returned `confirmation`. SQL rechecks the event recipient and booking organizer, rejects stale versions and repeated requests, and commits any cancellation through the existing booking action transaction. Website owner actions continue to authenticate with Firebase.

Run the loopback simulation and authorization tests with `node --test portable-api/test/local-teams-callback.test.js portable-api/test/booking-management.test.js`. Before enabling any real integration, IT must approve the trusted tenant and workflow identity, verify signed responder provenance from Microsoft, and define a server-owned mapping from each immutable Entra responder ID to the organizer and the recorded delivery recipient. The production implementation also needs approved confirmation UI, credential management, monitoring, and a forwarded-card and replay test with the approved test tenant. The local HMAC, key, fixture identities, and route are for simulation.

Create the Git-ignored `portable-api/.env.local` with `SQL_PASSWORD` set to the new local login password. This file accepts only that setting. The local API fixes all hosts, ports, the database and login names, and the allowed browser origin. It uses the `demo-smartroom-local` project with the Auth and Firestore emulators. It rejects conflicting Firebase settings, production credential paths, and inherited proxy variables before initialization.

Create `.env.portable-local.local` at the repository root with `VITE_SMARTROOM_API_URL=http://127.0.0.1:8787`. Vite uses this Git-ignored file in `portable-local` mode.

Install the backend dependencies with `npm --prefix portable-api ci`. Once the prerequisites are set up, run these in separate terminal sessions from the repository root. The emulators require the Firebase CLI and its local emulator prerequisites.

```powershell
firebase emulators:start --config firebase.portable-local.json --project demo-smartroom-local --only auth,firestore
npm --prefix portable-api run mail:local
npm --prefix portable-api run start:local
npm run dev:portable-local
```

Open `http://127.0.0.1:3000`. Vite validates the API URL and restricts browser data connections to the dev server, Portable API, and Auth emulator. The API's `/health` endpoint checks process availability. Open the Dashboard with a fixture room to verify local Auth and SQL together. The mail stub can look up `fixture@yageo.com` and discards outgoing mail. Legacy callable-only actions are unavailable in this profile.

### Portable flexible booking

Apply `sql/015_admin_booking_rescheduling.sql` before enabling Admin rescheduling. The Admin edit form uses Bangkok time and minute precision. The API applies the Advance Booking minimum to a new future interval and records the old and new intervals and SQL versions in the same transaction as the booking and reminder update. Local previews retain the original reminder history and use one event ID per rescheduled occurrence.

- The authenticated `GET /api/bookings/availability?roomId=...&date=YYYY-MM-DD` returns SQL server time, the configured minimums, `bookNowCutoffMinute`, and free half-open intervals for that room and Bangkok date. Each booking reserves every hourly slot it touches. The current hour accepts bookings through minute 45 when free, then availability starts at the next hour. SQL retains the exact reservation start and end times.
- For both booking create routes, pass an ISO start and end with a UTC offset. Advance bookings use the default `mode: "advance"`. For `mode: "book-now"`, `startTime` is the earliest acceptable start on the selected Bangkok date and SQL resolves the actual start. Optional `latestStartTime` is an exclusive bound for rejecting a selection that has crossed a slot boundary. Send adjacent free fragments as one continuous reservation. Each range in a batch must qualify independently, and all ranges commit together.
- Set `BOOKING_MIN_ADVANCE_MINUTES` or `BOOKING_MIN_BOOK_NOW_MINUTES` in the API process environment to override the defaults of 20 and 5 minutes. New bookings starting within 15 minutes return `confirmation-only` eligibility and do not queue a reminder. Other new bookings retain the 15-minute reminder. This API change enables no new confirmation delivery channel.

### Portable booking privacy

Authenticated schedule viewers receive the room, interval, status, check-in indicator, meeting title, organizer display name, booking department, job position, and desk number. The API discloses email, employee ID, exact check-in timestamps, and other directory details only for the Firebase creator's own bookings or through an active SQL-backed Admin session. Single and batch creation use the creator view. Creator UIDs and verification credentials stay server-side. Public mascot and rank associations use booking IDs.

Before release, confirm with IT the audience for shared organizer names, departments, meeting titles, and historical activity. Mailbox lookup for the booking form and names in the public leaderboard have separate disclosure needs.

## First-time setup

1. Install Node.js 20 LTS on the PC.
2. Copy `.env.example` to `.env`, then fill in the Power Automate trigger URLs and the new SQL credentials. Never put credentials in this repository or a frontend environment file.
3. Create a dedicated Firebase service-account key with access only to the app's Firestore database. Save it as `secrets/firebase-service-account.json`; the `secrets` directory is ignored by Git. Restrict its NTFS permissions to the Windows account that runs this API.
4. Run `install-api.cmd` once.
5. Create `dbo.EmailAudit` by running `sql/001_email_audit.sql` in the `SmartRoom` database. For an existing installation, also run `sql/003_email_audit_history_details.sql` once so booking and room details appear in Email Sent History. These scripts grant the API SQL login only `SELECT` and `INSERT` on this audit table.
6. Run `sql/004_email_queue.sql` once. The PC API uses this SQL table to schedule verification emails without scanning every Firestore booking each minute.
7. Run `sql/005_sql_bookings.sql` and `sql/006_sql_operational_data.sql` once. These create the SQL tables used by room booking, operations, and the leaderboard endpoints. For an existing installation, also run `sql/011_booking_actual_end_time.sql` once; it safely adds the check-out history column if missing.
8. Run `sql/009_mascot_email_assignments.sql` once to enable Admin mascot assignments by individual YAGEO email address. The older `008_mascot_assignments.sql` department table is no longer used by the API.
9. Run `sql/010_admin_sessions.sql` to enable Portable Admin authentication, revocation, and the Super Admin Admin Activity view. The table records session expiry and revocation, presence, the server-observed IP address, and a coarse browser/device label. Passwords and bearer tokens stay outside the session table.
10. Run `start-api.cmd` for a manual test. It deliberately listens only on `127.0.0.1:8787`; do not expose the Node port or SQL Server directly. The host setup script creates a Windows startup task that relaunches the API after a reboot or unexpected stop.

For Windows 11, use `setup-direct-https.cmd PFX_PATH ALLOWED_NETWORK API_IP API_HOSTNAME` instead of IIS/ARR. It runs Node.js directly as HTTPS using the exported PFX certificate, configures the corporate-only firewall rule, and creates the startup task.

For an alternative Windows-domain/IIS-only Admin deployment (do not combine this with the PC API password login below), run this from an elevated Command Prompt:

```text
enable-windows-admin-auth.cmd CERTIFICATE_THUMBPRINT ALLOWED_NETWORK API_IP API_HOSTNAME DOMAIN\SmartRoom-Admins
```

It changes Node to private `127.0.0.1:8787`, configures IIS as the HTTPS reverse proxy, and permits only the specified Windows domain group under `/api/admin`. It backs up the IIS `web.config` before changing it.

## PC API Admin login

The normal Admin login screen can use credentials stored in SQL Server. First run `sql/002_smartroom_admins.sql` in the `SmartRoom` database, then create each Admin once from an elevated command prompt:

```text
initialize-admin-user.cmd admin SUPER_ADMIN
initialize-admin-user.cmd approver APPROVER
```

The command prompts for a new 12+ character password and stores only a salted verifier in `dbo.SmartRoomAdmins`. It never places that password in Firebase, source code, or the frontend. When the portable API URL is enabled, Admin login and the test-mail, force-mail, and booking-status Internal Tools use this PC API login.

## Publish the API safely

Configure a reverse proxy or Cloudflare Tunnel on the same PC to route an HTTPS hostname to `http://127.0.0.1:8787`. Protect that hostname with your company access policy/WAF. The Firebase website needs a public HTTPS API address; SQL Server must remain internal.

Mailbox lookup and email dispatch require a non-anonymous Firebase sign-in by default. For a company-network-only deployment, set `ALLOW_ANONYMOUS_INTERNAL_AUTH=true` in `.env`; this supports the app's existing anonymous sign-in without Microsoft Entra. Do this only while the firewall permits access exclusively from company network/VPN ranges. Do not expose this mode through public internet routing.

After the tunnel hostname is ready, set this public (non-secret) build variable before building and deploying the Firebase Hosting app:

```text
VITE_SMARTROOM_API_URL=https://your-api-hostname
```

The website then sends its Firebase ID token to the API for mailbox search, booking verification emails, and verification-token confirmation. Without that variable, the app continues using Firebase Functions.

## Operations

- Health check: `GET /health`
- The API checks queued booking emails every minute while `start-api.cmd` is running.
- Keep the command window/service running at all times. For production, configure a Windows service or Task Scheduler restart policy.
- Rotate any SQL or Power Automate credential that was shared outside the secured PC.

## Automatic Windows deployment

For a dedicated non-Docker deployment clone, use `run-deployment-supervisor.cmd` and install the task through `install-deployment-agent-task.ps1`. The supervisor deploys only a healthy `origin/main` revision and rolls back failed releases. Follow [the deployment-agent runbook](../DEPLOYMENT_AGENT_RUNBOOK.md); do not run it from a development checkout or as `SYSTEM`.

Before deploying an attested GitHub Release manually, use `download-verified-release.ps1 -Tag portable-api-v<version>`. It refuses ZIP archives that do not pass `gh attestation verify`.

## Limitations

This phase migrates mail lookup, mail dispatch, and booking-token verification. Other Firebase Functions used by the admin tools remain separate and should be migrated in a later phase if Firebase billing is fully removed.
