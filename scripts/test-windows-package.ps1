$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$bundle = Join-Path $PSScriptRoot '../src-tauri/target/release/bundle/nsis'
$installer = @(Get-ChildItem $bundle -Filter '*-setup.exe')
if ($installer.Count -ne 1) { throw 'Expected one NSIS setup executable.' }
$installDir = Join-Path $env:RUNNER_TEMP 'VideoCatSmoke'
$process = Start-Process $installer[0].FullName -ArgumentList @('/S', "/D=$installDir") -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "Windows installer exited with code $($process.ExitCode)." }

$app = Join-Path $installDir 'videocat.exe'
$ffmpeg = Join-Path $installDir 'media-tools/ffmpeg.exe'
$ffprobe = Join-Path $installDir 'media-tools/ffprobe.exe'
foreach ($file in $app, $ffmpeg, $ffprobe, (Join-Path $installDir 'media-tools/FFmpeg-LICENSE.txt')) {
    if (!(Test-Path $file -PathType Leaf)) { throw "Missing installed file: $file" }
}

$previousPath = $env:PATH
try {
    $env:PATH = "$env:SystemRoot\System32"
    $video = Join-Path $env:RUNNER_TEMP 'videocat-offline-smoke.mp4'
    Copy-Item (Join-Path $env:WINDIR 'Fonts/arial.ttf') (Join-Path $env:RUNNER_TEMP 'videocat-smoke-font.ttf') -Force
    Push-Location $env:RUNNER_TEMP
    & $ffmpeg -nostdin -v error -y -f lavfi -i 'color=black:s=320x240:r=30' -f lavfi -i 'anullsrc=r=48000:cl=stereo' -t 0.3 -vf 'drawtext=fontfile=videocat-smoke-font.ttf:text=VideoCat:fontsize=24:fontcolor=white:x=20:y=20,fade=t=in:st=0:d=0.1' -c:v libx264 -c:a aac $video
    $encoderExit = $LASTEXITCODE
    Pop-Location
    if ($encoderExit -ne 0) { throw 'Installed FFmpeg did not encode a test video.' }
    $info = & $ffprobe -v error -show_entries stream=codec_name -of json $video | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or 'h264' -notin $info.streams.codec_name -or 'aac' -notin $info.streams.codec_name) {
        throw 'Installed FFprobe did not find the expected H.264 and AAC streams.'
    }
} finally {
    $env:PATH = $previousPath
}
