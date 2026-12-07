# One-time: creates the public GitHub repo "cablebox", points the app's updater at it, and publishes v1.0.
$ErrorActionPreference = "Continue"
$env:Path = "C:\Program Files\GitHub CLI;" + $env:Path
Set-Location $PSScriptRoot

$user = gh api user --jq .login
if (-not $user) { throw "Not signed in to GitHub. Run: gh auth login" }
gh auth setup-git

# the updater + Downloader link use this fixed address, which always points to the newest release
$url = "https://github.com/$user/cablebox/releases/latest/download/"
$gp = "android\gradle.properties"
$lines = @(Get-Content $gp | Where-Object { $_ -notmatch "^updateUrl=" }) + "updateUrl=$url"
$lines | Set-Content $gp -Encoding ascii

git add -A
git commit -q -m "CableBox 1.0" 2>$null
gh repo create cablebox --public --description "2010s cable/satellite box emulator for Fire TV" --source . --remote origin --push
if ($LASTEXITCODE -ne 0) { throw "repo create failed" }

& .\release.ps1 -NoBump -BuildOnly
gh release create v1.0 dist\CableBox.apk dist\version.json --title "CableBox 1.0" --notes "First release" --latest

Write-Host ""
Write-Host "Published! Downloader link:" -ForegroundColor Green
Write-Host "${url}CableBox.apk"
