# Video İndirici'yi sabit bir yere kurar ya da günceller.
#   powershell -ExecutionPolicy Bypass -File install.ps1          # dist\VideoIndirici.exe'yi kur
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Build   # önce paketle, sonra kur
param([switch]$Build)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$source = Join-Path $root "dist\VideoIndirici.exe"
$installDir = Join-Path $env:LOCALAPPDATA "Programs\VideoIndirici"
$target = Join-Path $installDir "VideoIndirici.exe"

if ($Build) {
    Write-Host "Paketleniyor..."
    Push-Location $root
    try {
        python -m PyInstaller --noconfirm GDriveIndirici.spec | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Paketleme başarısız (PyInstaller çıkış kodu $LASTEXITCODE)." }
    } finally { Pop-Location }
}

if (-not (Test-Path $source)) { throw "Paketlenmiş exe bulunamadı: $source  (-Build ile deneyin)" }

$running = Get-Process -Name "VideoIndirici" -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -eq $target }
if ($running) {
    Write-Host "Video İndirici açık. Lütfen uygulamayı kapatıp yeniden deneyin." -ForegroundColor Yellow
    exit 1
}

New-Item -ItemType Directory -Path $installDir -Force | Out-Null
Copy-Item -Path $source -Destination $target -Force

# Başlat menüsü ve masaüstü kısayolları
$shell = New-Object -ComObject WScript.Shell
$links = @(
    (Join-Path ([Environment]::GetFolderPath("Programs")) "Video İndirici.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Video İndirici.lnk")
)
foreach ($link in $links) {
    $shortcut = $shell.CreateShortcut($link)
    $shortcut.TargetPath = $target
    $shortcut.WorkingDirectory = $installDir
    $shortcut.IconLocation = "$target,0"
    $shortcut.Description = "Tarayıcıdaki videoyu bilgisayara ya da Google Drive'a indir"
    $shortcut.Save()
}

# Eklentinin uygulamayı açabilmesi için videoindirici:// protokolü
$protocolRoot = "HKCU:\Software\Classes\videoindirici"
$commandRoot = Join-Path $protocolRoot "shell\open\command"
New-Item -Path $commandRoot -Force | Out-Null
Set-ItemProperty -Path $protocolRoot -Name "(default)" -Value "URL:Video Indirici Protocol"
Set-ItemProperty -Path $protocolRoot -Name "URL Protocol" -Value ""
Set-ItemProperty -Path $commandRoot -Name "(default)" -Value "`"$target`" `"%1`""

Write-Host "Kuruldu: $target" -ForegroundColor Green
Write-Host "Kısayollar: Başlat menüsü ve masaüstü · Protokol: videoindirici://"
