# SuperRunner S0 spike v2 - updates an existing .\app (made by setup-spike.ps1) to v2:
# async/await rewritten to generators (scriptTransform.js), sval for comparison, P3 one variant per tap.
# Run from this folder:  .\update-spike.ps1   then  cd app; .\buildPlugin.ps1

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$app = Join-Path $here 'app'
$overlay = Join-Path $here 'overlay'
if (-not (Test-Path $app)) { throw "$app not found. Run .\setup-spike.ps1 first." }

Push-Location $app
try {
  npm install --save-exact acorn@8.19.0 acorn-walk@8.3.5 magic-string@0.30.21 sval@0.6.12 --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
} finally { Pop-Location }

Copy-Item (Join-Path $overlay 'App.tsx') $app -Force
Copy-Item (Join-Path $overlay 'scriptTransform.js') $app -Force
Copy-Item (Join-Path $overlay 'index.js') $app -Force

$cfgPath = Join-Path $app 'PluginConfig.json'
$cfg = [IO.File]::ReadAllText($cfgPath) | ConvertFrom-Json
$cfg.versionName = '0.0.2'
$cfg.versionCode = '2'
[IO.File]::WriteAllText($cfgPath, ($cfg | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))

Write-Host 'Spike updated to v2 (versionCode 2). Next: cd app; .\buildPlugin.ps1' -ForegroundColor Green
