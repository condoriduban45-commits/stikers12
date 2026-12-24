#Requires -Version 5.1
<#
.SYNOPSIS  Crea un ZIP de respaldo en backups\ con fecha, excluyendo node_modules,
           dist, uploads y outputs (se regeneran con npm install / la app).
.EXAMPLE   .\scripts\backup.ps1
#>
[CmdletBinding()] param()
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
$dest = Join-Path $Root "backups\sticker-pro_$stamp.zip"
$stage = Join-Path $env:TEMP "sticker-pro-backup-$stamp"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
$exclude = @('node_modules','dist','uploads','outputs','.git')
Get-ChildItem -Path $Root -Recurse -Force | Where-Object {
    $_.FullName -notmatch '\\(node_modules|dist|uploads|outputs|\.git)\\'
} | ForEach-Object {
    $rel = $_.FullName.Substring($Root.Length).TrimStart('\')
    if ($_.PSIsContainer) { New-Item -ItemType Directory -Force -Path (Join-Path $stage $rel) | Out-Null }
    else { $t = Join-Path $stage $rel; New-Item -ItemType Directory -Force -Path (Split-Path $t) | Out-Null; Copy-Item $_.FullName $t -Force }
}
Compress-Archive -Path "$stage\*" -DestinationPath $dest -Force
Remove-Item $stage -Recurse -Force
Write-Host "Respaldo creado: $dest" -ForegroundColor Green
