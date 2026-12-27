param(
  [string]$Serial = "863c19aa",
  [int]$Port = 3000,
  [string]$AdbPath = "C:\Users\Afrith\AppData\Local\Android\Sdk\platform-tools\adb.exe"
)

$ErrorActionPreference = "Stop"
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$capConfigPath = Join-Path $repoRoot "capacitor.config.json"
$manifestPath = Join-Path $repoRoot "android\app\src\main\AndroidManifest.xml"

$originalCapConfig = Get-Content -Raw -Path $capConfigPath -Encoding UTF8
$originalManifest = Get-Content -Raw -Path $manifestPath -Encoding UTF8

try {
  Write-Host "Configuring ADB reverse tcp:$Port tcp:$Port on $Serial..."
  & $AdbPath -s $Serial reverse "tcp:$Port" "tcp:$Port"
  if ($LASTEXITCODE -ne 0) { throw "adb reverse failed" }

  $configObj = $originalCapConfig | ConvertFrom-Json
  $configObj.server = [PSCustomObject]@{
    url = "http://127.0.0.1:$Port"
    cleartext = $true
  }
  $devJson = $configObj | ConvertTo-Json -Depth 10
  [System.IO.File]::WriteAllText($capConfigPath, $devJson, (New-Object System.Text.UTF8Encoding($false)))

  Write-Host "Syncing temporary Capacitor Live Reload config..."
  Push-Location $repoRoot
  try {
    npx cap copy android
    if ($LASTEXITCODE -ne 0) { throw "npx cap copy android failed" }
  } finally {
    Pop-Location
  }

  Write-Host "Building signed dev Live Reload APK (preserving release signing key)..."
  Push-Location (Join-Path $repoRoot "android")
  try {
    .\gradlew.bat assembleRelease --no-daemon
    if ($LASTEXITCODE -ne 0) { throw "Gradle assembleRelease failed" }
  } finally {
    Pop-Location
  }

  $apkPath = Join-Path $repoRoot "android\app\build\outputs\apk\release\app-release.apk"
  Write-Host "Installing in-place on $Serial (preserving app data & login session)..."
  & $AdbPath -s $Serial install -r $apkPath
  if ($LASTEXITCODE -ne 0) { throw "adb install -r failed" }

  Write-Host "Launching LensChoose on $Serial..."
  & $AdbPath -s $Serial shell monkey -p com.lenschoose.app -c android.intent.category.LAUNCHER 1 | Out-Null
  Write-Host "Capacitor Live Reload is active against http://127.0.0.1:$Port"
}
finally {
  Write-Host "Restoring clean production capacitor.config.json and AndroidManifest.xml..."
  [System.IO.File]::WriteAllText($capConfigPath, $originalCapConfig, (New-Object System.Text.UTF8Encoding($false)))
  [System.IO.File]::WriteAllText($manifestPath, $originalManifest, (New-Object System.Text.UTF8Encoding($false)))
}
