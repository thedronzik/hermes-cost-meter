# Hermes Cost Meter — installer (Windows)
# Preferred: let Hermes install the package (agent half + desktop half + updates).
# Fallback: drop the desktop half in place (UI works, no balance / lifetime totals).

$ErrorActionPreference = 'Stop'
$repo = 'thedronzik/hermes-cost-meter'

if (Get-Command hermes -ErrorAction SilentlyContinue) {
    Write-Host "Installing $repo through Hermes..."
    hermes plugins install $repo --enable
    Write-Host ''
    Write-Host 'Installed.' -ForegroundColor Green
    Write-Host 'Restart Hermes once so the backend (balance, lifetime totals) loads.'
    Write-Host 'The desktop half is opt-in: enable it in Capabilities -> Plugins if it is not on.'
    exit 0
}

Write-Host 'Hermes CLI not found — installing the desktop half only.' -ForegroundColor Yellow
$home_ = if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }
$dest  = Join-Path $home_ 'desktop-plugins\hermes-cost-meter'
$url   = "https://raw.githubusercontent.com/$repo/main/desktop/plugin.js"

New-Item -ItemType Directory -Force -Path $dest | Out-Null
Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile (Join-Path $dest 'plugin.js')

Write-Host ''
Write-Host 'Installed (desktop only).' -ForegroundColor Green
Write-Host 'Open Hermes and run: Cmd/Ctrl+K -> "Reload desktop plugins".'
