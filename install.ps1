# Omreel'i sabit bir yere kurar ya da günceller.
#   powershell -ExecutionPolicy Bypass -File install.ps1          # dist\Omreel.exe'yi kur
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Build   # önce paketle, sonra kur
param([switch]$Build)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$source = Join-Path $root "dist\Omreel.exe"
$installDir = Join-Path $env:LOCALAPPDATA "Programs\Omreel"
$target = Join-Path $installDir "Omreel.exe"
# Eski ad (Video İndirici) ile yapılmış kurulum: kaldırılır, ayarlar ve geçmiş korunur.
$oldDir = Join-Path $env:LOCALAPPDATA "Programs\VideoIndirici"
$oldExe = Join-Path $oldDir "VideoIndirici.exe"

if ($Build) {
    Write-Host "Paketleniyor..."
    Push-Location $root
    try {
        python -m PyInstaller --noconfirm GDriveIndirici.spec | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Paketleme başarısız (PyInstaller çıkış kodu $LASTEXITCODE)." }
    } finally { Pop-Location }
}

if (-not (Test-Path $source)) { throw "Paketlenmiş exe bulunamadı: $source  (-Build ile deneyin)" }

$running = Get-Process -Name "Omreel", "VideoIndirici" -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -eq $target -or $_.Path -eq $oldExe }
if ($running) {
    Write-Host "Omreel açık. Lütfen uygulamayı kapatıp yeniden deneyin." -ForegroundColor Yellow
    exit 1
}

New-Item -ItemType Directory -Path $installDir -Force | Out-Null
Copy-Item -Path $source -Destination $target -Force

# Başlat menüsü ve masaüstü kısayolları
$shell = New-Object -ComObject WScript.Shell
$links = @(
    (Join-Path ([Environment]::GetFolderPath("Programs")) "Omreel.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Omreel.lnk")
)
foreach ($old in @(
    (Join-Path ([Environment]::GetFolderPath("Programs")) "Video İndirici.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Video İndirici.lnk")
)) { if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force } }
if (Test-Path -LiteralPath $oldExe) { Remove-Item -LiteralPath $oldExe -Force }
if ((Test-Path -LiteralPath $oldDir) -and -not (Get-ChildItem -LiteralPath $oldDir -Force)) { Remove-Item -LiteralPath $oldDir -Force }
foreach ($link in $links) {
    $shortcut = $shell.CreateShortcut($link)
    $shortcut.TargetPath = $target
    $shortcut.WorkingDirectory = $installDir
    $shortcut.IconLocation = "$target,0"
    $shortcut.Description = "Omreel: tarayıcıdaki videoyu bilgisayara ya da Google Drive'a indir"
    $shortcut.Save()
}

# Eklentinin uygulamayı açabilmesi için videoindirici:// protokolü
$protocolRoot = "HKCU:\Software\Classes\videoindirici"
$commandRoot = Join-Path $protocolRoot "shell\open\command"
New-Item -Path $commandRoot -Force | Out-Null
Set-ItemProperty -Path $protocolRoot -Name "(default)" -Value "URL:Omreel Protocol"
Set-ItemProperty -Path $protocolRoot -Name "URL Protocol" -Value ""
Set-ItemProperty -Path $commandRoot -Name "(default)" -Value "`"$target`" `"%1`""

Write-Host "Kuruldu: $target" -ForegroundColor Green
Write-Host "Kısayollar: Başlat menüsü ve masaüstü · Protokol: videoindirici://"
