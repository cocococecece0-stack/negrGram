#!/bin/bash
set -eu
mkdir -p test-output/screenshots
cp logo.png dist/logo.png
cp src-tauri/icons/icon.ico dist/favicon.ico
python3 -m http.server 4296 --bind 127.0.0.1 --directory dist >/dev/null 2>&1 &
server=$!
trap 'kill "$server"' EXIT
sleep 1
node tests/smoke.cjs
