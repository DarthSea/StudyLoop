@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js before starting StudyLoop. See README.md.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo Run npm ci and npm run build before starting StudyLoop.
  pause
  exit /b 1
)
if not defined STUDYLOOP_PORT set "STUDYLOOP_PORT=4173"
start "" "http://127.0.0.1:%STUDYLOOP_PORT%/"
node serve.mjs
pause
