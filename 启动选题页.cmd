@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "modules\creator\scripts\windows.ps1" start
set "code=%errorlevel%"
if not "%code%"=="0" pause
exit /b %code%
