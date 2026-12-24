#Requires -Version 5.1
<#
.SYNOPSIS  Diagnostico rapido del entorno y del proyecto.
.EXAMPLE   .\scripts\verificar.ps1
#>
[CmdletBinding()] param()
$Root = Split-Path -Parent $PSScriptRoot
function Check($name, $ok, $detail='') {
    $mark = if ($ok) { ' OK ' } else { ' XX ' }
    $color = if ($ok) { 'Green' } else { 'Red' }
    Write-Host "[$mark] $name $detail" -ForegroundColor $color
}
Write-Host "`n=== Sticker Pro - Diagnostico ===" -ForegroundColor Cyan
Check 'Node.js'     ($null -ne (Get-Command node -ErrorAction SilentlyContinue)) ((node --version) 2>$null)
Check 'npm'         ($null -ne (Get-Command npm.cmd -ErrorAction SilentlyContinue))  ((& npm.cmd --version) 2>$null)
$hasFfmpeg = ($null -ne (Get-Command ffmpeg -ErrorAction SilentlyContinue)) -or (Test-Path "$Root\backend\node_modules\ffmpeg-static\ffmpeg.exe")
Check 'FFmpeg'      $hasFfmpeg 'sistema o ffmpeg-static'
Check 'Git'         ($null -ne (Get-Command git -ErrorAction SilentlyContinue))
Check 'backend/.env'   (Test-Path "$Root\backend\.env")
Check 'frontend/.env'  (Test-Path "$Root\frontend\.env")
Check 'backend deps'   (Test-Path "$Root\backend\node_modules")
Check 'frontend deps' (Test-Path "$Root\frontend\node_modules")
Check 'frontend/dist' (Test-Path "$Root\frontend\dist\index.html")
Check 'Android'        (Test-Path "$Root\android\app\src\main\AndroidManifest.xml")
foreach ($p in 4000,5173) {
    $busy = $null -ne (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)
    $portMsg = if ($busy) { '(en uso: servidor activo)' } else { '(libre)' }
    Check "Puerto $p" (-not $busy) $portMsg
}
Write-Host ''
