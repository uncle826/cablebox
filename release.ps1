# Builds a new CableBox version and publishes it to GitHub Releases.
# Every Fire TV running CableBox will show "Update available" the next time it opens the app.
#
#   .\release.ps1 -Notes "Added new channels"
#   .\release.ps1 -NoBump      (rebuild/publish the current version number)
param(
    [string]$Notes = "",
    [switch]$NoBump,
    [switch]$BuildOnly
)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$android = Join-Path $root "android"

# ---- tools
$env:Path = "C:\Program Files\GitHub CLI;" + $env:Path
$env:JAVA_HOME = (Get-ChildItem "C:\Program Files\Microsoft\jdk-17*", "$env:LOCALAPPDATA\jdk17\jdk-17*" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$gradle = (Get-ChildItem "$env:LOCALAPPDATA\gradle-dist\gradle-*\bin\gradle.bat" | Select-Object -First 1).FullName
if (-not $env:JAVA_HOME -or -not $gradle) { throw "Java 17 or Gradle not found." }

# ---- version bump
$vp = Join-Path $android "version.properties"
$props = @{}
Get-Content $vp | Where-Object { $_ -match "^\s*(\w+)=(.*)$" } | ForEach-Object { $props[$Matches[1]] = $Matches[2].Trim() }
$code = [int]$props.versionCode
if (-not $NoBump) {
    $code++
    $props.versionName = "1.$($code - 1)"
    "# Bumped automatically by release.ps1`nversionCode=$code`nversionName=$($props.versionName)`n" | Set-Content $vp -Encoding ascii
}
$name = $props.versionName
Write-Host "Building CableBox $name (code $code)..." -ForegroundColor Cyan

# ---- build
$ErrorActionPreference = "Continue"   # gradle writes harmless notes to stderr
& $gradle -p $android assembleRelease --console=plain -q 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -notmatch "deprecated API|Recompile with" }
$ok = $LASTEXITCODE -eq 0
$ErrorActionPreference = "Stop"
if (-not $ok) { throw "Build failed" }
$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force $dist | Out-Null
Copy-Item (Join-Path $android "app\build\outputs\apk\release\app-release.apk") (Join-Path $dist "CableBox.apk") -Force

$updateUrl = ((Get-Content (Join-Path $android "gradle.properties")) -match "^updateUrl=") -replace "^updateUrl=", ""
[ordered]@{ versionCode = $code; versionName = $name; notes = $Notes; apk = "$($updateUrl)CableBox.apk" } |
    ConvertTo-Json | Set-Content (Join-Path $dist "version.json") -Encoding ascii
Write-Host "Built dist\CableBox.apk" -ForegroundColor Green
if ($BuildOnly) { return }

# ---- publish
$ErrorActionPreference = "Continue"   # git prints normal progress on stderr
Push-Location $root
try {
    git add -A
    git commit -m "CableBox $name" | Out-Null
    git push
    $relNotes = if ($Notes) { $Notes } else { "CableBox $name" }
    gh release create "v$name" (Join-Path $dist "CableBox.apk") (Join-Path $dist "version.json") --title "CableBox $name" --notes $relNotes --latest
    Write-Host "Published v$name. Fire TVs will offer the update next time CableBox opens." -ForegroundColor Green
} finally { Pop-Location }
