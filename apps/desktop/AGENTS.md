# Desktop profile isolation

Every browser window belongs to exactly one profile for its entire lifetime.
Profiles run in separate Electron main processes. `electron/profiles.ts` sets
both `userData` and `sessionData` to `<Mira AppData>/Profiles/<id>` **before**
creating stores, sessions, windows, or acquiring the single-instance lock.
Development uses the same structure inside `Mira Dev`.

When adding or changing any feature (including New Tab cards):

- Store persistent main-process data under `app.getPath('userData')`. That path
  already belongs to the current profile. Do not build feature paths from
  `appData`, the installation directory, or the shared profile registry root.
- Renderer `localStorage`, IndexedDB, CacheStorage, and Electron's
  `session.defaultSession` are automatically profile scoped. Keep versioned
  storage keys. Do not add a second global settings or card store.
- The startup guide uses `getting-started.v1.json` in the profile directory,
  independently of legacy theme onboarding. Keep its step catalog in
  `gettingStartedPolicy.ts`; skipped steps count as completed. Only regular
  profile windows claim startup guides or import browser data. Browser import
  reads source profiles without modifying them and preserves existing Mira data.
  Batch imports may merge into the current profile or initialize new profiles
  from external browser data before publishing them in the registry. New-profile
  bookmark seeds are applied once by preload and acknowledged only after local
  storage succeeds. Never write directly into another running profile's Chromium
  storage. Keep browser logos bundled, and use only cached local profile pictures.
  Layout setup has separate visual pages and saves its current page under
  `mira.setup.layout-page.v1` in profile localStorage. Apply choices immediately
  through `saveBrowserSettings`; Back must preserve changes. Previews use the
  current theme and the same placement rules as the real browser chrome.
  Settings opens `mira://Import` with the same importer in standalone mode;
  importing there must never complete, dismiss, or reset startup-guide steps.
- Module-level maps and IPC broadcasts are profile scoped because a process
  owns only one profile. Never exchange feature data or tabs between profile
  processes. The shared registry holds discovery metadata, launch preferences,
  and an optional settings-sync source pointer. Feature data stays in profiles.
- Switch by launching the destination profile, leaving existing windows and
  tabs in their original process. Never mutate the current process's profile,
  session partition, or storage paths after startup. Keep private sessions
  ephemeral and exclude them from saved sessions.
- Include the profile ID in external launchers. Installed web apps from two
  profiles must have distinct launcher identities. OS integration itself
  (default-browser registration, application updates) is application wide.
- Migrations run before Chromium opens storage. Preserve Local State alongside
  cookies and other browser storage. Never silently reset an unreadable profile
  registry, overwrite existing migration targets, or delete a running profile.
- Profile deletion requires a Mira confirmation and the normal unsaved-page
  close checks. Cancellation keeps the profile and all its data.
- Optional settings sync uses the explicit allowlist in
  `electron/profileSettingsPolicy.ts`. Never add tabs, bookmarks, history, site
  permissions, or cookies to it. Apply incoming preferences before initial paint
  and notify open settings views so stale forms cannot overwrite synced values.
- Workspaces are owned by the current profile and stored in `workspaces.v1.json`
  under its `userData` directory. A workspace owns one window. Tag its restart
  snapshot with its workspace ID, restore it into that workspace, and never merge
  its tabs into ordinary windows. Prevent tab transfers across workspace
  boundaries. Read preferences through `getBrowserSettings()` and write through
  `saveBrowserSettings()` so window overrides remain workspace scoped. Add new
  window-local preferences to `electron/workspacePolicy.ts` deliberately; never
  include cookies, history, profile sync, OS integration, or other profile data.
  Workspace creation only collects identity; editing belongs on its settings page.
- Bookmarks and Quick Navigate are workspace collections. Use
  `src/features/storage/collectionStorage.ts` for their versioned storage keys.
  Missing workspace collections start empty; never seed them from profile data.
  Keep cached Quick Navigate icons with the collection, including private storage.
- Permission IDs, names, and defaults belong in `electron/sitePermissionPolicy.ts`.
  Settings use the same catalog. Keep clipboard reads separate from writes, and
  keep distinct IDs for permission types Electron adds; never share new grants
  through the legacy `unknown` permission. Routine copy and first-party persistent
  storage requests resolve silently unless explicitly blocked for the site.
- Saved passwords live in `passwords.v1.json`, encrypted with `safeStorage`. Decide which
  site a form belongs to from the frame's origin in the main process, never from page input.
  Pages, lists and prompts never receive a password; send one only after the user picks it.
- Site permissions, passkeys, page dialogs, and editor save prompts belong to
  their source tab. Route site requests by guest WebContents ID and editor
  requests by tab ID. Hide them immediately on tab switches without answering
  them; keep drafts and pending source tabs awake until resolution. Only
  genuinely window-wide app dialogs may omit a tab identity. Pending prompts
  are runtime state and must not enter saved sessions.
- Picture-in-picture windows are auxiliary players, never browser windows or
  session-restore targets. Route video/controls only between the owning guest
  frame and its player. Keep source tabs/windows awake while a player is active.
  Placement preferences live in profile `userData`; private placements stay in
  memory. In-window and desktop positions are separate, with the latest resized
  size carried between modes. Never use native owner/child relationships for PiP;
  keep its in-window presentation bounded to its owner and follow owner visibility.

Run `npm run test:profiles --workspace apps/desktop` for storage and migration
tests. Build the renderer before `npm run test:profiles-ui --workspace apps/desktop`
for Electron isolation, menu, and restoration tests. Add coverage when changing
profile boundaries or persistence. See [PROFILES.md](PROFILES.md) for the layout.
