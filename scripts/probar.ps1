#Requires -Version 5.1
<#
.SYNOPSIS  Ejecuta las pruebas del backend y verifica la compilacion del frontend.
.EXAMPLE   .\scripts\probar.ps1
#>
[CmdletBinding()] param()
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Write-Host "`n=== Pruebas backend ===" -ForegroundColor Cyan
Push-Location (Join-Path $Root 'backend')
try {
    if (-not (Test-Path 'node_modules')) { & npm.cmd install --no-audit --no-fund }
    & npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw 'Las pruebas del backend fallaron' }
    Write-Host '  OK  Pruebas backend superadas' -ForegroundColor Green
} finally { Pop-Location }
Write-Host "`n=== Build frontend (verificacion) ===" -ForegroundColor Cyan
Push-Location (Join-Path $Root 'frontend')
try {
    if (-not (Test-Path 'node_modules')) { & npm.cmd install --no-audit --no-fund }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'vite build fallo' }
    Write-Host '  OK  Frontend compila' -ForegroundColor Green
} finally { Pop-Location }
Write-Host "`nTodas las verificaciones pasaron." -ForegroundColor Cyan
