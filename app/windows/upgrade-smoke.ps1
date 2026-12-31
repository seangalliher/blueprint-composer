# Disposable GitHub-hosted Windows profile only. Never modify a developer installation.
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'ProcessBlueprintComposer'
$workspace = Join-Path $root 'workspace'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ProcessBlueprintComposer'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Company Composer.lnk'
$studioEntry = Join-Path ([Environment]::GetFolderPath('Programs')) 'Composer Studio sign-in.lnk'
$previous = Join-Path ([Environment]::GetFolderPath('Programs')) 'Blueprint Composer.lnk'
$legacy = Join-Path ([Environment]::GetFolderPath('Programs')) 'Process Blueprint Composer.lnk'
if (!$IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    (Test-Path $root) -or (Test-Path $studioEntry) -or (Test-Path $registration) -or (Test-Path $shortcut) -or (Test-Path $previous) -or (Test-Path $legacy)) {
  throw 'Requires an empty profile on a hosted Windows runner'
}
. "$PSScriptRoot/release-check.ps1"
$test = Join-Path $env:RUNNER_TEMP 'upgrade-verification'
New-Item -ItemType Directory -Path $test | Out-Null
function Get-CheckedInstaller($folder, $expected, $id) {
  $files = @(Get-ChildItem -Path "$env:RUNNER_TEMP/$folder/build" -Filter 'ProcessBlueprintComposer-*-win-x64.exe' -File)
  if ($files.Count -ne 1 -or $expected -cnotmatch '^[a-f0-9]{64}$' -or
      (Get-FileHash -LiteralPath $files[0].FullName).Hash.ToLowerInvariant() -cne $expected) {
    throw "Invalid installer in $folder"
  }
  $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($files[0].FullName).ProductVersion
  $desktop = $version
  # These two reviewed Alpha 33 installers predate synchronized PE product versions.
  $historical = @(
    'cb92532b91a3a70f94304d571cb822bcd90d1cb07cf96f60af0e41c97bcf3bc5' # 51253991917
    '0bb57b07562c37861ecb636194679c29ef8e22173beae94a5f9501d73aaab12f' # 51255196859
  )
  if ($folder -ceq 'baseline' -and $historical -ccontains $expected) {
    if ($version -cne '0.1.0.5') { throw 'Unexpected historical setup version' }
    $version = '0.1.0-alpha.33'
    $desktop = '0.1.0-alpha.1'
  }
  if ($version -cnotmatch '^\d+\.\d+\.\d+-alpha\.\d+$' -or $files[0].Name -cne "ProcessBlueprintComposer-$version-win-x64.exe") {
    throw 'Unexpected installer name'
  }
  $run = Get-Content -LiteralPath "$env:RUNNER_TEMP/$folder-run.json" -Raw | ConvertFrom-Json
  $record = $null
  if ($desktop -ceq $version) {
    Confirm-ComposerCandidate $run $id $expected $version $files[0].DirectoryName
    $record = (Get-FileHash -LiteralPath "$env:RUNNER_TEMP/$folder/build/composer.build.json").Hash
  }
  return @{ version = $version; desktop = $desktop; path = $files[0].FullName; record = $record; commit = $run.head_sha }
}
function Install-Candidate($item) {
  $run = Start-Process -FilePath $item.path -ArgumentList '/quiet' -WindowStyle Hidden -Wait -PassThru
  if ($run.ExitCode) { throw "Setup exited with $($run.ExitCode)" }
  if ((Get-Content "$root/current/composer.install" -Raw) -cne $item.version -or
      (Get-ItemPropertyValue -LiteralPath $registration -Name DisplayVersion) -cne $item.version -or
      [Diagnostics.FileVersionInfo]::GetVersionInfo("$root/current/composer-desktop.exe").ProductVersion -cne $item.desktop) {
    throw 'Installed version mismatch'
  }
  if ($item.record -and (Get-FileHash -LiteralPath "$root/current/composer.build.json").Hash -cne $item.record) {
    throw 'Installed build identity does not match the reviewed artifact'
  }
  Write-Output "Verified installed $($item.version) at $($item.commit)"
}
function Test-DesktopLaunch {
  $entry = if (Test-Path $shortcut) { $shortcut } elseif (Test-Path $previous) { $previous } else { $legacy }
  $target = (New-Object -ComObject WScript.Shell).CreateShortcut($entry).TargetPath
  if ($target -ne (Join-Path $root 'current\Composer.exe')) { throw 'Shortcut mismatch' }
  $app = Start-Process -FilePath $target -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
  if (!$app.WaitForExit(90000) -or $app.ExitCode -or !(Test-Path "$workspace/blueprints.sqlite")) {
    throw 'Desktop launch failed'
  }
  Write-Output 'Portfolio reached through installed desktop'
}
function Test-Workspace($mode) {
  Push-Location "$root/current/app"
  try {
    & "$root/current/runtime/node.exe" "$PSScriptRoot/upgrade-workspace.mjs" $mode $workspace "$test/expected.json" $scenario
    if ($LASTEXITCODE) { throw "Workspace verification failed during $mode" }
  } finally { Pop-Location }
}
function Get-WorkspaceManifest($directory) {
  return (Get-ChildItem -LiteralPath $directory -File -Recurse -Force | Sort-Object FullName | ForEach-Object {
    [IO.Path]::GetRelativePath($directory, $_.FullName) + ' ' + (Get-FileHash -LiteralPath $_.FullName).Hash
  }) -join '|'
}

