@echo off
chcp 65001 >nul
title WorldSim Classroom - Check Node.js
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\classroom\bootstrap.ps1" -Mode Check
set "SIM_RC=%ERRORLEVEL%"
echo.
if not "%SIM_RC%"=="0" echo [Self-check failed] Read the message above, fix it, then run this file again.
echo Press any key to close this window...
pause >nul
exit /b %SIM_RC%
