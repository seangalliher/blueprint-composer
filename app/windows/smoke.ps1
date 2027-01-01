# This test installs only on a disposable Windows runner, never over an existing profile.
param(
  [string]$ExpectedCommit=$env:GITHUB_SHA,
  [string]$ExpectedRun=$env:GITHUB_RUN_ID,
  [string]$ExpectedAttempt=$env:GITHUB_RUN_ATTEMPT,
  [switch]$BundledDesigner,
  [switch]$CheckJourneys
)
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'ProcessBlueprintComposer'
if ($env:GITHUB_ACTIONS -ne 'true' -or (Test-Path $root)) {throw 'Requires a clean Windows Actions worker'}
$installer=(Resolve-Path 'build/ProcessBlueprintComposer-*-win-x64.exe').Path
. "$PSScriptRoot/release-check.ps1"
$product = Get-ComposerProductName $ExpectedCommit
if ([Diagnostics.FileVersionInfo]::GetVersionInfo($installer).ProductName -cne $product) {throw 'Installer name mismatch'}
$release=[Diagnostics.FileVersionInfo]::GetVersionInfo($installer).ProductVersion
if ($release -cnotmatch '^\d+\.\d+\.\d+-alpha\.\d+$') {throw 'Invalid installer product version'}
$name="ProcessBlueprintComposer-$release-win-x64.exe"
if ([IO.Path]::GetFileName($installer) -cne $name) {throw 'Installer filename mismatch'}
$checksum=(Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash.ToLowerInvariant()
if ((Get-Content -Raw -LiteralPath 'build/SHA256SUMS.txt').TrimEnd() -cne "$checksum  $name") {throw 'Installer checksum mismatch'}
$checkBundle = $BundledDesigner -or $ExpectedRun -ceq $env:GITHUB_RUN_ID
# Setup uses an empty staging cache. Limit npm to that cache only during
# local setup. Restore its initial state before adding the optional connector.
$priorOffline = $env:NPM_CONFIG_OFFLINE
try {
  if ($checkBundle) { $env:NPM_CONFIG_OFFLINE = 'true' }
  $run=Start-Process -FilePath $installer -ArgumentList '/quiet-local' -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput "$env:RUNNER_TEMP/setup-out.log" -RedirectStandardError "$env:RUNNER_TEMP/setup-err.log"
} finally {
  $env:NPM_CONFIG_OFFLINE = $priorOffline
}
Get-Content "$env:RUNNER_TEMP/setup-out.log","$env:RUNNER_TEMP/setup-err.log"
if ($run.ExitCode) {throw "Setup failed with exit $($run.ExitCode)"}
$link=Join-Path ([Environment]::GetFolderPath('Programs')) "$product.lnk"
$exe=(New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath
if ($exe -ne (Join-Path $root 'current\Composer.exe')) {throw 'Start menu target mismatch'}

foreach ($entry in 'Process Blueprint Composer','Blueprint Composer','Company Composer') {
  if ($entry -cne $product -and (Test-Path (Join-Path ([Environment]::GetFolderPath('Programs')) "$entry.lnk"))) { throw 'Duplicate Start entry' }
}
$studioLink = Join-Path ([Environment]::GetFolderPath('Programs')) 'Composer Studio sign-in.lnk'
$settings = (New-Object -ComObject WScript.Shell).CreateShortcut($studioLink)
if (!(Test-Path $studioLink) -or $settings.TargetPath -ne $exe -or $settings.Arguments -cne '/studio') {throw 'Studio preference shortcut mismatch'}
$prefKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ProcessBlueprintComposer'
if ($null -ne (Get-Item $prefKey).GetValue('RememberStudio')) {throw 'Setup must not opt in'}
$installedRecord = Get-Content -Raw -LiteralPath "$root/current/composer.build.json"
if ($installedRecord -cne (Get-Content -Raw -LiteralPath 'build/composer.build.json')) {throw 'Build record differs'}
$identity = $installedRecord | ConvertFrom-Json
if ($identity.source -cne 'actions' -or $identity.version -cne $release -or
    $identity.commit -cne $ExpectedCommit -or $identity.repository -cne $env:GITHUB_REPOSITORY -or
    $identity.runId -cne $ExpectedRun -or $identity.attempt -cne $ExpectedAttempt -or
    $identity.unsigned -ne $true -or (Get-AuthenticodeSignature -LiteralPath $installer).Status -ne 'NotSigned') {
  throw 'Unexpected installer identity or signature status'
}
if ($env:GITHUB_REF_TYPE -ceq 'tag' -and $identity.tag -cne $env:GITHUB_REF_NAME) {throw 'Installed tag mismatch'}
Write-Output "Verified installed build $($identity.commit) from run $($identity.runId) attempt $($identity.attempt)"
# Rehearsals can also install older candidates that predate revision-specific links.
if ($ExpectedRun -ceq $env:GITHUB_RUN_ID) {
  $guide = Get-Content -LiteralPath "$root/current/README.md" -Raw -Encoding UTF8
  $links = "https://github.com/$($identity.repository)/blob/$ExpectedCommit/docs/"
  if (!$guide.Contains($links+'alpha-preview.md#two-starting-points') -or
      !$guide.Contains($links+'invoice-pilot.md#connected-pilot--read-only-finance-check') -or
      $guide -match '\]\((?!https://)') {throw 'Installed guide has missing or relative links'}
  Write-Output 'Verified installed walkthrough links against the build commit'
}
$registration='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ProcessBlueprintComposer'
if ((Get-ItemPropertyValue -LiteralPath $registration -Name DisplayName) -cne "$product Alpha") {throw 'Installed name mismatch'}
if ((Get-ItemPropertyValue -LiteralPath $registration -Name DisplayVersion) -cne $release) {throw 'Installed version mismatch'}
if ((Get-Content -Raw -LiteralPath "$root/current/composer.install") -cne $release) {throw 'Install marker mismatch'}
if ([Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion -cne $release) {throw 'Installed launcher mismatch'}
if ([Diagnostics.FileVersionInfo]::GetVersionInfo("$root\current\composer-desktop.exe").ProductVersion -cne $release) {throw 'Installed desktop version mismatch'}
Write-Output "Verified $release installer, checksum, launcher, desktop, registration and install marker"
if (!(Select-String -LiteralPath "$root/current/RUST-NOTICES.txt" -Pattern '^Package tauri 2\.')) {throw 'Native notices missing'}
$appNotices = Get-Content -Raw -LiteralPath "$root/current/THIRD-PARTY-NOTICES.txt"
$locks = (Get-Content package-lock.json -Raw | ConvertFrom-Json -AsHashtable).packages
foreach ($package in $locks.GetEnumerator()) {
  if (!$package.Key -or $package.Value.dev) {continue}
  if (!$appNotices.Contains("Package $($package.Key) $($package.Value.version) · $($package.Value.license)")) {
    throw "Missing notice for $($package.Key)"
  }
}
if ($checkBundle) {
  if ((Get-FileHash "$root/current/app/package-lock.json").Hash -ne (Get-FileHash package-lock.json).Hash) {throw 'Unexpected app lockfile'}
  Push-Location -LiteralPath "$root/current/app"
  try {
    & "$root/current/runtime/node.exe" "$PSScriptRoot/verify-runtime.mjs"
    if ($LASTEXITCODE) {throw 'Installed runtime differs from the application lock'}
  } finally { Pop-Location }
}
if ($checkBundle) {
  . "$PSScriptRoot/verify-notices.ps1"
  Confirm-ComposerNotices $ExpectedCommit "$root/current" $env:RUNNER_TEMP
  Write-Output 'Verified installed dependency inventory and local setup'
}
else { Write-Output 'Legacy setup verified dependency notices only' }
if (Test-Path "$root/current/tools/studio-bridge/node_modules") {throw 'Unexpected connector in local setup'}
foreach($attempt in 1..2) {
  if ($attempt -eq 2) {
    $database = "$root/workspace/blueprints.sqlite"
    $before = (Get-FileHash -LiteralPath $database).Hash
    New-ItemProperty -Path $prefKey -Name RememberStudio -PropertyType DWord -Value 1 | Out-Null
    $upgrade = Start-Process -FilePath $installer -ArgumentList '/quiet' -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput "$env:RUNNER_TEMP/upgrade-out.log" -RedirectStandardError "$env:RUNNER_TEMP/upgrade-err.log"
    if ((Get-Item $prefKey).GetValue('RememberStudio') -ne 1) {throw 'Upgrade lost sign-in preference'}
    Remove-ItemProperty -Path $prefKey -Name RememberStudio
    if ($upgrade.ExitCode) {throw "Adding connector failed with exit $($upgrade.ExitCode)"}
    if ((Get-FileHash -LiteralPath $database).Hash -cne $before) {throw 'Setup changed the local workspace database'}
    if ((Get-Content -Raw -LiteralPath "$root/current/composer.build.json") -cne $installedRecord) {throw 'Reinstall changed the build record'}
    $bridge = Get-Content -Raw -LiteralPath "$root/current/tools/studio-bridge/node_modules/@microsoft/copilot-studio-mcp/package.json" | ConvertFrom-Json
    $bridgeLock = Get-Content -Raw -LiteralPath '../tools/studio-bridge/package-lock.json' | ConvertFrom-Json -AsHashtable
    if ($bridge.version -cne $bridgeLock.packages['node_modules/@microsoft/copilot-studio-mcp'].version) {throw 'Unexpected bridge version'}
    Write-Output "Added connector $($bridge.version) with unchanged workspace database"
  }
  $process=Start-Process -FilePath $exe -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
  if (!$process.WaitForExit(90000) -or $process.ExitCode) {throw 'Installed desktop did not reach Home'}
  if (!(Test-Path "$root/workspace/blueprints.sqlite")) {throw 'Missing workspace'}
  if (Get-NetTCPConnection -LocalPort 48173 -State Listen -ErrorAction SilentlyContinue) {throw 'API still running'}
  if ($attempt -eq 1 -and $CheckJourneys) {
    # Exercise the exact installed package before adding the optional connector.
    $database = "$root/workspace/blueprints.sqlite"
    $beforeJourneys = (Get-FileHash -LiteralPath $database).Hash
    $previous = $env:PBC_A11Y
    try {
      $env:PBC_A11Y = '1'
      . "$PSScriptRoot/release-check.ps1"
      $prefix = ''
      $studyChecks = Get-ComposerStudyChecks $ExpectedCommit
      if ($studyChecks) {
        foreach ($file in $studyChecks.Keys) {
          Write-ComposerStudyCheck $ExpectedCommit $file $PSScriptRoot
        }
        $prefix = 'study-'
        Write-Output "Using reviewed Home and collection checks for first-use build $ExpectedCommit"
      }
      node "windows/${prefix}home-smoke.mjs" --installed
      if ($LASTEXITCODE) {throw 'Installed company Home walkthrough failed'}
      if ($ExpectedRun -ceq $env:GITHUB_RUN_ID -and !$prefix) {
        foreach ($scenario in '--mapping','--starter') {
          node windows/home-smoke.mjs --installed $scenario
          if ($LASTEXITCODE) {throw "Installed Finance walkthrough failed for $scenario"}
        }
      }
      node "windows/${prefix}collection-smoke.mjs" --installed
      if ($LASTEXITCODE) {throw 'Installed invoice collection walkthrough failed'}
      if ($checkBundle) {
        node windows/source-workflow-smoke.mjs --installed --sop-only
        if ($LASTEXITCODE) {throw 'Installed procedure file import failed'}
        Write-Output 'Verified separate procedure file import'
      }
      $mode = if ($env:GITHUB_EVENT_NAME -eq 'pull_request') { '--sop-only' } else { '--download-catalog' }
      # A release rehearsal can target an earlier build without the diagnostics panel.
      $diagnostics = if ($checkBundle) { @('--check-setup','--without-connector','--bundled-procedure') } else { @() }
      node windows/source-workflow-smoke.mjs --installed $mode @diagnostics
      if ($LASTEXITCODE) {throw "Installed source walkthrough failed ($mode)"}
    } finally {
      $env:PBC_A11Y = $previous
    }
    if ((Get-FileHash -LiteralPath $database).Hash -cne $beforeJourneys) {throw 'Walkthrough changed desktop workspace'}
    if (Test-Path "$root/current/tools/studio-bridge/node_modules") {throw 'Walkthrough installed connector'}
    Write-Output "Verified local-only walkthroughs ($mode) with isolated workspaces"
  }
}
Write-Output 'Verified Home launch without and with the Studio connector'

# Older candidate installers filtered all npm flags, including offline. Only
# require this failure probe for installers built by this CI checkout.
if ($ExpectedRun -ceq $env:GITHUB_RUN_ID) {
  $bridgePath = "$root/current/tools/studio-bridge/node_modules/@microsoft/copilot-studio-mcp/package.json"
  $watched = @($database,$exe,$bridgePath,"$root/current/composer.build.json","$root/current/composer-desktop.exe")
  $priorHashes = (Get-FileHash -LiteralPath $watched).Hash -join '|'
  $log = "$env:RUNNER_TEMP/offline-upgrade-error.log"
  try {
    $env:NPM_CONFIG_OFFLINE = 'true'
    $failed = Start-Process -FilePath $installer -ArgumentList '/quiet' -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput "$env:RUNNER_TEMP/offline-upgrade.log" -RedirectStandardError $log
  } finally {
    $env:NPM_CONFIG_OFFLINE = $priorOffline
  }
  if ($failed.ExitCode -ne 1 -or !(Select-String -LiteralPath $log -SimpleMatch 'ENOTCACHED')) {
    throw 'Expected connector reinstall to stop on the empty offline npm cache'
  }
  if (((Get-FileHash -LiteralPath $watched).Hash -join '|') -cne $priorHashes) {
    throw 'Offline failure changed the database, launchers, connector manifest or installed identity'
  }
  $recovered = Start-Process -FilePath $exe -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
  if (!$recovered.WaitForExit(90000) -or $recovered.ExitCode) {throw 'Could not reopen after offline failure'}
  Write-Output 'Verified offline npm refusal, unchanged workspace and Studio installation, and desktop recovery'
}
if (!(Select-String -Path "$root/current/samples/process-documents/source-to-pay/invoice-exception-triage.md" -SimpleMatch 'AP-SOP-014')) {throw 'Missing invoice procedure'}
