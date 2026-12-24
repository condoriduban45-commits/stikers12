#Requires -Version 5.1
<#
.SYNOPSIS  Recompila backend y frontend y verifica que no haya errores de sintaxis.
.DESCRIPTION
  Backend: node --check de los archivos principales (Node puro, sin build).
  Frontend: vite build -> frontend/dist/. No compila el APK: eso se hace en
  Antigravity / Android Studio (ver PREPARACION_DESPLIEGUE.md).
.EXAMPLE   .\scripts\compilar.ps1
#>
[CmdletBinding()] param()
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "`n=== Compilar backend ===" -ForegroundColor Cyan
Push-Location (Join-Path $Root 'backend')
try {
    if (-not (Test-Path 'node_modules')) { & npm.cmd install --no-audit --no-fund }
    node --check server.js; node --check src/services/ffmpegService.js
    node --check src/services/jobService.js; node --check src/utils/presets.js
    if ($LASTEXITCODE -ne 0) { throw 'Sintaxis incorrecta en el backend' }
    Write-Host '  OK  Backend sin errores de sintaxis' -ForegroundColor Green
} finally { Pop-Location }

Write-Host "`n=== Compilar frontend ===" -ForegroundColor Cyan
Push-Location (Join-Path $Root 'frontend')
try {
    if (-not (Test-Path 'node_modules')) { & npm.cmd install --no-audit --no-fund }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'vite build fallo' }
    if (-not (Test-Path 'dist\index.html')) { throw 'No se genero dist/index.html' }
    Write-Host '  OK  Frontend compilado en frontend\dist\' -ForegroundColor Green
} finally { Pop-Location }

Write-Host "`nCompilacion completada. El APK Android sigue pendiente de Antigravity." -ForegroundColor Cyan
