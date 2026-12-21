@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0launch-chrome.ps1" %*
if errorlevel 1 (
  echo.
  echo Chrome startup failed. See the error above.
  pause
  exit /b 1
)
endlocal
