param(
  [Parameter(Mandatory=$true)][string]$PdfPathB64,
  [Parameter(Mandatory=$true)][string]$OutPngB64,
  [int]$PageIndex = 0,
  [int]$MaxDim = 1800
)

$ErrorActionPreference = 'Stop'
$PdfPath = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($PdfPathB64))
$OutPng = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($OutPngB64))

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]

function Await-Op($op, $resultType) {
  $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
  $task.Wait()
  return $task.Result
}

function Await-Act($act) {
  $task = $asTaskAction.Invoke($null, @($act))
  $task.Wait()
}

$absPdf = (Resolve-Path -LiteralPath $PdfPath).Path
$file = Await-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($absPdf)) ([Windows.Storage.StorageFile])
$doc = Await-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])

$count = [int]$doc.PageCount
if ($count -lt 1) { throw 'File PDF khong co trang nao.' }
if ($PageIndex -lt 0) { $PageIndex = 0 }
if ($PageIndex -ge $count) { $PageIndex = $count - 1 }

$page = $doc.GetPage([uint32]$PageIndex)
try {
  $w = [double]$page.Size.Width
  $h = [double]$page.Size.Height
  $maxSide = [Math]::Max($w, $h)
  if ($maxSide -lt 1.0) { $maxSide = 1.0 }
  $scale = [Math]::Max($MaxDim / $maxSide, 1.0)

  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = [uint32][Math]::Max([Math]::Round($w * $scale), 1)
  $opts.DestinationHeight = [uint32][Math]::Max([Math]::Round($h * $scale), 1)

  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  try {
    Await-Act ($page.RenderToStreamAsync($stream, $opts))
    $stream.Seek(0)
    $size = [uint32]$stream.Size
    $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
    $null = Await-Op ($reader.LoadAsync($size)) ([uint32])
    $bytes = New-Object byte[] $size
    $reader.ReadBytes($bytes)
    [System.IO.File]::WriteAllBytes($OutPng, $bytes)
  } finally {
    $stream.Dispose()
  }

  # Report page count, rendered pixel size, and original PDF width/height in millimeters (1 pt = 25.4/72 mm).
  $pdfWmm = [Math]::Round($w * 25.4 / 72.0, 2)
  $pdfHmm = [Math]::Round($h * 25.4 / 72.0, 2)
  Write-Output ("OK|{0}|{1}|{2}|{3}|{4}|{5}" -f $count, $PageIndex, $opts.DestinationWidth, $opts.DestinationHeight, $pdfWmm, $pdfHmm)
} finally {
  $page.Dispose()
}
