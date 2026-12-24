#Requires -Version 5.1
<#
.SYNOPSIS  Instala dependencias del proyecto (Node, FFmpeg, npm).
.DESCRIPTION
  Verifica Node.js >= 18, instala FFmpeg con winget si falta (o usa
  ffmpeg-static, incluido al instalar el backend) e instala las
  dependencias de backend/ y frontend/. Crea backend/.env y frontend/.env
  desde los .env.example solo si no existen. No borra ni modifica código.
.EXAMPLE   .\scripts\instalar.ps1
#>
[CmdletBinding()] param()
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
function Ok($m){ Write-Host "  OK  $m" -ForegroundColor Green }
function Warn($m){ Write-Host "  !!  $m" -ForegroundColor Yellow }
function Fail($m){ Write-Host "  XX  $m" -ForegroundColor Red; throw $m }

Write-Host "`n=== Sticker Pro - Instalacion ===" -ForegroundColor Cyan

# --- Node.js ---
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail 'Node.js no encontrado. Instale Node.js LTS 18+ (https://nodejs.org) y reintente.' }
$ver = [version]((node --version) -replace '^v','')
if ($ver -lt [version]'18.0.0') { Fail "Node.js $ver es demasiado antiguo; se requiere 18 o superior." }
Ok "Node.js $($ver)"

$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { Fail 'npm.cmd no encontrado (debe venir con Node.js).' }
Ok "npm $(& npm.cmd --version)"

# --- Git (opcional) ---
if (Get-Command git -ErrorAction SilentlyContinue) { Ok "Git $(git --version)" }
else { Warn 'Git no encontrado (opcional, solo para control de versiones).' }

# --- FFmpeg ---
if (Get-Command ffmpeg -ErrorAction SilentlyContinue) { Ok "FFmpeg del sistema: $((ffmpeg -version | Select-Object -First 1))" }
elseif (Get-Command winget -ErrorAction SilentlyContinue) {
    Warn 'FFmpeg no encontrado; instalandolo con winget...'
    winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
    if (Get-Command ffmpeg -ErrorAction SilentlyContinue) { Ok 'FFmpeg instalado' }
    else { Warn 'FFmpeg no quedo en el PATH. El backend usara ffmpeg-static (descargado con npm).' }
}
else { Warn 'FFmpeg no encontrado ni winget. El backend usara ffmpeg-static (descargado con npm).' }

# --- Archivos .env ---
foreach ($pair in @(@('backend','.env'), @('frontend','.env'))) {
    $dir, $name = $pair
    $target = Join-Path $Root "$dir\$name"
    if (-not (Test-Path $target)) {
        Copy-Item (Join-Path $Root "$dir\$name.example") $target
        Ok "Creado $dir\$name desde $name.example"
    } else { Warn "$dir\$name ya existe; no se sobrescribe." }
}

# --- Dependencias npm ---
foreach ($dir in 'backend','frontend') {
    Write-Host "`n-> npm install en $dir\ ..." -ForegroundColor Cyan
    Push-Location (Join-Path $Root $dir)
    try { & npm.cmd install --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { Fail "npm install fallo en $dir" } }
    finally { Pop-Location }
    Ok "$dir listo"
}
New-Item -ItemType Directory -Force -Path (Join-Path $Root 'backend\uploads'), (Join-Path $Root 'backend\outputs') | Out-Null

Write-Host "`nInstalacion completa. Para arrancar: .\scripts\iniciar.ps1  (o start.cmd)" -ForegroundColor Cyan
