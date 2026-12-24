@echo off
setlocal
cd /d "%~dp0"
node -e "const [m,n]=process.versions.node.split('.').map(Number); process.exit(m>=24||(m===22 && n>=18)?0:1)" 2>nul
if errorlevel 1 (
 echo Install Node.js 24 LTS from https://nodejs.org/ and reopen Start.cmd
 goto fail
)
if not exist "node_modules\.installed-2.1.0" (
 call npm ci --include=optional --no-audit --no-fund
 if errorlevel 1 goto fail
 node -e "require.resolve('kokoro-js'); require.resolve('@huggingface/transformers')"
 if errorlevel 1 goto fail
 echo OK>node_modules\.installed-2.1.0
)
node scripts/preflight.mjs
if errorlevel 1 goto fail
if not exist web\dist\.built-2.3.0 (
 call npm run build
 if errorlevel 1 goto fail
 if not exist web\dist\index.html goto fail
 echo OK>web\dist\.built-2.3.0
)
if not defined PORT set PORT=4600
start "" /b powershell.exe -NoProfile -Command "Start-Sleep -Seconds 3; Start-Process ('http://localhost:' + $env:PORT)"
call npm start
if errorlevel 1 goto fail
exit /b 0
:fail
echo Startup stopped. Check the message above.
pause
exit /b 1
