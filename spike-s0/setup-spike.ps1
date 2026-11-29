# SuperRunner S0 spike - creates a throwaway plugin project in .\app from the Supernote template
# and lays the spike files over it. Run from this folder:  .\setup-spike.ps1
# Then build with .\app\buildPlugin.ps1 (see README.md).

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$app = Join-Path $here 'app'
$overlay = Join-Path $here 'overlay'
$utf8 = New-Object System.Text.UTF8Encoding($false)   # no BOM: Kotlin, JSON and the build script stay happy

if (Test-Path $app) { throw "$app already exists. Delete it to start over." }

Write-Host '1/5 Scaffolding SuperRunnerS0 from @supernote-plugin/sn-plugin-template (RN 0.79.2)...' -ForegroundColor Cyan
Push-Location $here
try {
  npx --yes @react-native-community/cli@18.0.0 init SuperRunnerS0 `
    --template @supernote-plugin/sn-plugin-template --version 0.79.2 `
    --directory app --skip-git-init --install-pods false
  if ($LASTEXITCODE -ne 0) { throw 'init failed' }
} finally { Pop-Location }

Write-Host '2/5 Pinning sn-plugin-lib 0.2.3 (same as Kept GTD)...' -ForegroundColor Cyan
Push-Location $app
try {
  npm install --save-exact sn-plugin-lib@0.2.3 acorn@8.19.0 acorn-walk@8.3.5 magic-string@0.30.21 sval@0.6.12 --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
} finally { Pop-Location }

Write-Host '3/5 Copying App.tsx, index.js and scriptTransform.js...' -ForegroundColor Cyan
Copy-Item (Join-Path $overlay 'App.tsx') $app -Force
Copy-Item (Join-Path $overlay 'index.js') $app -Force
Copy-Item (Join-Path $overlay 'scriptTransform.js') $app -Force

Write-Host '4/5 Adding the S0File native module...' -ForegroundColor Cyan
$main = Get-ChildItem (Join-Path $app 'android\app\src\main\java') -Recurse -Filter 'MainApplication.kt' | Select-Object -First 1
if (-not $main) { throw 'MainApplication.kt not found' }
$pkg = (Select-String -Path $main.FullName -Pattern '^package\s+(\S+)').Matches[0].Groups[1].Value
foreach ($f in 'S0FileModule.kt', 'S0FilePackage.kt') {
  $src = [IO.File]::ReadAllText((Join-Path $overlay "android\$f")).Replace('__PACKAGE__', $pkg)
  [IO.File]::WriteAllText((Join-Path $main.DirectoryName $f), $src, $utf8)
}
$mainText = [IO.File]::ReadAllText($main.FullName)
if ($mainText -notmatch 'S0FilePackage\(\)') {
  $mainText = $mainText -replace '(PackageList\(this\)\.packages\.apply \{)', "`$1`n              add(S0FilePackage())"
  if ($mainText -notmatch 'S0FilePackage\(\)') { throw 'Could not register S0FilePackage in MainApplication.kt' }
  [IO.File]::WriteAllText($main.FullName, $mainText, $utf8)
}

# The Android SDK location: a fresh scaffold has no local.properties, so Gradle can't find the SDK.
# Taken from Kept GTD's checkout, else from ANDROID_HOME, else the default Android Studio path.
$localProps = Join-Path $app 'android\local.properties'
$keptProps = Join-Path $here '..\..\gtdpara\android\local.properties'
if (Test-Path $keptProps) {
  Copy-Item $keptProps $localProps
} else {
  $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
  if (-not (Test-Path $sdk)) { throw "Android SDK not found at $sdk. Set ANDROID_HOME." }
  [IO.File]::WriteAllText($localProps, 'sdk.dir=' + $sdk.Replace('\', '\\').Replace(':', '\:') + "`n", $utf8)
}

Write-Host '5/5 Writing PluginConfig.json (FILE:READ, FILE:WRITE)...' -ForegroundColor Cyan
$name = ([IO.File]::ReadAllText((Join-Path $app 'app.json')) | ConvertFrom-Json).name
$id = -join ((97..122) + (48..57) | Get-Random -Count 16 | ForEach-Object { [char]$_ })
$cfg = [ordered]@{
  name               = 'SuperRunner S0 spike'
  desc               = 'Throwaway spike for SuperRunner step S0'
  iconPath           = 'assets/icon.png'
  versionName        = '0.0.1'
  versionCode        = '1'
  pluginID           = $id
  pluginKey          = $name
  jsMainPath         = 'index'
  'uses-permissions' = @('plugin.permission.FILE:READ', 'plugin.permission.FILE:WRITE')
}
[IO.File]::WriteAllText((Join-Path $app 'PluginConfig.json'), ($cfg | ConvertTo-Json), $utf8)

Write-Host ''
Write-Host "Done. Package $pkg, pluginKey $name, pluginID $id" -ForegroundColor Green
Write-Host 'Next: cd app; .\buildPlugin.ps1   (then README.md, step 3)' -ForegroundColor Green
