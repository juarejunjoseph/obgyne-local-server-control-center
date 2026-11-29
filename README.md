# OB-Gyne Server Control Center for Windows

This Windows 11 x64 pilot runs the existing OB-Gyne clinic interface from a Windows host with a local PostgreSQL database. The Control Center package version is **0.3.3-test**. The bundled clinic interface is based on **v27.0.0-alpha.28**. These are separate version numbers. Verify the SQL migration on a separate test installation before switching clinic work to it. The browser connection uses HTTP over the local network.

## Install and start

1. Run `OB-Gyne-Control-Center-Local-Test-0.3.3-test-Setup.exe` on the Windows 11 x64 computer that will travel between branches. Installation requires Windows administrator approval to install the app and add its firewall rule. This test installer is unsigned. Obtain it from the expected maintainer and verify its SHA-256 against the accompanying checksum file before running it. A matching checksum detects a mismatched or damaged download; it does not authenticate an unsigned publisher. If the Control Center reports a missing PostgreSQL runtime, install the [Microsoft Visual C++ Redistributable x64](https://aka.ms/vc14/vc_redist.x64.exe) and reopen it.
2. Connect the Windows host to the clinic’s trusted private Wi-Fi. Open **OB-Gyne Server Control Center Local Test**. It starts PostgreSQL and the clinic server automatically. The server runs while the Control Center stays open. Keep the Windows host awake during clinic.
3. Under **Clinic accounts**, create a **Doctor / administrator** account and a **Secretary / staff** account with different passwords of at least 12 characters.
4. Use **Open clinic** on the Windows host. On the MacBook or other workstation, join the same private network and enter the Wi-Fi address shown under **On another computer**, including `:8780/clinic`. If several addresses are shown, use the one for the Wi-Fi adapter. Each user signs in with their own account. **Connected staff and doctors** shows active sessions.
5. At the other branch, connect both computers to its private Wi-Fi and use the current address displayed by the Control Center. Use the same Windows host to keep the same database and accounts. Guest Wi-Fi may block devices from communicating with one another. The installer’s inbound rule allows the Control Center on TCP 8780 for the Private profile and local subnet. PostgreSQL listens at `127.0.0.1:55432` on the host.

## Import the five exported Supabase tables

No MySQL Workbench, phpMyAdmin or pgAdmin is required. The Control Center creates its own PostgreSQL tables automatically; it converts the exported records into that local schema.

1. Keep your original SQL exports and the existing Supabase database. Start the Control Center with an empty local clinic database. Existing local clinic accounts can remain. If this installation already has patient or clinic records, the import refuses to replace them; do not delete them to bypass this check.
2. Under **Import existing clinic records**, click **Select SQL backup**. Choose `obgyne-combined-data.sql`, or select all five individual SQL exports together: patients, visits, clinical_documents, appointments and clinic_settings. Use these data-only exports, not a schema dump or an arbitrary SQL script.
3. Review the counts, then click **Import previewed records**. The preview expires after ten minutes. The Control Center saves a recovery `.dump`, temporarily stops clinic access and imports the records in one database transaction. Failed imports roll back. Source rows and original IDs remain in import metadata; distinct records with conflicting embedded chart IDs are retained separately.
4. Open the clinic, sign in and check several patients, September/October follow-up notes, documents, appointments and printing. Keep the cloud database until these checks pass on Windows. This importer covers the five supplied exports; it does not recreate the complete Supabase service, authentication or tables absent from those files.
5. After verification, use **Save backup** for future complete local `.dump` backups. **Restore backup** accepts those Control Center `.dump` files; use **Select SQL backup** only for this initial SQL migration. Copy backups to your chosen protected external storage or Google Drive folder manually. No Google Drive upload is configured by this importer.

## Two-user test

1. Leave Wi-Fi on and disconnect the host network from the internet to test offline operation. Keep both computers connected to the same local network.
2. Sign in as the secretary and register a fictional patient. Sign in as the doctor and open that patient. Save a sample **Lab Request** to **Chart History**.
3. With the secretary’s patient chart open, check that the saved item appears. Select **View / Print** and use the browser’s print dialog. The chart update and the record used for printing come from the local server.
4. Save a local backup with **Save backup**, then restart the Control Center and check that the records and accounts remain. Test **Restore backup** using only your own Control Center backup. This replaces the local database and signs users out. The Control Center saves a recovery copy before restoring.
5. Test a second private Wi-Fi connection or move both test devices to the other branch and connect using the newly displayed IP address.

## Optional end-of-day upload to Supabase clinic tables

Local PostgreSQL remains the primary database during clinic hours. This version writes directly to the actual Supabase clinic tables, including patients, visits, clinical_documents, appointments, clinic_settings and supported medicine/inventory tables. It does not send clinical records to obgyne_backup_records.

1. Use a Supabase project with the full OB-Gyne clinic schema already installed. In its SQL Editor, run `cloud/direct-clinic-tables.sql` (also supplied as a release download). This adds restricted sync functions and receipt/version metadata; it does not replace the clinic tables or erase records. The server credential must be a secret API key or legacy service role key, never a publishable key.
2. Enter the project URL and credential in **Supabase backup**, then click **Save sync settings** and **Test connection**. The credential is stored using Windows encryption. Changing to a different project requires a separate migration; this version rejects a target change instead of silently sending records elsewhere.
3. On the first upload after switching to direct-table mode, all local records and deletion markers are queued again, including records previously acknowledged by the old backup-table uploader. Existing pending changes are retained through this replay. A matching ID updates its corresponding cloud record; local patient details are authoritative. Review the target project before uploading.
4. Choose **Manual at clinic close** and click **Upload pending changes**, or choose **Daily schedule** with a Manila closing time. Scheduled uploads require the Control Center, clinic server and internet to be available. Work saved during an upload stays queued. Failed or conflicting uploads remain pending; the queue clears only after the cloud confirms the committed revision. Repeated uploads are safe to retry.
5. Keep using **Save backup** for a complete local PostgreSQL `.dump`, including clinic accounts. Restore through **Restore backup** after reviewing the replacement warning. Cloud preview/restore from the old payload backup is disabled in direct-table mode.

This is one-way local-to-cloud upload. It does not download online appointment changes or merge simultaneous online edits into the local clinic. Online appointment intake requires a separate inbound sync before it can participate in the local workflow. Do not edit the same patient independently in both systems while relying on this upload mode.

## Pilot scope

The offline clinic supports browser sessions for staff and doctors, local chart updates and browser printing. The MacBook uses the IP shown by the Windows host. The five-table SQL importer supports initial migration into an empty local database. Connecting the public patient portal remains a separate integration step. Building or installing this package does not publish a GitHub release or change the hosted system.

The installer was cross-built from macOS. Two Chrome sessions verified patient registration, automatic Chart History updates and opening View / Print using fictional records. A native PostgreSQL 17 backup and restore preserved a clinic account, a patient and a chart document through a restart. Cloud upload and recovery were verified against a test database simulating the Supabase interface. First installation, firewall behavior and browser access from a second physical device still need a Windows 11 trial. Use a dedicated test Supabase project when trialing the cloud settings.

## Install software updates

Existing **0.2.1-test** installations need the **0.3.0-test** installer once to gain the update controls. Save a complete local `.dump` backup to protected storage, have every staff member save their work and close the clinic, close the Control Center, then run the new installer on the same host using the same Windows account and installation directory. The local database and settings live separately from the installed software; do not delete the application data to upgrade.

For later versions, use **Software updates** in the installed Windows Control Center:

1. Set the GitHub owner and repository to the repository containing the Windows release assets. The defaults are `juarejunjoseph` / `obgyne-local-server-control-center`. For a private repository, supply a fine-grained GitHub token limited to that repository with **Contents: Read-only**. The main process stores it using Windows credential encryption; the saved token is not sent back to the page. Save the settings. Supabase settings are optional and are not required for software updates.
2. Click **Check for updates**, then **Download update** if a newer version is available. Optional startup checks only look for a release. Downloads and installation require your actions, and closing the app does not automatically install a downloaded update.
3. Have every user save and close the clinic. Keep a separate local backup, then click **Back up and install** and confirm the interruption. The Control Center must successfully save a local recovery backup before it stops the clinic server and starts the installer. Follow the Windows installer, reopen the Control Center, and verify accounts, recent records and printing before resuming clinic.

Pushing code to GitHub alone cannot update an installation. A maintainer must build a newer Control Center version and publish its matching NSIS installer, `.exe.blockmap`, builder-generated `test.yml`, and an identical `latest.yml` compatibility copy in a GitHub release in the configured repository. Public updates use `test.yml`; this updater's private GitHub provider requires `latest.yml`. See [Windows update and release guide](docs/windows-updates.md) for the manual release procedure, Windows verification and rollback. The current installer is unsigned; download verification is not publisher authentication. A real Windows install and update trial is still required.

## Rebuild the installer

The source ZIP contains the clinic interface, Electron desktop app, PostgreSQL backend, Supabase backup worker and NSIS configuration. It excludes installed dependencies and the PostgreSQL runtime archives.

1. Unpack the source. Install Node.js and run `npm ci`. Download the PostgreSQL 17.12-2 Windows x64 ZIP from EDB. The included `build/stage-postgres.sh` accepts that ZIP and verifies the pinned SHA-256 before extracting the required runtime files. Run the staging script from a Bash environment with `shasum` and `unzip`.
2. Run `npm run dist:win`. It builds the Windows x64 installer and automatically prepares the matching blockmap, `test.yml`, identical `latest.yml` compatibility copy and `SHA256SUMS.txt` in `dist/`. It does not publish to GitHub.

The source also includes a manually dispatched [Windows test-build workflow](.github/workflows/windows-test-build.yml). It builds and uploads selected installer artifacts for review; it does not create or publish a GitHub release. Keep patient SQL exports, database dumps and credentials out of source control and release artifacts.
