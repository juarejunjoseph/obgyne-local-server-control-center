# Windows updates and manual releases

The **0.3.0-test** Windows Control Center adds a GitHub Releases update flow. It still bundles clinic interface **v27.0.0-alpha.28**. The Control Center version identifies the installer and update; the clinic version identifies the bundled interface. A maintainer can update either independently, but the Windows installation receives the complete new installer.

The local PostgreSQL database, clinic accounts and machine settings are stored outside the installed application files. A software version change does not choose a different database. Use the same Windows host and Windows account when upgrading, and keep the application data directory. Software replacement is designed to preserve that data, but backups and an installation trial remain necessary.

## First upgrade from 0.2.1-test

Version **0.2.1-test** cannot download its own upgrade. On a separate Windows test installation, verify this transition before using it for clinic work:

1. Use **Save backup** to save a complete local PostgreSQL `.dump` file. Copy it to protected external storage and keep the original installer. A Supabase upload is not a substitute for this backup because it does not contain all local accounts and setup.
2. Ask all users to save their work and close every clinic browser session. Close the Control Center and run `OB-Gyne-Control-Center-Local-Test-0.3.0-test-Setup.exe` on the same Windows host. Use the existing installation directory and Windows account. Do not remove the application data or restore an old database as part of an ordinary upgrade.
3. Reopen the Control Center. Check that the installed Control Center version is **0.3.0-test**, the clinic version is **v27.0.0-alpha.28**, and existing accounts and recent records are present. Test browser printing and a second device before resuming clinic work.

Windows administrator approval is needed for the installer and private-network firewall rule. This pilot installer is unsigned. Get the files from the expected maintainer and compare the installer SHA-256 with the supplied checksum. Matching hashes can detect corruption or an unexpected file; an attacker who replaces both files can also replace the hashes. They do not establish the identity of an unsigned publisher.

## Configure and use later updates

1. In **Software updates**, enter the owner and repository that will hold these Windows releases. The defaults are owner `juarejunjoseph` and repository `obgyne-local-server-control-center`. The repository used by the app must match the repository where the maintainer publishes the release assets. An existing web-app release without the Windows assets is insufficient.
2. Public release downloads normally need no token. For a private repository, create a fine-grained personal access token with access only to that repository and repository permission **Contents: Read-only**. GitHub also includes basic metadata access. Complete any repository-owner or organization approval required for that token. Do not use a token with write permissions merely to download updates.
3. Enter the token on the Windows host and save the update settings. The Electron main process encrypts it through Windows credential storage and stores only the encrypted value in update settings. The renderer receives a saved-token indicator, not the stored token. The **Remove saved token** option removes it. A replacement machine or Windows account may need its own token; do not copy encrypted credentials between computers. Never put the token in a release asset, source archive, screenshot or support log.
4. Click **Check for updates**, then **Download update**. The application uses the `test` channel for these test releases. It reports the available Control Center version and download progress. If startup checking is enabled, opening the app checks for a release; it does not download or install it automatically. A normal app exit does not install a downloaded update.
5. Before installation, all staff must save their work and close the clinic. Save an additional `.dump` backup to protected storage. Select **Back up and install**, review the confirmation, then proceed. A required pre-install local database backup must succeed before the server stops and the installer starts. If backup fails, installation does not proceed. Keep the host powered on and follow the installer prompts.
6. Reopen the app after installation. Verify accounts, the latest patient/chart records, printing and access from the other workstation before clinic resumes. Keep the pre-install backup and previous installer until the new version has passed these checks.

Software updating uses GitHub independently of the optional Supabase backup feature. Neither a Supabase project nor cloud credentials are required. Downloading requires internet access, while ordinary clinic work continues over the local network.

## Build a release candidate locally

Work from this source package as the project root. Before changing the version, ensure the source contains no patient SQL exports, `.dump` backups, local PostgreSQL data or credentials. Only the intended source and schema files belong in the package.

1. Choose a Control Center version greater than the installed version, for example `0.3.1-test`. Update `package.json` and its lockfile together. Keep the clinic version accurate; it does not need to change for a Control Center-only fix.
2. Run `npm ci` and `npm test`. Obtain the PostgreSQL **17.12-2 Windows x64 binaries ZIP** from EDB. Run `bash build/stage-postgres.sh /absolute/path/to/the-archive.zip` from an environment with `shasum` and `unzip`. The script verifies the pinned SHA-256 before staging the required Windows runtime.
3. Run `npm run dist:win`. It builds with `--publish never`, then automatically runs `build/update-assets.cjs` to validate the package/manifest version and expected installer, copy the generated `test.yml` to an identical `latest.yml`, and write `SHA256SUMS.txt` for the installer, blockmap and both manifests. Keep the publish owner/repository in the build configuration aligned with the update repository used by the app. No GitHub release is created by this command.
4. Review the prepared files in `dist/`: the NSIS `*-Setup.exe`, its matching `*-Setup.exe.blockmap`, **`test.yml`**, **`latest.yml`** and **`SHA256SUMS.txt`**. Use the manifest that the builder generated for that version/channel; do not substitute another channel's manifest. Its version, asset names, sizes and SHA-512 must match this exact build. Keep filenames unchanged.
5. Keep all assets from the same build together. Do not upload the entire `dist/` directory: unpacked app files, builder diagnostics and unrelated files are not release assets. In particular, do not upload patient SQL exports, database backups, local data directories or credentials.