$prior = Get-CheckedInstaller 'baseline' $env:BASELINE_SHA256 $env:BASELINE_ID
$next = Get-CheckedInstaller 'candidate' $env:CANDIDATE_SHA256 $env:CANDIDATE_ID
. "$PSScriptRoot/runtime-check.ps1"
Confirm-ComposerRuntime $next.path
Confirm-ComposerUpgrade $prior $next
$scenario = Get-ComposerUpgradeScenario $prior.commit $next.commit
Write-Output "Upgrade scenario $scenario"
Install-Candidate $prior
Test-DesktopLaunch
Test-Workspace 'seed'
$before = Get-WorkspaceManifest $workspace
if (!$before.Contains('blueprints.sqlite ')) { throw 'Workspace missing database' }
Copy-Item -LiteralPath $workspace -Destination "$test/backup" -Recurse -Force
if ((Get-WorkspaceManifest "$test/backup") -cne $before) { throw 'Backup mismatch' }
# Also exercise both historical managed names on the disposable runner.
# Seed the preference only. This runner has no account or Studio credentials.
$owned = if (Test-Path $shortcut) { $shortcut } elseif (Test-Path $previous) { $previous } else { $legacy }
foreach ($name in $previous,$legacy) {
  if (!(Test-Path $name)) { Copy-Item -LiteralPath $owned -Destination $name }
}
New-ItemProperty -LiteralPath $registration -Name RememberStudio -PropertyType DWord -Value 1 -Force | Out-Null
Install-Candidate $next
if ((Get-ItemPropertyValue $registration RememberStudio) -ne 1) { throw 'Setup changed Studio preference' }
if (!(Test-Path $shortcut) -or (Test-Path $previous) -or (Test-Path $legacy) -or
    (Get-ItemPropertyValue $registration DisplayName) -cne 'Company Composer Alpha') {
  throw 'Start menu or installed name migration failed'
}
if ((Get-WorkspaceManifest $workspace) -cne $before) { throw 'Setup changed workspace files' }
Write-Output 'Verified byte-identical backup and workspace across Setup'
Test-DesktopLaunch
Test-Workspace 'verify'
Test-Workspace 'change'
Test-Workspace 'reopen'
if ((Get-WorkspaceManifest $workspace) -ceq $before) { throw 'Expected a post-backup edit' }
if ((Resolve-Path -LiteralPath $workspace).Path -ne (Join-Path $env:LOCALAPPDATA 'ProcessBlueprintComposer\workspace')) {
  throw 'Unexpected workspace path'
}
Move-Item -LiteralPath $workspace -Destination "$test/changed"
Copy-Item -LiteralPath "$test/backup" -Destination $workspace -Recurse -Force
if ((Get-WorkspaceManifest $workspace) -cne $before) { throw 'Restored workspace mismatch' }
Test-DesktopLaunch
Test-Workspace 'verify'
Write-Output 'Restored pre-upgrade workspace and verified portfolio and records on the newer desktop'

