@echo off
cd /d "%~dp0"
".data\runtime\node_modules\node-win-x64\bin\node.exe" modules\creator\scripts\local.ts
if errorlevel 1 pause
