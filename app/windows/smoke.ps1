# This test installs only on a disposable Windows runner, never over an existing profile.
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'ProcessBlueprintComposer'
if ($env:GITHUB_ACTIONS -ne 'true' -or (Test-Path $root)) {throw 'Requires a clean Windows Actions worker'}
$installer=(Resolve-Path 'build/ProcessBlueprintComposer-*-win-x64.exe').Path
$release=[Diagnostics.FileVersionInfo]::GetVersionInfo($installer).ProductVersion
if ($release -cnotmatch '^\d+\.\d+\.\d+-alpha\.\d+$') {throw 'Invalid installer product version'}
$name="ProcessBlueprintComposer-$release-win-x64.exe"
if ([IO.Path]::GetFileName($installer) -cne $name) {throw 'Installer filename mismatch'}
$checksum=(Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash.ToLowerInvariant()
if ((Get-Content -Raw -LiteralPath 'build/SHA256SUMS.txt').TrimEnd() -cne "$checksum  $name") {throw 'Installer checksum mismatch'}
$run=Start-Process -FilePath $installer -ArgumentList '/quiet' -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput "$env:RUNNER_TEMP/setup-out.log" -RedirectStandardError "$env:RUNNER_TEMP/setup-err.log"
Get-Content "$env:RUNNER_TEMP/setup-out.log","$env:RUNNER_TEMP/setup-err.log"
if ($run.ExitCode) {throw "Setup failed with exit $($run.ExitCode)"}
$link=Join-Path ([Environment]::GetFolderPath('Programs')) 'Process Blueprint Composer.lnk'
$exe=(New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath
if ($exe -ne (Join-Path $root 'current\Composer.exe')) {throw 'Start menu target mismatch'}

$registration='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ProcessBlueprintComposer'
if ((Get-ItemPropertyValue -LiteralPath $registration -Name DisplayVersion) -cne $release) {throw 'Installed version mismatch'}
if ((Get-Content -Raw -LiteralPath "$root/current/composer.install") -cne $release) {throw 'Install marker mismatch'}
if ([Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion -cne $release) {throw 'Installed launcher mismatch'}
if ([Diagnostics.FileVersionInfo]::GetVersionInfo("$root\current\composer-desktop.exe").ProductVersion -cne $release) {throw 'Installed desktop version mismatch'}
Write-Output "Verified $release installer, checksum, launcher, desktop, registration and install marker"
if (!(Select-String -LiteralPath "$root/current/RUST-NOTICES.txt" -Pattern '^Package tauri 2\.')) {throw 'Native notices missing'}
foreach($attempt in 1..2) {
  $process=Start-Process -FilePath $exe -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
  if (!$process.WaitForExit(90000) -or $process.ExitCode) {throw 'Installed desktop did not reach the portfolio'}
  if (!(Test-Path "$root/workspace/blueprints.sqlite")) {throw 'Missing workspace'}
  if (Get-NetTCPConnection -LocalPort 48173 -State Listen -ErrorAction SilentlyContinue) {throw 'API still running'}
}
if (!(Test-Path "$root/current/tools/studio-bridge/node_modules")) {throw 'Bridge missing'}
if (!(Select-String -Path "$root/current/samples/process-documents/source-to-pay/invoice-exception-triage.md" -SimpleMatch 'AP-SOP-014')) {throw 'Missing invoice procedure'}
