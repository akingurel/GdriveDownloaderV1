$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$exePath = Join-Path $root "dist\VideoIndirici.exe"

if (-not (Test-Path $exePath)) {
    throw "VideoIndirici.exe bulunamadi: $exePath"
}

$protocolRoot = "HKCU:\Software\Classes\videoindirici"
$commandRoot = Join-Path $protocolRoot "shell\open\command"

New-Item -Path $protocolRoot -Force | Out-Null
New-ItemProperty -Path $protocolRoot -Name "(default)" -Value "URL:Video Indirici Protocol" -PropertyType String -Force | Out-Null
New-ItemProperty -Path $protocolRoot -Name "URL Protocol" -Value "" -PropertyType String -Force | Out-Null

New-Item -Path $commandRoot -Force | Out-Null
New-ItemProperty -Path $commandRoot -Name "(default)" -Value "`"$exePath`" `"%1`"" -PropertyType String -Force | Out-Null

Write-Host "videoindirici:// protokolu kaydedildi."
Write-Host $exePath
