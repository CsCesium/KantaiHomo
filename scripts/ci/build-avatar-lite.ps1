# Local comparison only. Build both variants from the same inputs without changing the working tree.
#Requires -Version 7.2
param([string] $Hvigor = 'hvigorw.bat', [switch] $DeviceTests)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$runner = (Get-Command $Hvigor -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$expected = (Get-Content -LiteralPath (Join-Path $root 'AppScope/app.json5') -Raw | ConvertFrom-Json).app
if ($expected.versionName -notmatch '^\d+\.\d+\.\d+$') { throw 'Unexpected version name.' }
$ci = Join-Path $root '.ci'
$null = New-Item -ItemType Directory -Path $ci -Force
if ((Get-Item -LiteralPath $ci).LinkType) { throw 'Use a local .ci directory.' }
$runId = [guid]::NewGuid().ToString('N')
$stage = (New-Item -ItemType Directory -Path (Join-Path $ci ("av-" + $runId.Substring(0, 10)))).FullName
$artifacts = Join-Path $ci "artifacts/avatar-test-$runId"
$avatarPath = 'resources/rawfile/ship/avatar/'
$nonAvatarFiles = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
$buildMode = $env:BUILD_MODE
$mode = if ($DeviceTests) { 'debug' } else { 'release' }

function New-AvatarProject([string] $variant) {
    $project = (New-Item -ItemType Directory -Path (Join-Path $stage $variant)).FullName
    $entry = (New-Item -ItemType Directory -Path (Join-Path $project 'entry')).FullName
    foreach ($file in 'AppScope','hvigor','hvigorfile.ts','oh-package.json5','oh-package-lock.json5') {
        Copy-Item -LiteralPath (Join-Path $root $file) -Destination $project -Recurse
    }
    foreach ($file in 'hvigorfile.ts','obfuscation-rules.txt','oh-package.json5') {
        Copy-Item -LiteralPath (Join-Path $root "entry/$file") -Destination $entry
    }
    $profile = Get-Content -Raw -LiteralPath (Join-Path $root 'entry/build-profile.json5') | ConvertFrom-Json -AsHashtable
    $fields = $profile.buildOption.arkOptions.buildProfileFields
    if ($fields.BUNDLED_AVATARS -ne $true) { throw 'The normal module must retain bundled avatars.' }
    $fields.BUNDLED_AVATARS = $variant -eq 'full'
    $profile | ConvertTo-Json -Depth 64 | Set-Content -LiteralPath (Join-Path $entry 'build-profile.json5') -Encoding utf8NoBOM
    foreach ($tree in 'entry/src','oh_modules') {
        $src = Join-Path $root $tree
        foreach ($file in Get-ChildItem -LiteralPath $src -File -Recurse -Force) {
            $relative = [IO.Path]::GetRelativePath($src, $file.FullName).Replace('\','/')
            if ($variant -eq 'lite' -and $tree -eq 'entry/src' -and $relative.StartsWith("main/$avatarPath")) { continue }
            $to = Join-Path $project "$tree/$relative"
            $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to))
            [IO.File]::Copy($file.FullName, $to)
        }
    }
    if ($DeviceTests -and $variant -eq 'lite') {
        # The isolated test module supplies a single offline response. Never put it in the lite app.
        $fixtures = Join-Path $entry 'src/ohosTest/resources/rawfile'
        $null = [IO.Directory]::CreateDirectory($fixtures)
        Copy-Item -LiteralPath (Join-Path $root "entry/src/main/${avatarPath}1.png") -Destination (Join-Path $fixtures 'c4-avatar.png')
    }
    # Keep OHPM's nested resolution graph, with every junction pointing inside this project.
    $installed = Join-Path $root 'oh_modules'
    foreach ($link in Get-ChildItem -LiteralPath $installed -Recurse -Force -Attributes ReparsePoint) {
        $destination = [IO.Path]::GetRelativePath($installed, $link.ResolveLinkTarget($true).FullName)
        if (!$link.PSIsContainer -or [IO.Path]::IsPathRooted($destination) -or $destination.StartsWith('..')) {
            throw "Unsupported external OHPM dependency: $($link.Name)"
        }
        $to = Join-Path $project ([IO.Path]::GetRelativePath($root, $link.FullName))
        $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to))
        $null = New-Item -ItemType Junction -Path $to -Target (Join-Path $project "oh_modules/$destination")
    }
    return $project
}

