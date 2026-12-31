# Desktop App

## Setup

Install dependencies:
```bash
npm install # From root
# New dependencies may be added, run this command again to install them
```

## Development

```bash
# Run the dev app
npm run desktop:dev # From root
npm run dev # In apps/desktop
```

Development runs as **Mira Dev** with a separate profile (`%APPDATA%\Mira Dev`
on Windows). Its settings, history, tabs, cookies, and site storage persist across
dev runs without sharing the installed app's profile. Both apps can run at the
same time. Development does not register OS link handlers or change the installed
app's Windows taskbar tasks.

### Phone passkeys on macOS

With Rust installed through rustup, run `npm run build:phone --workspace apps/desktop`
from the repository root before starting Mira Dev. The macOS packaging hook builds
the helper automatically. Install both targets with
`rustup target add aarch64-apple-darwin x86_64-apple-darwin` for a two-architecture build.

On macOS, **Use passkey** or **Create passkey** starts a single FIDO hybrid session. Scan the code with
a nearby phone and approve on that device. Both devices need Bluetooth and an
internet connection. Mira supports top-level HTTPS requests and localhost tests,
discoverable ES256 registration and sign-in. Platform-only registration and
unsupported extensions stay with Chromium. The Rust helper uses the pinned
`webauthn-authenticator-rs` transport. Its build script exposes the token field in
a local copy to preserve the credential ID and user handle in CTAP responses.

Run `npm run test:phone --workspace apps/desktop` and the tab prompt integration
test after building the renderer. The debug test pauses before Bluetooth discovery.
Verify registration and sign-in on physical phones before releasing.

### Electron tests

Build the renderer, then run `npm run test:electron --workspace apps/desktop` for every
Electron suite, or add names such as `-- sidebar findInPage` to run some of them. Windows
stay invisible and never take focus. Set `MIRA_TEST_FOREGROUND=1` to watch a run. The
`tabDrag` suite enters real fullscreen and needs `npm run dev:react`, so it only runs by name.

## Building


Workspaces live inside their owning profile's AppData folder in
`workspaces.v1.json`. Open or create them from the main menu, or enable the
Workspaces section in Settings → Layout → Sidebar. Each workspace has one
window, saved tabs (or a fixed starting set), and its own window preferences.
Manage workspaces in Settings → Workspaces. Editing opens the owning workspace
window. Its Workspace settings menu item sits directly below Settings and uses
the same Settings sections and controls, with a Workspace section for identity
and starting tabs. Normal and private windows have no Workspace settings menu
item. The workspace name and icon appear in its title bar. Profile browsing storage remains shared within that
profile; workspace settings and sessions are excluded from profile settings sync.
Restart restoration includes normal New Tab windows and reopens workspace
windows separately, preserving workspace ownership even when restoring tabs.

Run `npm run test:workspaces --workspace apps/desktop` for storage tests. Build
the renderer before `npm run test:workspaces-ui --workspace apps/desktop` for
the isolated Electron workspace flow.

```bash
# Build
npm run desktop:build # From root
npm run build # In apps/desktop
```

## App Structure

```
apps/desktop/
├── electron/         # Main process code
├── src/              # Renderer process (React)
├── assets/           # Icons and static files
├── dist/             # Build output (generated)
└── release/          # Packaged apps (generated)
```
