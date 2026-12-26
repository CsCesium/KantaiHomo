# Both the CI packager and the local release check inspect the compiled archive.
[CmdletBinding()]
param([Parameter(Mandatory)][System.IO.Compression.ZipArchive]$Archive)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot/../../entry/src/main/resources/rawfile").Path
$prefix = 'resources/rawfile/'
$avatars = 'ship/avatar/'
$entries = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
foreach ($entry in $Archive.Entries) {
    $name = $entry.FullName.Replace('\','/')
    if ($name -match '(^|/)ship/avatar/' -or $name -match '(^|/)c4-avatar\.png$') {
        throw "Bundled avatar in lite HAP: $name"
    }
    if ($name.StartsWith($prefix) -and $entry.Name) { $entries.Add($name.Substring($prefix.Length), $entry) }
}

# A directory name filter also affects dependencies. Check every other app raw file, including icons.
$checked = 0
foreach ($file in Get-ChildItem -LiteralPath $root -File -Recurse) {
    $relative = [IO.Path]::GetRelativePath($root, $file.FullName).Replace('\','/')
    if ($relative.StartsWith($avatars)) { throw "Unexpected avatar in app source tree: $relative" }
    if (!$entries.ContainsKey($relative)) { throw "Missing raw file in lite HAP: $relative" }
    $stream = $entries[$relative].Open()
    try { $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash } finally { $stream.Dispose() }
    if ($digest -ne (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash) {
        throw "Stale raw file in lite HAP: $relative"
    }
    $checked++
}
Write-Output "Lite HAP verified: no bundled avatars, $checked other app raw files matched."
