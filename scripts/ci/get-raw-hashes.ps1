# Return the expected SHA-256 for each source raw file. Never trust the compiled
# resources as the reference copy: they are the output under test.
[CmdletBinding()]
param([Parameter(Mandatory)][ValidateSet('debug', 'release')][string]$Mode)
$ErrorActionPreference = 'Stop'
$entry = (Resolve-Path -LiteralPath "$PSScriptRoot/../../entry").Path
$root = Join-Path $entry 'src/main/resources/rawfile'
$hashes = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
$compact = @{}
if ($Mode -eq 'release') {
    $json = & node "$entry/compact-reference.cjs" "$root/data"
    if ($LASTEXITCODE) { throw 'Could not calculate expected compact JSON hashes.' }
    $compact = $json | ConvertFrom-Json -AsHashtable
    if (!$compact.Count) { throw 'Missing compact JSON hashes.' }
}
foreach ($file in Get-ChildItem -LiteralPath $root -File -Recurse) {
    $relative = [IO.Path]::GetRelativePath($root, $file.FullName).Replace('\','/')
    if ($relative.StartsWith('ship/avatar/')) { throw "Unexpected portrait in app sources: $relative" }
    if ($compact.Contains($relative)) {
        $hashes.Add($relative, $compact[$relative])
    } else {
        $hashes.Add($relative, (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash)
    }
}
return $hashes
