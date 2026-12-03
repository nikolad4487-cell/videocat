$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$version = '9.1'
$revision = '74e4393595'
$expectedHash = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
$release = "https://github.com/GyanD/codexffmpeg/releases/download/$version"
$work = Join-Path ([System.IO.Path]::GetTempPath()) ("videocat-" + [guid]::NewGuid())
$destination = Join-Path $PSScriptRoot '../src-tauri/media-tools'
$source = Join-Path $PSScriptRoot '../dist-media-source'

try {
    New-Item -ItemType Directory -Path $work, $destination, $source -Force | Out-Null
    $archive = Join-Path $work 'ffmpeg.zip'
    Invoke-WebRequest "$release/ffmpeg-$version-essentials_build.zip" -OutFile $archive
    if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne $expectedHash) {
        throw 'FFmpeg archive checksum did not match the pinned SHA-256.'
    }
    Expand-Archive -Path $archive -DestinationPath $work
    $build = Join-Path $work "ffmpeg-$version-essentials_build"
    foreach ($name in 'ffmpeg.exe', 'ffprobe.exe') {
        Copy-Item (Join-Path $build "bin/$name") (Join-Path $destination $name) -Force
    }
    Copy-Item (Join-Path $build 'LICENSE') (Join-Path $destination 'FFmpeg-LICENSE.txt') -Force
    Copy-Item (Join-Path $PSScriptRoot '../THIRD_PARTY_NOTICES.md') $destination -Force
    Invoke-WebRequest "https://codeload.github.com/FFmpeg/FFmpeg/zip/$revision" -OutFile (Join-Path $source "FFmpeg-$revision.zip")
    Copy-Item (Join-Path $destination 'FFmpeg-LICENSE.txt') $source -Force
    Copy-Item (Join-Path $destination 'THIRD_PARTY_NOTICES.md') $source -Force
    $configuration = & (Join-Path $destination 'ffmpeg.exe') -buildconf 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'The packaged FFmpeg binary failed to start.' }
    $configuration | Set-Content (Join-Path $source 'build-configuration.txt') -Encoding utf8
} finally {
    if (Test-Path $work) { Remove-Item $work -Recurse -Force }
}
