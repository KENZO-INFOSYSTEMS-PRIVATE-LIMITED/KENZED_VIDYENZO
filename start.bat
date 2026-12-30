@echo off
cd /d "%~dp0"
call npm run build
if errorlevel 1 (
  echo Build failed. Run "npm install" once, then try again.
  pause
  exit /b 1
)
start "" http://127.0.0.1:4600
node dist/src/server.js
pause
