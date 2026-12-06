# OB-Gyne Local Server Control Center

Test-only Electron prototype for monitoring and controlling a future local OB-Gyne clinic server.

## Current prototype

- Starts a fictional local portal on port 8787.
- Displays current LAN addresses and portal URLs.
- Detects whether PostgreSQL is listening on local port 5432.
- Shows recently connected client IP addresses.
- Provides functional start, stop, restart, and open-portal controls.
- Creates safe test backup marker files containing no patient data.
- Keeps SQL import, SQL restore, firewall changes, and Supabase sync disabled.

## Run locally

Install dependencies and run:

    npm install
    npm start

## Build targets

    npm run dist:win
    npm run dist:mac

The Windows test installer is available as a GitHub Actions artifact from the
"Build Windows test installer" workflow. Download the artifact ZIP, extract it,
and run the Setup.exe file on Windows. The installer installs only the Electron
control center. PostgreSQL must be installed and started separately. The
workflow checks that the installer runs on a Windows build machine. Test the
installer on a clean Windows 11 computer before relying on it.

## Safety

Use test/synthetic data during development. Never place database passwords or `SUPABASE_SERVICE_ROLE_KEY` in browser code or Git.

## Website Booking Monitor & Status Integration

- **Clinic Availability & Announcement**: Starting or stopping the Local Server Control Center automatically sets `doctorOnline` (`true`/`false`) and publishes the clinic announcement to Local PostgreSQL and Supabase (`public.clinic_settings`, key `website_booking_settings`), which powers `OB-GYNE-WEBSITE`.
- **Website Bookings Monitor**: Polls Supabase for `Online Booked` website appointments (`booking_source = 'website'`), syncs linked patients/appointments to the local database, displays total and today's booking counts, and records activity log events.
- **Server-side Configuration**: Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in server/Netlify settings or Control Center Sync configuration (never commit secret values).
