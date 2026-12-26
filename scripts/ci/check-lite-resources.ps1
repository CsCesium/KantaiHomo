# Both the CI packager and the local release check inspect the compiled archive.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][System.IO.Compression.ZipArchive]$Archive,
    [Parameter(Mandatory)][ValidateSet('release', 'debug')][string]$Mode
)

$ErrorActionPreference = 'Stop'
$prefix = 'resources/rawfile/'
$entries = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
foreach ($entry in $Archive.Entries) {
    $name = $entry.FullName.Replace('\','/')
    if ($name -match '(^|/)ship/avatar/' -or $name -match '(^|/)c4-avatar\.png$') {
        throw "Bundled avatar in lite HAP: $name"
    }
    if ($name -match '\.(md|markdown|log)$' -or $name -match '^(ets|resources/rawfile)/(reports?|coverage|test)/') {
        throw "Development file in HAP: $name"
    }
    if ($Mode -eq 'release' -and $name -match '^resources/rawfile/debug_db/') {
        throw "Debug database assets in release HAP: $name"
    }
    if ($name.StartsWith($prefix) -and $entry.Name) { $entries.Add($name.Substring($prefix.Length), $entry) }
}

# A directory name filter also affects dependencies. Check every other app raw file, including icons.
$expected = & "$PSScriptRoot/get-raw-hashes.ps1" -Mode $Mode
$checked = 0
foreach ($relative in $expected.Keys) {
    if (!$entries.ContainsKey($relative)) { throw "Missing raw file in lite HAP: $relative" }
    $stream = $entries[$relative].Open()
    try { $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash } finally { $stream.Dispose() }
    if ($digest -cne $expected[$relative]) {
        throw "Stale raw file in lite HAP: $relative"
    }
    $checked++
}
Write-Output "Lite HAP verified: no bundled avatars, $checked other app raw files matched."
