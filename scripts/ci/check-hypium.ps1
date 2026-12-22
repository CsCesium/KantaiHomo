# Hvigor can exit 0 even when Hypium reports failed assertions.
param([string]$Report = 'entry/.test/default/intermediates/test/coverage_data/test_result.txt')

$ErrorActionPreference = 'Stop'
$summary = (Get-Content -LiteralPath $Report -Raw).Trim()
$pattern = '(?m)^Tests run: (\d+), Failure: 0, Error: 0, Pass: (\d+), Ignore: 0\z'
if ($summary -notmatch $pattern -or $Matches[1] -eq '0' -or $Matches[1] -ne $Matches[2]) {
    Write-Output $summary
    throw 'Expected a complete Hypium report with every test passing.'
}
Write-Output $Matches[0]
