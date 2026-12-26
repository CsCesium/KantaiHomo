# Read the compiled manifest inside the HAP, not just the source version.
$ErrorActionPreference = 'Stop'
$hap = 'entry/build/default/outputs/default/entry-default-unsigned.hap'
$source = (Get-Content -LiteralPath 'AppScope/app.json5' -Raw | ConvertFrom-Json).app
$profile = Get-Content -LiteralPath 'entry/build/default/generated/profile/default/BuildProfile.ets' -Raw
if ($profile -cnotmatch 'export const BUNDLED_AVATARS = false;') {
    throw 'Expected an avatar-free release build.'
}
$zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $hap).Path)
try {
    & "$PSScriptRoot/check-lite-resources.ps1" -Archive $zip -Mode release
    $reader = [System.IO.StreamReader]::new($zip.GetEntry('module.json').Open())
    try {
        $app = ($reader.ReadToEnd() | ConvertFrom-Json).app
    } finally {
        $reader.Dispose()
    }
} finally {
    $zip.Dispose()
}

if ($app.bundleName -cne $source.bundleName -or $app.versionCode -ne $source.versionCode -or
    $app.versionName -cne $source.versionName -or $app.buildMode -cne 'release' -or $app.debug -ne $false) {
    throw 'HAP metadata does not match the requested release build.'
}
if ($app.versionName -notmatch '^\d+\.\d+\.\d+$') {
    throw 'Expected an x.y.z versionName in AppScope/app.json5.'
}
$name = "KanColleObserver-v$($app.versionName)-release-unsigned.hap"
Copy-Item -LiteralPath $hap -Destination "dist/$name"
Write-Output "Packaged $name (build $($app.versionCode))"
