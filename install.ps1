# Hermes Cost Meter — installer
# Downloads plugin.js into the Hermes desktop-plugins folder.

$ErrorActionPreference = 'Stop'

$home_ = if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }
$dest  = Join-Path $home_ 'desktop-plugins\hermes-cost-meter'
$url   = 'https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/plugin.js'

New-Item -ItemType Directory -Force -Path $dest | Out-Null
Write-Host "Installing Hermes Cost Meter -> $dest"
Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile (Join-Path $dest 'plugin.js')

Write-Host ''
Write-Host 'Installed.' -ForegroundColor Green
Write-Host 'Now open the Hermes desktop app and run: Cmd/Ctrl+K -> "Reload desktop plugins".'
Write-Host 'The plugin is enabled by default; the status bar shows the cost chips.'
