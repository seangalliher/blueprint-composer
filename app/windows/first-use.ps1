# Generate facilitator materials only. Never launch Setup or copy a workspace.
[CmdletBinding(DefaultParameterSetName='Prepare')]
param(
  [Parameter(Mandatory)][string]$Folder,
  [Parameter(Mandatory)][string]$RunId,
  [Parameter(Mandatory)][string]$Digest,
  [Parameter(Mandatory,ParameterSetName='Prepare')][string]$Destination,
  [Parameter(Mandatory,ParameterSetName='Verify')][switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/release-check.ps1"
if ($RunId -cnotmatch '^[1-9][0-9]{0,18}\z') { throw 'Invalid CI run number' }
if (!$CheckOnly -and (Test-Path -LiteralPath $Destination)) { throw 'Use a new study folder to protect existing records' }
$run = gh api "repos/seangalliher/blueprint-composer/actions/runs/$RunId" | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Cannot verify CI run' }
$version = (Get-Content -LiteralPath "$Folder/composer.build.json" -Raw | ConvertFrom-Json).version
$notes = Get-ComposerReleaseNotes $run $RunId $Digest $version $Folder
. "$PSScriptRoot/runtime-check.ps1"
Confirm-ComposerRuntime "$Folder/ProcessBlueprintComposer-$version-win-x64.exe"
# A CI run can still be green after a new advisory. Audit the installer commit,
# never substitute the current checkout's dependencies for an earlier build.
. "$PSScriptRoot/audit-candidate.ps1"
Confirm-ComposerDependencies $run.head_sha
$checked = [DateTime]::UtcNow.ToString('yyyy-MM-dd HH:mm',[Globalization.CultureInfo]::InvariantCulture)
$build = $run.head_sha.Substring(0,12)
if ($CheckOnly) {
  Write-Output "Verified installer identity, bundled Node files and production npm and Cargo audits for $build at $checked UTC. No materials changed."
  Write-Output "CI run $RunId, attempt $($run.run_attempt). Installer SHA-256 $Digest"
  Write-Output "Compare these values with Expected SHA-256 in Session.html and the independent study record before starting."
  return
}
$template = Get-Content -LiteralPath "$PSScriptRoot/first-use.template.html" -Raw
$product = Get-ComposerProductName $run.head_sha
$template = $template.Replace('Company Composer',$product).Replace('COMPANY COMPOSER',$product.ToUpperInvariant())
$css = Get-Content -LiteralPath "$PSScriptRoot/../src/index.css" -Raw
$theme = [regex]::Match($css,':root\s*\{[^}]+\}').Value
if (!$theme -or $theme.Contains('<')) { throw 'Check the app theme' }
$html = $template.Replace('{{audit}}',$checked).Replace('{{theme}}',$theme).Replace('{{version}}',$version).Replace('{{build}}',$build).Replace('{{commit}}',$run.head_sha).
  Replace('{{run}}',$RunId).Replace('{{attempt}}',"$($run.run_attempt)").Replace('{{digest}}',$Digest)
if ($html.Contains('{{')) { throw 'Incomplete first-use template' }
$out = New-Item -ItemType Directory -Path $Destination
Set-Content -LiteralPath (Join-Path $out.FullName 'Session.html') -Value $html
Set-Content -LiteralPath (Join-Path $out.FullName 'Release-review.md') -Value $notes
Copy-Item -LiteralPath "$PSScriptRoot/../../docs/implementation/first-use-check.md" -Destination $out.FullName
Copy-Item -LiteralPath "$PSScriptRoot/../../docs/implementation/impact-study.md" -Destination $out.FullName
Set-Content -LiteralPath (Join-Path $out.FullName 'Returns.txt') -Value 'The clerk checks evidence. A manager must approve the return.'
Write-Output "Facilitator materials for $build at $($out.FullName). No installer copied."
