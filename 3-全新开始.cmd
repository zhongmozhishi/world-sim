@echo off
chcp 65001 >nul
title WorldSim Classroom - New World
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\classroom\bootstrap.ps1" -Mode Fresh
set "SIM_RC=%ERRORLEVEL%"
echo.
if not "%SIM_RC%"=="0" echo [Startup failed] Read the message above, fix it, then run this file again.
echo The server has stopped. Press any key to close this window...
pause >nul
exit /b %SIM_RC%
