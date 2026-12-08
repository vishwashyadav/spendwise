# Spendwise Mobile Architecture

Status: Phase 0 architecture baseline  
Target: iOS and Android mobile applications  
Date: 2026-12-08

## 1. Current repository baseline

The current application is a React 18 + Vite web/PWA application. The production cloud path is implemented with Cloudflare Pages Functions and Cloudflare D1 (SQLite). Authentication and per-user data isolation are already implemented in the API layer. The browser currently uses a localStorage cache and sends data changes to the authenticated API.

This is important: the mobile project must extend the existing architecture rather than replace it with a new backend without a separate migration decision.

## 2. Product direction

Spendwise will offer two explicit storage modes:

- **Local:** financial records are stored on the device; no Spendwise account is required and financial records are not uploaded.
- **Cloud:** records are stored in the existing Spendwise cloud service and synchronized across authorized devices.

The same React screens and domain behavior should be used in both modes wherever practical.

## 3. Architecture decisions

### ADR-001: Preserve the existing Cloudflare backend for the first mobile release

**Decision:** Keep Cloudflare Pages Functions + D1 as the initial Cloud storage backend.

**Reason:** This is the deployed and tested backend in the current repository. Replacing it with ASP.NET Core + PostgreSQL would add migration, operations and data-integrity risk without being necessary to deliver the two storage modes.

A future backend replacement can be evaluated independently if scale, product requirements or operational constraints justify it.

### ADR-002: Package the existing React/Vite application with Capacitor

**Decision:** Use Capacitor as the initial iOS/Android shell, subject to a short compatibility spike.

**Reason:** It maximizes reuse of the existing screens and business logic and allows the PWA to continue independently.

### ADR-003: Introduce a storage repository boundary before adding SQLite

**Decision:** UI components must not directly depend on localStorage, SQLite or Cloud API details. Introduce application-level storage interfaces and separate Local and Cloud implementations.

**Reason:** Storage selection must not fork the user interface or duplicate finance calculations.

### ADR-004: Use SQLite for native Local mode

**Decision:** Use a maintained Capacitor-compatible SQLite plugin for native local persistence, after validating iOS/Android support, encryption capabilities, migrations and backup behavior.

**Reason:** Financial data needs durable relational storage and indexed queries. localStorage is not an appropriate long-term database for native Local mode.

### ADR-005: Cloud mode remains local-first on the client

**Decision:** Cloud mode should keep a local working copy and a durable pending-change queue. Cloud API synchronization occurs in the background when connectivity is available.

**Reason:** This supports offline entry and avoids losing user actions during network interruptions.

## 4. Target logical architecture

```text
React + Vite UI
      |
Application services / domain rules
      |
Storage interfaces
      |-------------------------------|
Local repository                 Cloud repository
SQLite                           Local cache + outbox
      |                                |
On-device database             Cloudflare Pages API
                                       |
                                  Cloudflare D1
```

For web/PWA, retain a browser-compatible persistence adapter. Native Local mode uses SQLite. Native Cloud mode uses the cloud repository and local working copy.

## 5. Storage mode behavior

### Local mode

- No account or sign-in requirement.
- No financial-record API requests.
- All core finance workflows work offline.
- Backup/export and restore are user initiated.
- The active mode is visible in Settings.
- App uninstall/device loss can remove local data; onboarding and settings must communicate this.

### Cloud mode

- Existing account authentication and server-side authorization remain in force.
- Data is stored in D1 and synchronized across authorized devices.
- Offline changes are persisted locally and queued for retry.
- Sync status and last successful sync are visible.
- Export and account deletion are supported and documented.

## 6. Migration requirements

Local-to-Cloud migration must be an explicit, resumable operation:

1. Explain which data will be uploaded and where it will be stored.
2. Create a recoverable local backup.
3. Authenticate the user.
4. Upload records in bounded, idempotent batches.
5. Verify record counts and relationships.
6. Read the migrated data back from Cloud.
7. Keep the local copy until verification succeeds and the user confirms completion.

Cloud-to-Local export must also be supported. Switching modes must never silently delete either copy.

## 7. Important implementation constraints

- Preserve the existing Cloudflare D1 schema and API contracts unless a reviewed migration is required.
- Audit the current browser localStorage cache and server synchronization flow before introducing a new repository.
- Keep existing PWA behavior working.
- Preserve CSV import, transaction classification, family allocation, expense groups, asset advances, events and AI privacy boundaries.
- Do not store secrets or long-lived authentication tokens in localStorage on native devices.
- Do not send transaction descriptions, payees, amounts or family-member names to analytics.
- Use stable record IDs, idempotency keys, version metadata and tombstones for synchronization.
- Do not claim encryption-at-rest guarantees until the chosen SQLite plugin and key-management approach are verified.

## 8. First implementation sequence

1. Inventory current persistence, API calls, data collections and schema migrations.
2. Add automated tests around the current Cloud repository behavior.
3. Introduce storage interfaces without changing runtime behavior.
4. Add a browser adapter that preserves the existing PWA behavior.
5. Run a Capacitor spike and generate iOS/Android projects.
6. Implement native SQLite Local mode behind the repository interfaces.
7. Add storage selection and Local-to-Cloud migration.
8. Add offline outbox synchronization for Cloud mode.
9. Complete security, backup/restore, accessibility and app-store release validation.

## 9. Exit criteria for Phase 0

- Current persistence and data flow are documented.
- All existing data collections and API endpoints are inventoried.
- Existing behavior has regression tests.
- Storage interfaces are agreed before implementation.
- Capacitor and SQLite plugin choices are validated on both target platforms.
- No production data or existing PWA behavior is changed by this architecture baseline.


## 10. Capacitor mobile shell baseline

Status: Native shell configuration committed; native platform projects are generated on a developer workstation.

- Capacitor 8 is selected for the initial compatibility baseline.
- Core, CLI, Android and iOS packages are pinned to the same compatible major/minor line using npm semver ranges.
- App identifier: `com.spendwise.app` (confirm ownership and store availability before publication).
- Display name: `Spendwise`.
- Web build output: `dist`.
- Native projects are intended to live in the repository's `android/` and `ios/` directories after `npx cap add`.
- The existing PWA entry point and service worker remain unchanged.
- Existing viewport configuration already includes `viewport-fit=cover`; native safe-area validation is still required on physical iOS and Android devices.

### Developer setup

Capacitor 8 requires a supported modern Node.js runtime (Node 22 or later). Android development requires Android Studio and an installed Android SDK. iOS development requires macOS and Xcode.

After installing dependencies:

```bash
npm install
npx cap add android
npx cap add ios
npm run cap:sync
```

Open native IDEs with:

```bash
npm run cap:open:android
npm run cap:open:ios
```

The iOS platform can only be generated and built on macOS with Xcode. The Android project can be generated on supported desktop operating systems with Android Studio/SDK installed.

### Mobile shell acceptance checks

- [ ] `npm run build` completes without errors.
- [ ] `npx cap doctor` reports compatible Capacitor dependencies.
- [ ] Android project opens and launches on an emulator.
- [ ] iOS project opens and launches on an iOS simulator.
- [ ] Login, CSV import, charts, file selection and navigation work inside the native WebView.
- [ ] Safe-area insets, keyboard behavior, back navigation and app resume are validated.
- [ ] No storage-mode selector is exposed until Local SQLite is implemented and tested.
