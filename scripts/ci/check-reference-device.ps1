# aa test can return code 0 even when Hypium reports an error or skips the live case.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Report,
    [switch]$Live,
    [switch]$Full
)
$ErrorActionPreference = 'Stop'
$lines = Get-Content -LiteralPath $Report
$summary = @($lines -match '^OHOS_REPORT_RESULT:')
$pattern = '^OHOS_REPORT_RESULT: stream=Tests run: ([1-9]\d*), Failure: 0, Error: 0, Pass: (\d+), Ignore: 0$'
if ($summary.Count -ne 1 -or $summary[0] -notmatch $pattern -or $Matches[1] -ne $Matches[2]) {
    throw "Expected one complete, passing Hypium device report. $summary"
}
$total = [int]$Matches[1]
$passed = @($lines -match '^OHOS_REPORT_STATUS_CODE: 0$')
if ($passed.Count -ne $total -or $lines -notcontains 'OHOS_REPORT_CODE: 0' -or
    $lines -notcontains 'TestFinished-ResultCode: 0' -or $lines -match '^OHOS_REPORT_STATUS_CODE: -') {
    throw 'Incomplete or failed device run.'
}

$tests = $lines -match '^OHOS_REPORT_STATUS: test='
$variant = if ($Full) { 'full' } else { 'lite' }
foreach ($name in 'keeps optional groups local on r1', 'restores a verified snapshot offline',
    'loads all fourteen groups', "$variant cold start matches installed resources", "$variant shares one portrait") {
    if (!($tests -like "OHOS_REPORT_STATUS: test=$name*")) { throw "Missing device test: $name" }
}
$download = $tests -like 'OHOS_REPORT_STATUS: test=downloads Beta in isolation*'
if ([bool]$download -ne $Live.IsPresent) { throw 'Device run does not match the requested Beta network mode.' }
Write-Output $summary[0]
