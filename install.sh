#!/usr/bin/env bash
# Hermes Cost Meter — installer (macOS / Linux)
set -euo pipefail

HOME_DIR="${HERMES_HOME:-$HOME/.hermes}"
DEST="$HOME_DIR/desktop-plugins/hermes-cost-meter"
URL="https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/plugin.js"

mkdir -p "$DEST"
echo "Installing Hermes Cost Meter -> $DEST"
curl -fsSL "$URL" -o "$DEST/plugin.js"

echo
echo "Installed."
echo 'Open the Hermes desktop app and run: Cmd+K -> "Reload desktop plugins".'
echo "The plugin is enabled by default; the status bar shows the cost chips."
