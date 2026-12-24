@echo off
REM Crea un ZIP de respaldo en backups\ sin node_modules ni dist.
REM Uso: backup.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backup.ps1" %*
if errorlevel 1 pause
