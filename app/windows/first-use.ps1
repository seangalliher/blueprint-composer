# Generate facilitator materials only. Never launch Setup or copy a workspace.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Folder,
  [Parameter(Mandatory)][string]$RunId,
  [Parameter(Mandatory)][string]$Digest,
  [Parameter(Mandatory)][string]$Destination
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/release-check.ps1"
if ($RunId -cnotmatch '^[1-9][0-9]{0,18}\z') { throw 'Invalid CI run number' }
if (Test-Path -LiteralPath $Destination) { throw 'Use a new study folder to protect existing records' }
$run = gh api "repos/seangalliher/blueprint-composer/actions/runs/$RunId" | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Cannot verify CI run' }
$version = (Get-Content -LiteralPath "$Folder/composer.build.json" -Raw | ConvertFrom-Json).version
$notes = Get-ComposerReleaseNotes $run $RunId $Digest $version $Folder
$build = $run.head_sha.Substring(0,12)
$template = Get-Content -LiteralPath "$PSScriptRoot/first-use.template.html" -Raw
$product = Get-ComposerProductName $run.head_sha
$template = $template.Replace('Company Composer',$product).Replace('COMPANY COMPOSER',$product.ToUpperInvariant())
$css = Get-Content -LiteralPath "$PSScriptRoot/../src/index.css" -Raw
$theme = [regex]::Match($css,':root\s*\{[^}]+\}').Value
if (!$theme -or $theme.Contains('<')) { throw 'Check the app theme' }
$html = $template.Replace('{{theme}}',$theme).Replace('{{version}}',$version).Replace('{{build}}',$build).Replace('{{commit}}',$run.head_sha).
  Replace('{{run}}',$RunId).Replace('{{attempt}}',"$($run.run_attempt)").Replace('{{digest}}',$Digest)
if ($html.Contains('{{')) { throw 'Incomplete first-use template' }
$out = New-Item -ItemType Directory -Path $Destination
Set-Content -LiteralPath (Join-Path $out.FullName 'Session.html') -Value $html
Set-Content -LiteralPath (Join-Path $out.FullName 'Release-review.md') -Value $notes
Copy-Item -LiteralPath "$PSScriptRoot/../../docs/implementation/first-use-check.md" -Destination $out.FullName
Copy-Item -LiteralPath "$PSScriptRoot/../../docs/implementation/impact-study.md" -Destination $out.FullName
Set-Content -LiteralPath (Join-Path $out.FullName 'Returns.txt') -Value 'The clerk checks evidence. A manager must approve the return.'
Write-Output "Facilitator materials for $build at $($out.FullName). No installer copied."
