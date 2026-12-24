#Requires -Version 5.1
<#
.SYNOPSIS  Limpia salidas generadas (uploads/outputs) y, con -Todo, node_modules y dist.
.DESCRIPTION  Pide confirmacion. Nunca borra codigo, scripts ni documentacion.
.EXAMPLE   .\scripts\limpiar.ps1
.EXAMPLE   .\scripts\limpiar.ps1 -Todo
#>
[CmdletBinding()] param([switch]$Todo)
$Root = Split-Path -Parent $PSScriptRoot
$targets = @("$Root\backend\uploads", "$Root\backend\outputs")
if ($Todo) { $targets += @("$Root\backend\node_modules", "$Root\frontend\node_modules", "$Root\frontend\dist") }
Write-Host "Se eliminaran:`n  $($targets -join "`n  ")" -ForegroundColor Yellow
if (-not (Read-Host 'Escriba SI para confirmar')) { Write-Host 'Cancelado.'; exit 0 }
foreach ($t in $targets) { if (Test-Path $t) { Remove-Item $t -Recurse -Force; Write-Host "Eliminado: $t" } }
Write-Host 'Limpieza terminada.' -ForegroundColor Green
