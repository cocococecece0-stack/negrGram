#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs/screenshots
# Bind an ephemeral loopback port first. Concurrent runs cannot silently reuse
# another suite's server (or test the wrong dist directory).
exec python3 tests/run-ui.py
