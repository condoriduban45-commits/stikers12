@echo off
REM Diagnostico del entorno y del proyecto.
REM Uso: verificar.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0verificar.ps1" %*
if errorlevel 1 pause