function Invoke-AvatarBuild([string] $variant) {
    $project = New-AvatarProject $variant
    $profile = Join-Path $project 'build-profile.json5'
    $log = Join-Path $stage "$variant.log"
    try {
        # The original local signing profile is never printed, serialized or included in artifacts.
        $null = New-Item -ItemType HardLink -Path $profile -Target (Join-Path $root 'build-profile.json5')
        Write-Host "Building $variant $mode HAP..."
        Push-Location -LiteralPath $project
        try {
            $targets = @('default')
            if ($DeviceTests) { $targets += 'ohosTest' }
            foreach ($moduleTarget in $targets) {
                & $runner --mode module -p product=default -p "module=entry@$moduleTarget" -p "buildMode=$mode" assembleHap --no-daemon *> $log
                if ($LASTEXITCODE -ne 0) {
                    Select-String -LiteralPath $log -Pattern 'ERROR|Error Message|BUILD FAILED' -Context 0,1 |
                        Select-Object -Last 12 | ForEach-Object { Write-Host $_.Line $_.Context.PostContext }
                    throw "Hvigor failed for $variant $moduleTarget."
                }
                $generated = Get-Content -LiteralPath (Join-Path $project "entry/build/default/generated/profile/$moduleTarget/BuildProfile.ets") -Raw
                $flag = ($variant -eq 'full').ToString().ToLowerInvariant()
                if ($generated -notmatch "export const BUNDLED_AVATARS = $flag;") { throw "Incorrect $variant $moduleTarget build flag." }
            }
        } finally {
            Pop-Location
        }
        $output = Join-Path $project 'entry/build/default/outputs/default'
        $signature = if (Test-Path -LiteralPath (Join-Path $output 'entry-default-signed.hap')) { 'signed' } else { 'unsigned' }
        $file = Join-Path $output "entry-default-$signature.hap"
        $name = "KanColleObserver-v$($expected.versionName)-avatar-$variant-$mode-test-$signature.hap"
        if ($DeviceTests) {
            if ($signature -ne 'signed') { throw 'Device tests need local debug signing.' }
            $testHap = Join-Path $project 'entry/build/default/outputs/ohosTest/entry-ohosTest-signed.hap'
            Copy-Item -LiteralPath $testHap -Destination (Join-Path $stage "$variant-ohosTest-signed.hap")
        }
        $copy = Join-Path $stage $name
        Copy-Item -LiteralPath $file -Destination $copy
        return $copy
    } finally {
        if (Test-Path -LiteralPath $profile) { Remove-Item -LiteralPath $profile -Force }
    }
}

