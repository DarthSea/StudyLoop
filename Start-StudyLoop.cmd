@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js before starting StudyLoop. See README.md.
  pause
  exit /b 1
)
if not defined STUDYLOOP_PORT set "STUDYLOOP_PORT=4173"
start "" "http://127.0.0.1:%STUDYLOOP_PORT%/"
node serve.mjs
pause

