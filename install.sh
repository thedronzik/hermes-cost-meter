#!/usr/bin/env bash
# Hermes Cost Meter — installer (macOS / Linux)
# Preferred: let Hermes install the package (agent half + desktop half + updates).
# Fallback: drop the desktop half in place (UI works, no balance / lifetime totals).
set -euo pipefail

REPO="thedronzik/hermes-cost-meter"

if command -v hermes >/dev/null 2>&1; then
  echo "Installing $REPO through Hermes..."
  hermes plugins install "$REPO" --enable
  HOME_DIR="${HERMES_HOME:-$HOME/.hermes}"
  SRC="$HOME_DIR/plugins/hermes-cost-meter/desktop"
  DEST="$HOME_DIR/desktop-plugins/hermes-cost-meter"
  if [ -f "$SRC/plugin.js" ]; then
    # Ship the UI as a STANDALONE plugin: the package half would be opt-in and
    # would switch itself off after an app repair/restart. Moving the source
    # aside stops the shell from re-stamping the opt-in marker.
    mkdir -p "$DEST"
    cp "$SRC/plugin.js" "$DEST/plugin.js"
    rm -f "$DEST/.hermes-package.json"
    mv "$SRC" "$HOME_DIR/plugins/hermes-cost-meter/desktop.off"
  fi
  echo
  echo "Installed."
  echo "Restart Hermes once so the backend (balance, lifetime totals) loads."
  echo "The UI is a standalone desktop plugin: on by default, nothing to toggle."
  exit 0
fi

echo "Hermes CLI not found — installing the desktop half only."
HOME_DIR="${HERMES_HOME:-$HOME/.hermes}"
DEST="$HOME_DIR/desktop-plugins/hermes-cost-meter"
URL="https://raw.githubusercontent.com/$REPO/main/desktop/plugin.js"

mkdir -p "$DEST"
curl -fsSL "$URL" -o "$DEST/plugin.js"

echo
echo "Installed (desktop only)."
echo 'Open Hermes and run: Cmd+K -> "Reload desktop plugins".'
