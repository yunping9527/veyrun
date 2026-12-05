$ErrorActionPreference = 'Stop'
$base = 'https://github.com/yunping9527/veyrun/releases/download/v0.3.0-windows-preview.1'
$folder = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads\Veyrun-Windows'
New-Item -ItemType Directory -Path $folder -Force | Out-Null
$manifestFile = Join-Path $folder 'windows-download.json'
Invoke-WebRequest "$base/windows-download.json" -OutFile $manifestFile -UseBasicParsing
if ((Get-FileHash $manifestFile -Algorithm SHA256).Hash -ne '__MANIFEST_SHA256__') { throw 'Download manifest checksum mismatch' }
$manifest = Get-Content $manifestFile -Raw | ConvertFrom-Json
if ($manifest.format -ne 'veyrun-windows-download-v1' -or $manifest.filename -notmatch '^Veyrun-[A-Za-z0-9._-]+\.exe$' -or $manifest.sha256 -notmatch '^[a-f0-9]{64}$') { throw 'Invalid download manifest' }
Write-Host 'Experimental Windows x64 build. Automated CI checks only; not tested on a physical Windows PC.'
$paths = @()
foreach ($part in $manifest.parts) {
    if ($part.filename -notmatch '^Veyrun-[A-Za-z0-9._-]+\.exe\.part[0-9]{2,3}$' -or $part.sha256 -notmatch '^[a-f0-9]{64}$' -or $part.bytes -lt 1 -or $part.bytes -gt 134217728) { throw 'Invalid part' }
    $file = Join-Path $folder $part.filename
    $valid = (Test-Path $file) -and ((Get-Item $file).Length -eq $part.bytes) -and ((Get-FileHash $file -Algorithm SHA256).Hash -eq $part.sha256)
    if (!$valid) {
        Write-Host "Downloading $($part.filename)"
        $temp = "$file.partial"
        Invoke-WebRequest "$base/$($part.filename)" -OutFile $temp -UseBasicParsing
        if ((Get-Item $temp).Length -ne $part.bytes -or (Get-FileHash $temp -Algorithm SHA256).Hash -ne $part.sha256) { throw 'Download checksum mismatch; run again to retry.' }
        Move-Item $temp $file -Force
    }
    $paths += $file
}
$installer = Join-Path $folder $manifest.filename
if (Test-Path $installer) {
    if ((Get-FileHash $installer -Algorithm SHA256).Hash -ne $manifest.sha256) { throw 'A different installer exists; move it before retrying.' }
} else {
    $temp = "$installer.partial"
    $output = [IO.File]::Create($temp)
    try { foreach ($file in $paths) { $inputFile = [IO.File]::OpenRead($file); try { $inputFile.CopyTo($output) } finally { $inputFile.Dispose() } } } finally { $output.Dispose() }
    if ((Get-Item $temp).Length -ne $manifest.bytes -or (Get-FileHash $temp -Algorithm SHA256).Hash -ne $manifest.sha256) { throw 'Installer checksum mismatch' }
    Move-Item $temp $installer
}
Write-Host 'Verified. Starting the installer. This preview is not code-signed; Windows may show a SmartScreen notice.'
Start-Process -FilePath $installer
