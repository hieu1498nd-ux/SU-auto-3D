$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$rbzPath = Join-Path $root 'su_auto3d_vn.rbz'
if (Test-Path $rbzPath) { Remove-Item $rbzPath -Force }

$files = @(
  'su_auto3d_vn.rb',
  'su_auto3d_vn/main.rb',
  'su_auto3d_vn/scanner.rb',
  'su_auto3d_vn/builder.rb',
  'su_auto3d_vn/raster_loader.rb',
  'su_auto3d_vn/scripts/render_pdf.ps1',
  'su_auto3d_vn/icons/icon.svg',
  'su_auto3d_vn/ui/dialog.html',
  'su_auto3d_vn/ui/dialog.css',
  'su_auto3d_vn/ui/dialog.js',
  'su_auto3d_vn/ui/vectorizer.js'
)

$zip = [System.IO.Compression.ZipFile]::Open($rbzPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($rel in $files) {
    $src = Join-Path $root ($rel -replace '/', '\')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
      $zip,
      $src,
      $rel,
      [System.IO.Compression.CompressionLevel]::Optimal
    ) | Out-Null
  }
} finally {
  $zip.Dispose()
}

Write-Output "PACKAGED: $rbzPath"
