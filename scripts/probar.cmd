@echo off
REM Ejecuta las 35 pruebas del backend y verifica el build del frontend.
REM Uso: probar.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0probar.ps1" %*
if errorlevel 1 pause
