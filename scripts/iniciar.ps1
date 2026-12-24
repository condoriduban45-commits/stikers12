#Requires -Version 5.1
<#
.SYNOPSIS  Arranca backend (puerto 4000) y frontend (puerto 5173) en ventanas separadas.
.EXAMPLE   .\scripts\iniciar.ps1
.EXAMPLE   .\scripts\iniciar.ps1 -AbrirNavegador:$false
#>
[CmdletBinding()] param([bool]$AbrirNavegador = $true)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not (Test-Path 'backend\node_modules') -or -not (Test-Path 'frontend\node_modules')) {
    Write-Host 'Faltan dependencias. Ejecutando instalacion...' -ForegroundColor Yellow
    & "$PSScriptRoot\instalar.ps1"
}
foreach ($d in @('backend\.env','frontend\.env')) {
    if (-not (Test-Path $d)) { Copy-Item "$d.example" $d }
}

function Start-InWindow($title, $dir, $command) {
    $ps = "-NoExit -NoProfile -Command `"cd '$Root\$dir'; `$Host.UI.RawUI.WindowTitle = '$title'; $command`""
    Start-Process powershell.exe -ArgumentList $ps
}

Write-Host 'Arrancando backend (http://localhost:4000) ...' -ForegroundColor Cyan
Start-InWindow 'Sticker Pro - Backend (4000)' 'backend' 'npm.cmd start'
Start-Sleep -Seconds 2
Write-Host 'Arrancando frontend (http://localhost:5173) ...' -ForegroundColor Cyan
Start-InWindow 'Sticker Pro - Frontend (5173)' 'frontend' 'npm.cmd run dev'

# Esperar a que el backend responda
$ok = $false
foreach ($i in 1..20) {
    try {
        $h = Invoke-RestMethod 'http://localhost:4000/api/health' -TimeoutSec 2
        if ($h.ok) { $ok = $true; break }
    } catch { Start-Sleep -Seconds 1 }
}
if ($ok) { Write-Host 'Backend y FFmpeg OK.' -ForegroundColor Green }
else { Write-Host 'El backend aun no responde; revise la ventana "Backend".' -ForegroundColor Yellow }

if ($AbrirNavegador) { Start-Process 'http://localhost:5173' }
Write-Host 'Para detener: .\scripts\detener.ps1  (solo detiene los puertos 4000 y 5173).' -ForegroundColor Cyan
