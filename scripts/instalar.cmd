@echo off
REM Instala dependencias (Node, FFmpeg, npm) y crea los .env.
REM Uso: instalar.cmd [argumentos para el .ps1]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1" %*
if errorlevel 1 pause
