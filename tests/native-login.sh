#!/usr/bin/env bash
# Linux only. Builds without embedded app credentials, runs with a NEW profile,
# and captures the TDLib application's pre-login UI (no simulated IPC).
set -euo pipefail
[[ "$(uname)" == Linux ]]
for tool in cargo timeout xvfb-run dbus-run-session xwininfo xprop import tesseract; do command -v "$tool" >/dev/null || { echo "Missing tool: $tool" >&2; exit 2; }; done
[[ -s dist/index.html && -s src-tauri/tdjson.bin ]] || { echo "Run npm ci and npm run build first." >&2; exit 2; }
export NEGRGRAM_TDLIB_API_ID='' NEGRGRAM_TDLIB_API_HASH=''
manifest=src-tauri/Cargo.toml
cargo build --release --locked --features tauri/custom-protocol --manifest-path "$manifest"
target=$(cargo metadata --no-deps --format-version 1 --manifest-path "$manifest" | python3 -c 'import sys,json;print(json.load(sys.stdin)["target_directory"])')
export QA_BINARY="$target/release/negrgram"
[[ -x "$QA_BINARY" && -s "$target/release/tdjson.bin" ]]
export QA_OUT="$(pwd)/test-output/native-login"
mkdir -p "$QA_OUT"
# Keep DBus/Secret Service and all profiles inside the disposable test user's scope.
umask 077
qa_home=$(mktemp -d "${TMPDIR:-/tmp}/negrgram-native-qa.XXXXXXXX")
trap 'rm -rf -- "$qa_home"' EXIT
export HOME="$qa_home"
export XDG_DATA_HOME="$HOME/data" XDG_CONFIG_HOME="$HOME/config" XDG_CACHE_HOME="$HOME/cache" XDG_RUNTIME_DIR="$HOME/run"
mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR"
# Virtual framebuffer only: no TCP display listener, no portal to an existing desktop.
timeout --kill-after=5s 85s xvfb-run -a -s '-screen 0 1280x820x24 -nolisten tcp' dbus-run-session -- bash -euo pipefail -c '
  export GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 NO_AT_BRIDGE=1
  "$QA_BINARY" >"$QA_OUT/app.log" 2>&1 & pid=$!
  trap '\''kill "$pid" 2>/dev/null || true'\'' EXIT
  for _ in $(seq 1 60); do
    kill -0 "$pid" || { echo "Native process exited before rendering" >&2; exit 1; }
    tree=$(xwininfo -root -tree)
    wid=$(awk '\''/"negrGram"/{print $1;exit}'\'' <<<"$tree")
    if [[ -n "$wid" ]] && [[ "$(xprop -id "$wid" _NET_WM_PID | awk '\''{print $NF}'\'')" == "$pid" ]]; then
      import -window "$wid" "$QA_OUT/linux-login.png"
      tesseract "$QA_OUT/linux-login.png" "$QA_OUT/login" -l eng 2>/dev/null
      if grep -Eqi "api.?hash|my.telegram.org" "$QA_OUT/login.txt"; then
        echo "Native Tauri/WebKitGTK window reached TDLib app-credential entry. No account login attempted."
        exit 0
      fi
    fi
    sleep 0.5
  done
  echo "Native window did not display credential entry. See test-output/native-login" >&2
  exit 1
'
