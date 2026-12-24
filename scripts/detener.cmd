@echo off
REM Detiene SOLO los procesos en los puertos 4000 y 5173.
REM Uso: detener.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0detener.ps1" %*
if errorlevel 1 pause
