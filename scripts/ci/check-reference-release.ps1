# Check a local build against the working tree and a private, disposable preview. No device or publishing.
[CmdletBinding()]
param(
    [string]$Hap = "$PSScriptRoot/../../entry/build/default/outputs/default/entry-default-signed.hap",
    [string]$ResourceRepo = $env:KH_RESOURCE_REPO,
    [switch]$RequireParity
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath "$PSScriptRoot/../..").Path
if (!$ResourceRepo) { $ResourceRepo = "$project/../KantaiHomo-Resources" }
$repo = (Resolve-Path -LiteralPath $ResourceRepo).Path
$source = (Get-Content -LiteralPath "$project/AppScope/app.json5" -Raw | ConvertFrom-Json).app
$zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Hap).Path)
try {
    $reader = [System.IO.StreamReader]::new($zip.GetEntry('module.json').Open())
    try { $built = ($reader.ReadToEnd() | ConvertFrom-Json).app } finally { $reader.Dispose() }
    foreach ($field in 'versionCode','versionName','bundleName') {
        if ($source.$field -cne $built.$field) { throw "HAP metadata mismatch in $field" }
    }
    Write-Output "HAP $($built.versionName) ($($built.versionCode))"
    & "$PSScriptRoot/check-lite-resources.ps1" -Archive $zip
} finally { $zip.Dispose() }

$arguments = @("$PSScriptRoot/check-reference-preview.mjs", $repo)
if ($RequireParity) { $arguments += '--require-parity' }
& node @arguments
if ($LASTEXITCODE) { throw 'Reference preview verification failed' }
