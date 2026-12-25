param(
    [string]$ReleaseNotes = "Added secure in-app APK updater with SHA-256 and signing certificate verification, plus responsive Android safe-area improvements."
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$GradleFile = Join-Path $RootDir "android\app\build.gradle"
$GradleText = Get-Content -Raw $GradleFile

if ($GradleText -match 'versionCode\s+(\d+)') {
    $VersionCode = [int]$Matches[1]
} else {
    throw "Could not find versionCode in $GradleFile"
}

if ($GradleText -match 'versionName\s+"([^"]+)"') {
    $VersionName = $Matches[1]
} else {
    throw "Could not find versionName in $GradleFile"
}

Write-Host "Building LensChoose v$VersionName (versionCode $VersionCode)..." -ForegroundColor Cyan

if (Test-Path "C:\Program Files\Android\Android Studio\jbr") {
    $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
}
if (-not $env:ANDROID_HOME -and (Test-Path "$env:LOCALAPPDATA\Android\Sdk")) {
    $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
}

Push-Location $RootDir
try {
    npm run lint
    if ($LASTEXITCODE -ne 0) { throw "TypeScript lint failed." }

    $env:CAPACITOR_BUILD = "true"
    npm run cap:sync
    if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed." }

    Push-Location (Join-Path $RootDir "android")
    try {
        .\gradlew.bat assembleRelease
        if ($LASTEXITCODE -ne 0) { throw "Gradle assembleRelease failed." }
    } finally {
        Pop-Location
    }

    $BuiltApk = Join-Path $RootDir "android\app\build\outputs\apk\release\app-release.apk"
    $RootApk = Join-Path $RootDir "LensChoose.apk"
    $ReleaseDir = Join-Path $RootDir "dist-release"
    New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null

    $ReleaseApkName = "LensChoose-v$VersionName.apk"
    $ReleaseApkPath = Join-Path $ReleaseDir $ReleaseApkName

    Copy-Item $BuiltApk $RootApk -Force
    Copy-Item $BuiltApk $ReleaseApkPath -Force

    $Sha256 = (Get-FileHash $ReleaseApkPath -Algorithm SHA256).Hash.ToLowerInvariant()

    $VersionJson = [ordered]@{
        versionCode  = $VersionCode
        versionName  = $VersionName
        apkUrl       = "https://github.com/dev-afrith/lenschoose-releases/releases/latest/download/$ReleaseApkName"
        sha256       = $Sha256
        releaseNotes = $ReleaseNotes
    } | ConvertTo-Json -Depth 3

    $VersionJsonPath = Join-Path $ReleaseDir "version.json"
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($VersionJsonPath, $VersionJson, $Utf8NoBom)

    Write-Host ""
    Write-Host "Release artifacts ready in: $ReleaseDir" -ForegroundColor Green
    Write-Host "  - $ReleaseApkPath"
    Write-Host "  - $VersionJsonPath"
    Write-Host "  - SHA-256: $Sha256"
    Write-Host ""
    Write-Host "Next: Upload ONLY $ReleaseApkName and version.json to GitHub Releases:" -ForegroundColor Yellow
    Write-Host "  https://github.com/dev-afrith/lenschoose-releases/releases/new?tag=v$VersionName"
} finally {
    Pop-Location
}
