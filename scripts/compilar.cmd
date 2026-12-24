@echo off
REM Recompila backend y frontend (vite build).
REM Uso: compilar.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0compilar.ps1" %*
if errorlevel 1 pause
