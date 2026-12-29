# No networking or downloads. Accept a single fixed local page, or stdin in the preview.
param([Parameter(Mandatory=$true)][ValidateSet('zh-Hans-CN','en-US')] [string]$Language, [switch]$FromPackage)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
$asTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation'+[char]96+'1'
} | Select-Object -First 1
function Wait-ScanOperation($operation,[type]$resultType){
  $task=$asTask.MakeGenericMethod($resultType).Invoke($null,@($operation))
  $task.GetAwaiter().GetResult()
}
$installed=[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
$choice=$installed | Where-Object { $_.LanguageTag -eq $Language } | Select-Object -First 1
if(-not $choice){exit 3}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($choice)
if(-not $engine){exit 3}
$stream=[IO.MemoryStream]::new()
try {
  if($FromPackage){
    $jobPath=Join-Path $PSScriptRoot 'job.json'
    $pngPath=Join-Path $PSScriptRoot 'page.png'
    if((Get-Item -LiteralPath $jobPath).Length -gt 1024 -or (Get-Item -LiteralPath $pngPath).Length -gt 16777216){exit 4}
    $job=Get-Content -LiteralPath $jobPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if($job.document -cnotmatch '^[0-9a-f]{64}$' -or $job.position -lt 1 -or $job.position -gt 400 -or $job.language -cne $Language){exit 4}
    $page=[IO.File]::ReadAllBytes($pngPath)
    $stream.Write($page,0,$page.Length)
  }else{[Console]::OpenStandardInput().CopyTo($stream)}
  if($stream.Length -lt 32 -or $stream.Length -gt 16777216){exit 4}
  $stream.Position=0
  $image=[System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($stream)
  $decoder=Wait-ScanOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($image)) ([Windows.Graphics.Imaging.BitmapDecoder])
  if([long]$decoder.PixelWidth*$decoder.PixelHeight -gt 4200000 -or $decoder.PixelWidth -gt 3000 -or $decoder.PixelHeight -gt 3000){exit 4}
  $bitmap=Wait-ScanOperation ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result=Wait-ScanOperation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines=@($result.Lines | ForEach-Object {$_.Text})
  $data=@{language=$engine.RecognizerLanguage.LanguageTag;lines=$lines}
  if($FromPackage){
    $data.document=$job.document
    $data.position=[int]$job.position
    $json=ConvertTo-Json -InputObject $data -Compress
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'result.json'),$json,[Text.UTF8Encoding]::new($false))
    Write-Output 'Done. Import result.json into the same StudyLoop page and review the text.'
  }else{[Console]::Write((ConvertTo-Json -InputObject $data -Compress))}
} finally {
  if($bitmap){$bitmap.Dispose()}
  if($image){$image.Dispose()}
  $stream.Dispose()
}
