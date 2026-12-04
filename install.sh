#!/usr/bin/env bash
# Hermes Cost Meter — installer (macOS / Linux)
# Preferred: let Hermes install the package (agent half + desktop half + updates).
# Fallback: drop the desktop half in place (UI works, no balance / lifetime totals).
set -euo pipefail

REPO="thedronzik/hermes-cost-meter"

if command -v hermes >/dev/null 2>&1; then
  echo "Installing $REPO through Hermes..."
  hermes plugins install "$REPO" --enable
  echo
  echo "Installed."
  echo "Restart Hermes once so the backend (balance, lifetime totals) loads."
  echo "The desktop half is opt-in: enable it in Capabilities -> Plugins if it is not on."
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
