@echo off
setlocal
cd /d "%~dp0"
echo Close Master Control before continuing. This private backup includes keys, tokens and media.
pause
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; $p=Join-Path $env:LOCALAPPDATA ('FactForge-Backups\'+(Get-Date -Format yyyyMMdd-HHmmss)); New-Item -ItemType Directory -Path $p | Out-Null; Copy-Item -LiteralPath '.\data' -Recurse -Destination $p; Write-Host $p"
pause
