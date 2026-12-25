# Verification

Three boundaries are tested separately. No command below logs into a real
Telegram account or needs an API ID, API hash, session database or phone number.

| Boundary | Command (from the repository root) | What is observed |
| --- | --- | --- |
| TypeScript / components | `npm ci && npm run build && npm test` | Strict type checking, production bundling, and store, formatting, privacy, theme and workspace unit tests. |
| Shipped native TDLib | `python3 tests/tdjson-offline.py` (after npm ci) | Loads the packaged native library. Verifies Telegram's UTF-16 entity offsets, plus independent, correlated authorization-state responses from three native clients. Stops **before** authentication parameters; does not test connecting a live account. |
| Native application | `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Rust tests for IPC, archive policy/migration, authorization state, profile isolation and associated native components. Requires the platform's Tauri development dependencies. |
| Production UI through IPC | `CHROMIUM=/path/to/chrome bash tests/ui.sh` (after npm run build) | Opens a copy of the built app in Chromium on a fresh loopback port. Only the native bridge is substituted; chat data and avatars are synthetic. The tests click the real production forms and controls. |
| Rendered visual regression | `CHROMIUM=/path/to/chrome UI_SUITE=visual bash tests/ui.sh` | Fixed clock, Russian locale, reduced motion; 930×610 @1, 1280×800 @1.25, 1512×982 @2. Checks column geometry, navigation text clipping, usable composer, settings dialog visibility/dismissal, tests 85%/130% in-app scale at minimum size and compares chat and loaded settings PNGs to their spatial references. |
| Glass renderer | `CHROMIUM=/path/to/chrome REQUIRE_WEBGL=1 UI_SUITE=optics bash tests/ui.sh` | Requires a functioning GL context (headless SwiftShader is allowed). Tests shader rendering, idle/quality transitions and graceful no-GPU behavior separately. |
| History scroll sample | `CHROMIUM=/path/to/chrome UI_SUITE=bench bash tests/ui.sh` | Scrolls a virtualized 1,250-message history over 180 animation frames. Writes callback p50/p95/p99, slow-frame count, maximum mounted bubbles and distance to `test-output/scroll-benchmark.json`. Not a native FPS, battery or hardware GPU benchmark. |

Targeted UI suites: `UI_SUITE=messages`, `workspace`, `privacy`, `updates` or
`AUTH_ONLY=1`. To avoid changing documented screenshots, set
`SCREENSHOT_DIR=test-output/screenshots`. Visual probes always write their
full-resolution artifacts to `test-output/visual`. If a layout change is
intentional, run the visual suite with `UPDATE_VISUAL_BASELINES=1`, inspect
the actual PNGs, review the regenerated `tests/visual-baselines.json`, and
rerun without the flag. The compact colour references tolerate host font
rasterization; semantic checks run separately and catch layout regressions
that a blurred thumbnail might miss.

**Not established by these tests:** a successful phone/2FA login, three
simultaneously connected accounts, native window appearance on each OS,
publisher signing/notarization, or performance on a particular display.
The test bridge cannot certify TDLib/server behavior. Do not use personal
chat history, API credentials, or local session data in test assets.

On a Linux runner with native Tauri dependencies, `xvfb`, `xauth`, `dbus`,
`x11-utils`, ImageMagick and Tesseract (English), `bash tests/native-login.sh`
builds a credential-free release binary with the embedded production UI and
runs it on an isolated virtual display with a new profile. It accepts only
the real TDLib app-credential entry and writes the captured window to
`test-output/native-login/linux-login.png`; it does not enter credentials.
A host that denies local UNIX display or DBus sockets cannot run this test.
A screenshot from the Playwright suite is not a substitute.

## Actual 1.4.0 candidate checks · 25 December 2026

- Linux production build succeeded. Vitest: 51/51. Locked Cargo tests:
  45 unit + 18 integration tests passed. Packaged TDLib offline check passed.
- Chromium 158.0.8127.0: auth, avatars, fallback, album/gallery, grouping,
  account isolation, workspace/split pane, local privacy, archive/export,
  updates, PIN, voice and scroll suites passed. All six chat/settings visual
  references matched across the three window sizes. The integrated run
  exposed a mismatched English Studio button label; after correcting it, the
  production build and the complete separate optics suite (required WebGL
  using SwiftShader, language changes, idle, reduced motion, no GPU) passed.
  The 13 new captures in docs/screenshots contain only synthetic fixture data.
- One local scroll sample: 180 frame callbacks, 1,250 history messages,
  maximum 33 mounted bubbles, p50 16.7 ms / p95 16.8 ms / p99 16.8 ms;
  one interval over 33.4 ms. This was an isolated headless browser, not a
  native compositor benchmark or a 144 Hz performance claim.
- This local environment denied UNIX sockets for Xvfb, so the new native
  Linux *window* check was not observed here. Windows/macOS installation,
  real Telegram authorization and real notification delivery were not tested
  here. Consult CI for the corresponding build artifacts and platform runs.

### Cross-platform CI #14

The UI job and Ubuntu job passed, including release-mode Cargo tests, a
real Tauri/WebKitGTK credential-screen launch on a fresh virtual Linux
display, and creation of AppImage, DEB and RPM artifacts. The native run
did not enter application credentials or log into an account.

Windows and both macOS jobs each reported 43/45 Rust unit tests passed.
The same two test assertions compared the intentionally canonicalized
profile root to an uncanonicalized temporary-directory alias (/var versus
/private/var on macOS, short and verbatim paths on Windows). The tests now
canonicalize their expected paths before comparing the exact profile
identity; a Unix alias/symlink rejection regression case was added. No
production path checks or authorization protections were weakened.
The updated preview workflow must pass on all platforms before publication.

### Cross-platform CI #15

After canonical-path regression fixes, the CI UI job and all four native Rust
jobs passed their tests: Linux 46 unit + 19 integration; both macOS jobs 46 unit
+ 18 integration each; Windows 45 unit + 17 integration. The jobs stopped at
rustfmt because one chained expression in the revised test required wrapping.
The exact rustfmt change from the runner was applied without altering behavior.
The next workflow must finish packaging before the preview is published.

### 1.4.1: Telegram proxy checks

The Linux production React build passed the complete Playwright suite, including
the proxy dialog before phone entry and in Settings, all three desktop viewport
checks, and the required WebGL and GPU-disabled runs. The browser transport was
a synthetic Tauri boundary; the [proxy screenshot](screenshots/15-proxy-login-demo.png)
shows loopback fixture entries, not real servers.

A separate test ran against the pinned native TDLib before phone authorization.
Both proxy types were added and switched; disabling, removing, failed ID lookup,
isolation of two temporary profiles and persistence after restart were verified.
The real `pingProxy` contacted a loopback SOCKS5 listener, which accepted the
TCP connection and rejected the handshake without forwarding any traffic. No
public proxy, phone number or personal account was used; live Telegram sign-in
and reachability from a particular Russian network remain unverified. See the
[setup and local-test instructions](PROXY.md).

### 1.4.2: first-screen proxy regression

The proxy Playwright test begins with an unlocked profile but **no native auth
state at all**. It verifies early editing, draft retention across the initial
state change, a queued receipt distinct from an enabled route, cancellation,
availability of manual application credentials, and withholding phone
submission until the route is applied. The native fixture additionally queues
an actual `addProxy(enable=true)` before `setTdlibParameters`. It gets an enabled
route from TDLib before providing any number or making any external connection.
Credentials and proxy addresses in these tests are local fixtures.
