@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "modules\creator\scripts\windows.ps1" update
set "code=%errorlevel%"
pause
exit /b %code%
