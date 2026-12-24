@echo off
REM Arranca backend (4000) y frontend (5173) y abre el navegador.
REM Uso: iniciar.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar.ps1" %*
if errorlevel 1 pause
