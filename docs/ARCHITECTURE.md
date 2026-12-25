# negrGram architecture and security boundaries

The stable 1.3.0 implementation is the base of the Ultimate development
branch. Keep the existing Tauri/Rust/TDLib/React architecture rather than
introducing a second Telegram transport or a remote service.

## Data flow

```
React presentation → session-tagged Tauri IPC → validated Rust request
             ↑                                     ↓
      bounded stores ← session-tagged events ← TDLib native client
                                                   ↓
                           per-profile TDLib data / media directories
                                                   ↓
                                   local encrypted SQLite archive
```

- **Telegram core:** Rust owns the native TDLib JSON client; all real requests
  go through that client. Automated UI tests inject an isolated synthetic
  transport, never a production substitute. Auth has one pending correlated
  request, and responses from retired sessions are rejected.
- **Session boundary:** every process boot has a fresh generation. Client
  handles, file paths and archive keys are profile-scoped. Account switches
  retire the process and restart into the selected profile. This is an
  isolated-account architecture, not concurrent multi-client notifications.
- **Message and media stores:** virtualized lists and paginated history; the
  React store is an account-scoped projection, not the authoritative Telegram
  data. TDLib download completion and active-scope asset URLs drive real
  avatars and attachments. Native avatar fallback only accepts observed
  completed IDs under the active profile.
- **Archive:** the local archive is separate from TDLib's own database. Use
  parameterized SQLite queries and existing AES-GCM/keyring protection. Do
  not cache secret chats, protected content, or expiring media; do not
  reconstruct unavailable messages. Retention and deletion must be explicit.
- **Privacy:** local controls, notification suppression and UI visibility
  are separate from TDLib protocol behavior. Never represent local privacy
  as invisibility to Telegram. Review the [Telegram API Terms](https://core.telegram.org/api/terms)
  before distribution; in particular, restrictions on interfering with read
  receipts, typing indicators, status and sponsored messages. A local preview
  cannot guarantee server-side invisibility.
- **Glass and themes:** presentation uses bounded graphics resources and
  declarative theme data. UI text stays separate from optical sampling.
  Reduced-motion, low-power and unsupported-GPU fallback must be functional.
- **Platform:** Tauri controls native window integration, tray, notification,
  dialogs and system keyring. Native behavior differs by operating system.
  Treat PIN as app access control, not whole-disk/session encryption.
- **Updates:** on-demand official release page and local SHA-256 verification.
  No auto-execution. An unsigned installer is not publisher-authenticated;
  checksum comparison is not a digital signature. A signed automatic updater
  requires publisher keys, secure release infrastructure, and platform testing.

## Testing and release boundaries

Automated Rust tests cover pure logic, storage and security cases; Vitest
covers the store and presentation contracts. Playwright drives the production
web bundle with a controlled synthetic TDLib IPC fixture, not a real Telegram
account. Cross-platform CI compiles and packages native code, but does not
prove live login or native GPU/window behavior on a physical device.

Keep experimental changes on the development branch. Promote only a fully
tested commit to a stable tag. Never place application credentials, profile
files, phone numbers or chat contents in Git history, logs, fixtures or
published screenshots. Production network connections are TDLib to Telegram;
the explicit release-page action opens the project page in the user's browser.