function Read-AvatarHap([string] $path, [bool] $bundled) {
    $zip = [IO.Compression.ZipFile]::OpenRead($path)
    try {
        $reader = [IO.StreamReader]::new($zip.GetEntry('module.json').Open())
        try { $app = ($reader.ReadToEnd() | ConvertFrom-Json).app } finally { $reader.Dispose() }
        if ($app.bundleName -cne $expected.bundleName -or $app.versionName -cne $expected.versionName -or
            $app.versionCode -ne $expected.versionCode -or $app.buildMode -cne $mode -or $app.debug -ne $DeviceTests.IsPresent) {
            throw "Wrong application metadata in $path."
        }
        $raw = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
        $images = 0
        $imageBytes = 0
        foreach ($item in $zip.Entries) {
            if (!$item.FullName.StartsWith('resources/rawfile/') -or !$item.Name) { continue }
            $stream = $item.Open()
            try { $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) } finally { $stream.Dispose() }
            $raw.Add($item.FullName, $hash)
            if ($item.FullName.StartsWith($avatarPath)) {
                $images++
                $imageBytes += $item.CompressedLength
            } elseif ($bundled) {
                # Dependencies also contribute raw files. Compare their content across the pair.
                $nonAvatarFiles.Add($item.FullName, $hash)
            } elseif (!$nonAvatarFiles.ContainsKey($item.FullName) -or $nonAvatarFiles[$item.FullName] -cne $hash) {
                throw "Non-avatar resource differs between variants: $($item.FullName)"
            }
        }
        $source = Join-Path $root 'entry/src/main'
        $rawRoot = Join-Path $source 'resources/rawfile'
        $expectedImages = 0
        foreach ($file in Get-ChildItem -LiteralPath $rawRoot -File -Recurse) {
            $key = [IO.Path]::GetRelativePath($source, $file.FullName).Replace('\','/')
            if (!$bundled -and $key.StartsWith($avatarPath)) { continue }
            if (!$raw.ContainsKey($key) -or $raw[$key] -cne (Get-FileHash -LiteralPath $file.FullName).Hash) {
                throw "Missing or changed raw resource $key."
            }
            if ($key.StartsWith($avatarPath)) { $expectedImages++ }
        }
        if ($images -ne $expectedImages -or ($images -gt 0) -ne $bundled -or $raw.Count - $images -ne $nonAvatarFiles.Count) {
            throw "Unexpected HAP resources: $images avatars, $($raw.Count) raw files."
        }
        return [ordered]@{
            file = [IO.Path]::GetFileName($path)
            sha256 = (Get-FileHash -LiteralPath $path).Hash
            bytes = (Get-Item -LiteralPath $path).Length
            avatars = $images
            avatarStoredBytes = $imageBytes
            otherRawFiles = $raw.Count - $images
        }
    } finally { $zip.Dispose() }
}

try {
    $env:BUILD_MODE = $mode
    $full = Read-AvatarHap (Invoke-AvatarBuild 'full') $true
    $lite = Read-AvatarHap (Invoke-AvatarBuild 'lite') $false
    if ($full.file.EndsWith('-signed.hap') -ne $lite.file.EndsWith('-signed.hap') -or
        $lite.bytes -ge $full.bytes -or $full.otherRawFiles -ne $lite.otherRawFiles) { throw 'Non-comparable builds.' }
    $report = [ordered]@{
        bundleName = $expected.bundleName
        buildMode = $mode
        versionCode = $expected.versionCode
        full = $full
        lite = $lite
        savedBytes = $full.bytes - $lite.bytes
        savedPercent = [math]::Round(100 * ($full.bytes - $lite.bytes) / $full.bytes, 2)
    }
    $files = @($full.file, $lite.file)
    if ($DeviceTests) {
        foreach ($variant in 'full','lite') {
            $name = "$variant-ohosTest-signed.hap"
            $files += $name
            $report[$variant].testModule = $name
            $report[$variant].testSha256 = (Get-FileHash -LiteralPath (Join-Path $stage $name)).Hash
        }
    }
    $json = $report | ConvertTo-Json -Depth 4
    $null = New-Item -ItemType Directory -Path $artifacts -Force
    foreach ($file in $files) {
        Copy-Item -LiteralPath (Join-Path $stage $file) -Destination $artifacts
    }
    Set-Content -LiteralPath (Join-Path $artifacts 'comparison.json') -Value $json -Encoding utf8NoBOM
    Write-Output $json
    Write-Host "Verified test artifacts: $artifacts"
} finally {
    $env:BUILD_MODE = $buildMode
    # Never follow a dependency junction during cleanup, including after a failed build.
    $target = Get-Item -LiteralPath $stage
    if ($target.Parent.FullName -ne $ci -or $target.Name -ne ("av-" + $runId.Substring(0, 10)) -or $target.LinkType) {
        throw "Unsafe staging directory, skipped cleanup: $stage"
    }
    foreach ($junction in Get-ChildItem -LiteralPath $stage -Recurse -Force -Attributes ReparsePoint) {
        if ($junction.LinkType -ne 'Junction' -or !$junction.FullName.StartsWith("$stage\") -or
            !$junction.Target.StartsWith("$stage\")) { throw 'Unexpected dependency link in staging.' }
        Remove-Item -LiteralPath $junction.FullName -Force
    }
    Remove-Item -LiteralPath $target.FullName -Recurse -Force
}