# Exercise the real uninstaller only in the empty hosted profile checked above.
# No generic key presses or silent removal option. Only invoke a button inside
# the exact dialog owned by the verified child process on this test runner.
Add-Type -AssemblyName UIAutomationClient
function Test-RegisteredRemoval([ValidateSet('Yes','No')][string]$choice) {
  $exe = Join-Path $root 'Remove.exe'
  $registered = Get-ItemPropertyValue -LiteralPath $registration -Name UninstallString
  if ($registered -cne ('"' + $exe + '" /remove') -or
      (Get-FileHash -LiteralPath $exe).Hash -cne (Get-FileHash -LiteralPath "$root/current/Composer.exe").Hash) {
    throw 'Unexpected uninstaller registration or launcher'
  }
  $child = Start-Process -FilePath $exe -ArgumentList '/remove' -WindowStyle Hidden -PassThru
  $byProcess = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $child.Id)
  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  do {
    Start-Sleep -Milliseconds 250
    if ($child.HasExited) { throw 'Uninstaller exited before confirmation' }
    $dialog = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst(
      [System.Windows.Automation.TreeScope]::Children, $byProcess)
  } until ($dialog -or [DateTime]::UtcNow -ge $deadline)
  if (!$dialog -or $dialog.Current.Name -cne 'Company Composer' -or $dialog.Current.ClassName -cne '#32770') {
    throw 'Expected Company Composer removal dialog'
  }
  $controls = $dialog.FindAll([System.Windows.Automation.TreeScope]::Children, $byProcess)
  $message = "Remove Company Composer? Your processes will stay in $workspace"
  $prompt = @($controls | Where-Object { $_.Current.Name -ceq $message })
  $id = if ($choice -ceq 'Yes') { '6' } else { '7' }
  $button = @($controls | Where-Object {
    $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and
    $_.Current.AutomationId -ceq $id -and $_.Current.Name.Replace('&','') -ceq $choice
  })
  if ($prompt.Count -ne 1 -or $button.Count -ne 1 -or $child.HasExited) {
    throw "Unrecognized removal prompt or missing $choice button"
  }
  $button[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  if (!$child.WaitForExit(90000) -or $child.ExitCode) { throw "Removal response $choice failed" }
}

$preserved = Get-WorkspaceManifest $workspace
Test-RegisteredRemoval 'No'
if (!(Test-Path $shortcut) -or !(Test-Path $studioEntry) -or
    (Get-ItemPropertyValue $registration RememberStudio) -ne 1 -or
    (Get-WorkspaceManifest $workspace) -cne $preserved) { throw 'Cancellation changed the installation' }
Write-Output 'Verified cancellation kept registration, shortcuts, preference and workspace'
Test-RegisteredRemoval 'Yes'
foreach ($path in $registration,$shortcut,$studioEntry,$previous,$legacy,"$root/current") {
  if (Test-Path -LiteralPath $path) { throw "Uninstall left $path" }
}
if ((Get-WorkspaceManifest $workspace) -cne $preserved) { throw 'Uninstall changed workspace files' }
Write-Output 'Registered removal cleared runtime, shortcuts and registration with byte-identical workspace'
Install-Candidate $next
if ((Get-Item $registration).GetValue('RememberStudio') -ne $null -or
    (Get-WorkspaceManifest $workspace) -cne $preserved) { throw 'Reinstall changed workspace or opted in to sign-in' }
Test-DesktopLaunch
Test-Workspace 'verify'
Write-Output 'Reinstalled and reopened saved designs after registered removal'
