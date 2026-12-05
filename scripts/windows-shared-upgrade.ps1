param(
    [Parameter(Mandatory = $true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedRuntimeSha256,
    [string]$ExistingClientConfig = (Join-Path $env:USERPROFILE '.hai-bridge-v2-hai/client.json'),
    [switch]$OnlineHelp,
    [string]$Node = 'node'
)
$ErrorActionPreference = 'Stop'
# Run ONLY from the delivery archive whose outer SHA256 was verified against the trusted sender.
# Default checks use injected HTTP/readiness/TCP/tool stubs, not real SSH/TLS or models.
# OnlineHelp uses the original ECS/A route, GETs and Codex --help, never inference.
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'delivery.json') -Raw | ConvertFrom-Json
if ($manifest.schema_version -ne 1 -or $manifest.version -notin @('0.6.0', '0.6.1', '0.6.2') -or $manifest.runtime.filename -ne ('hai-bridge-' + $manifest.version + '.tgz')) { throw 'Delivery manifest mismatch.' }
$allowed = @($manifest.runtime.filename, 'shared-checks.mjs', 'windows-shared-upgrade.ps1', 'README.md')
if ($manifest.files.Count -ne $allowed.Count -or @($manifest.files.name | Sort-Object -Unique).Count -ne $allowed.Count) { throw 'Unexpected delivery file set.' }
foreach ($file in $manifest.files) {
    if ($file.name -notin $allowed -or $file.sha256 -notmatch '^[a-fA-F0-9]{64}$') { throw 'Unsafe delivery entry.' }
    $entry = Join-Path $PSScriptRoot $file.name
    if ((Get-Item -LiteralPath $entry).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked delivery files are not accepted.' }
    if ((Get-FileHash -LiteralPath $entry -Algorithm SHA256).Hash -ne $file.sha256) { throw 'Delivery file checksum mismatch.' }
}
$archive = Join-Path $PSScriptRoot $manifest.runtime.filename
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $ExpectedRuntimeSha256 -or $manifest.runtime.sha256 -ne $ExpectedRuntimeSha256) { throw 'Runtime checksum mismatch; nothing installed.' }
if (-not (Test-Path -LiteralPath $ExistingClientConfig -PathType Leaf)) { throw 'Original client.json is missing; do not regenerate credentials.' }
$config = (Resolve-Path -LiteralPath $ExistingClientConfig).Path
if ((Get-Item -LiteralPath $config).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked client config is not accepted.' }
$major = & $Node -p 'Number.parseInt(process.versions.node)'
if ($LASTEXITCODE -ne 0 -or [int]$major -lt 22) { throw 'Node.js 22+ is required.' }
Get-Command ssh -ErrorAction Stop | Out-Null
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source
$prefix = ((& $npm prefix --global) | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or -not $prefix) { throw 'Cannot resolve current npm global prefix.' }
Write-Host 'Updating the current global PROGRAM only. Original client/device/SSH files and isolated clockfix runtime stay unchanged.'
Write-Host 'Default checks use local stubs. For rollback reinstall the old trusted tgz; no device reenrollment is needed.'
& $npm install --global --prefix "$prefix" --offline --ignore-scripts --no-audit --no-fund "$archive"
if ($LASTEXITCODE -ne 0) { throw 'Offline installation failed; no config selection was performed.' }
$cli = Join-Path $prefix 'node_modules/hai-bridge/bin/hai-bridge.mjs'
$version = & $Node "$cli" --version
if ($LASTEXITCODE -ne 0 -or $version -ne ('hai-bridge ' + $manifest.version)) { throw 'Installed version mismatch.' }
$reportDirectory = Join-Path $env:USERPROFILE '.hai-bridge/results'
$report = Join-Path $reportDirectory ('shared-upgrade-' + [guid]::NewGuid().ToString('N') + '.json')
$checkArgs = @((Join-Path $PSScriptRoot 'shared-checks.mjs'), '--cli', $cli, '--client-config', $config, '--out', $report)
if ($OnlineHelp) {
    Write-Host 'Online help selected: A/VPN/HAI must already run. Stop your OWN old B service first; this script never takes over listeners.'
    $checkArgs += '--online-help'
}
& $Node @checkArgs
if ($LASTEXITCODE -ne 0) { throw "Checks failed. Safe report (if written): $report. No defaults or credentials were regenerated." }
& $Node "$cli" use-client --client-config "$config"
if ($LASTEXITCODE -ne 0) { throw 'Config pointer selection failed; original identity remains unchanged.' }
$haib = Join-Path $prefix 'haib.cmd'
Write-Host "PASS. Safe report: $report"
Write-Host "Bridge terminal: & '$haib'"
Write-Host "Project terminals: & '$haib' codex"
Write-Host 'Keep bridge terminal open. Multiple Codex terminals share it. Actual model tasks are billable.'
Write-Host 'TUI font/resize/Ctrl-C, real model tasks, VPN/sleep and Windows ACL are NOT proven by these local checks.'
