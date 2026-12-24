#Requires -Version 5.1
<#
.SYNOPSIS  Detiene SOLO los procesos que escuchan en los puertos 4000 y 5173.
.DESCRIPTION
  Nunca hace "Stop-Process -Name node" global: eso mataria otros proyectos.
  Usa Get-NetTCPConnection para localizar los PID y cierra solo esos.
.EXAMPLE   .\scripts\detener.ps1
#>
[CmdletBinding()] param([int[]]$Puertos = @(4000, 5173))
$ErrorActionPreference = 'Continue'
$stopped = @()
foreach ($port in $Puertos) {
    try {
        $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop
        foreach ($c in $conns) {
            $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
            if ($proc) {
                Write-Host "Deteniendo PID $($proc.Id) ($($proc.ProcessName)) en el puerto $port..." -ForegroundColor Yellow
                Stop-Process -Id $proc.Id -Force
                $stopped += $proc.Id
            }
        }
    } catch { Write-Host "Puerto $port: sin proceso en escucha." }
}
if ($stopped) { Write-Host "Procesos detenidos: $($stopped -join ', ')" -ForegroundColor Green }
else { Write-Host 'Nada que detener en esos puertos.' -ForegroundColor Cyan }
