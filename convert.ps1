param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$Arquivo,
  [Parameter(Position = 1)]
  [string]$Saida
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  throw "ffmpeg nao encontrado no PATH."
}
if (-not (Test-Path -LiteralPath $Arquivo)) {
  throw "Arquivo nao encontrado: $Arquivo"
}

$arquivoAbsoluto = (Resolve-Path -LiteralPath $Arquivo).Path
if (-not $Saida) {
  $Saida = [System.IO.Path]::ChangeExtension($arquivoAbsoluto, ".mp4")
}

Write-Host "Convertendo QTA -> MP4"
Write-Host "Entrada: $arquivoAbsoluto"
Write-Host "Saida:   $Saida"

$probeJson = ffprobe -v error -print_format json -show_streams -show_format -- $arquivoAbsoluto | Out-String
$probe = $probeJson | ConvertFrom-Json
$audio = $probe.streams | Where-Object { $_.codec_type -eq "audio" -and $_.codec_name -eq "aac" } | Select-Object -First 1
if (-not $audio) {
  $audio = $probe.streams | Where-Object {
    $_.codec_type -eq "audio" -and $_.codec_name -and $_.codec_name -notin @("none", "unknown", "apac")
  } | Select-Object -First 1
}
if (-not $audio) {
  throw "Nenhuma faixa AAC/decodificavel encontrada no QTA."
}

$ffmpegArgs = @(
  "-y", "-hide_banner",
  "-i", $arquivoAbsoluto,
  "-vn",
  "-map", "0:$($audio.index)",
  "-c:a", $(if ($audio.codec_name -eq "aac") { "copy" } else { "aac" })
)
if ($audio.codec_name -ne "aac") {
  $ffmpegArgs += @("-b:a", "192k")
}
$ffmpegArgs += @("-movflags", "+faststart", $Saida)

& ffmpeg @ffmpegArgs
if ($LASTEXITCODE -ne 0) {
  throw "Falha na conversao (ffmpeg $LASTEXITCODE)."
}

Write-Host "MP4 gerado: $Saida"
