@echo off
REM Limpia uploads/outputs (con -Todo, tambien node_modules y dist).
REM Uso: limpiar.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0limpiar.ps1" %*
if errorlevel 1 pause
