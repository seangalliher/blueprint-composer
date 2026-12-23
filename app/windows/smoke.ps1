# This test installs only on a disposable Windows runner, never over an existing profile.
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'ProcessBlueprintComposer'
if ($env:GITHUB_ACTIONS -ne 'true' -or (Test-Path $root)) {throw 'Requires a clean Windows Actions worker'}
$installer=(Resolve-Path 'build/ProcessBlueprintComposer-*-win-x64.exe').Path
$run=Start-Process -FilePath $installer -ArgumentList '/quiet' -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput "$env:RUNNER_TEMP/setup-out.log" -RedirectStandardError "$env:RUNNER_TEMP/setup-err.log"
Get-Content "$env:RUNNER_TEMP/setup-out.log","$env:RUNNER_TEMP/setup-err.log"
if ($run.ExitCode) {throw "Setup failed with exit $($run.ExitCode)"}
$link=Join-Path ([Environment]::GetFolderPath('Programs')) 'Process Blueprint Composer.lnk'
$exe=(New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath
if ($exe -ne (Join-Path $root 'current\Composer.exe')) {throw 'Start menu target mismatch'}

foreach($attempt in 1..2) {
  $process=Start-Process -FilePath $exe -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
  if (!$process.WaitForExit(90000) -or $process.ExitCode) {throw 'Installed desktop did not reach the portfolio'}
  if (!(Test-Path "$root/workspace/blueprints.sqlite")) {throw 'Missing workspace'}
  if (Get-NetTCPConnection -LocalPort 48173 -State Listen -ErrorAction SilentlyContinue) {throw 'API still running'}
}
if (!(Test-Path "$root/current/tools/studio-bridge/node_modules")) {throw 'Bridge missing'}
if (!(Select-String -Path "$root/current/samples/process-documents/source-to-pay/invoice-exception-triage.md" -SimpleMatch 'AP-SOP-014')) {throw 'Missing invoice procedure'}