The public GitHub provider requests `test.yml`, while the private GitHub provider in the bundled `electron-updater` **6.8.3** requests `latest.yml` even for this test channel. Both filenames must be published for public and private installations to use the same release. The identical compatibility copy does not turn the test build into a stable release. Ordinary `npm run dist:win` prepares both files and the checksums automatically. If you invoke `electron-builder` directly instead, run `node build/update-assets.cjs` afterwards to perform the equivalent preparation.

The source contains a `workflow_dispatch` workflow at `.github/workflows/windows-test-build.yml` for an optional Windows-native test build. Place this source package at the root of the `juarejunjoseph/obgyne-local-server-control-center` repository to use that workflow. It has no push, pull-request or scheduled trigger and only repository read permission. Starting it is a maintainer action. It downloads and checks the pinned PostgreSQL runtime, runs `npm ci`, tests and builds the Windows installer, verifies the automatically prepared release assets, and uploads only the selected installer, blockmap, both manifests and checksum file as a short-lived Actions artifact. It does not create a tag, release or deployment. Running the Windows build still does not demonstrate that installation, firewall prompts or an update work on a real clinic computer.

## Publish the release manually

Publishing is a separate action after review and Windows testing. This local change and the test-build workflow do not push code or alter an existing GitHub release.

1. Confirm the owner/repository configured in **Software updates** and in the build publish settings. Use that same GitHub repository for the release. For private repositories, verify the client's read-only token can access it.
2. Prepare a release tag matching the package version, such as `v0.3.1-test`. Use a prerelease for these `-test` versions. Draft releases are not available to ordinary update checks; publish only after the candidate passes the Windows trial.
3. Attach the exact new NSIS installer, its `.exe.blockmap`, the builder-generated `test.yml`, its identical `latest.yml` compatibility alias, and the SHA-256 checksum file from the same reviewed build. Check that both manifests are byte-for-byte identical. GitHub's automatic source-code archives are not substitutes for these assets. A code push, a version tag alone, or an installer uploaded without the needed manifest does not produce a usable update feed.
4. Write release notes describing the Control Center version, bundled clinic version, data/schema changes, backup requirements and any Windows checks still outstanding. Test that the manifest references downloadable assets in this release. Keep previous installers available for controlled recovery.
5. From an installed older version on an isolated Windows test host with fictional data, check and download this release through the app. Complete the installation trial below before directing clinic users to it.

## Required Windows installation and update trial

The new updater has not been fully verified by building its installer. Use a separate Windows 11 x64 host, fictional records and a dedicated test release repository for the end-to-end trial. Configure the app to that repository; do not modify a clinic's release feed just to test an update.

- Install **0.3.0-test** over a test **0.2.1-test** installation containing accounts, patients and documents. Verify Windows approval, firewall rule, launch, existing data and access from a second physical device.
- Publish a greater test version with matching EXE, blockmap, `test.yml` and identical `latest.yml`. Check the public feed and, if used, a private feed with a fine-grained read-only token. Verify missing assets, an invalid token and an interrupted connection produce an understandable failure without starting installation.
- Verify that checks do not download automatically, downloads do not install automatically, and closing the app does not install a prepared update. Confirm the user must approve the clinic interruption before installation.
- Complete an update after users close their browsers. Verify a pre-install database backup exists and can be restored on a separate test installation. Simulate a backup failure and verify that installation does not start. Check existing accounts, recent records, local settings, printing and second-device access after reopening.
- Retain a previous installer and verify the recovery procedure against the versions' database compatibility before using it on clinic data.

## Roll back deliberately

If the new software fails, keep staff out of the clinic while diagnosing it. Preserve the current database and the pre-install backup. Close the Control Center, then use the previous trusted installer to replace the software if that version supports the current database schema. The app does not automatically downgrade.

Do **not** automatically restore an old database when reinstalling a previous application version. Doing so could discard work saved since the backup. If the older program cannot read the current schema, arrange a compatible fix or a reviewed restore into a separate test installation first. Only restore the clinic database deliberately after comparing the backup time with work that would be lost and following the existing restore confirmation process.
