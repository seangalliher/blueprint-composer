$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/build-record.ps1"
$release = '0.1.0-alpha.34'
$localRecord = New-ComposerBuildRecord -Release $release -Run $null
if ($localRecord.source -cne 'local' -or $localRecord.Count -ne 3) {throw 'Local identity leaked'}
$sample = @{
  repository = 'example/composer'; commit = 'a' * 40; head = 'a' * 40
  id = '4321'; attempt = '2'; ref = 'refs/heads/main'; ignored = 'private'
}
$branchRecord = New-ComposerBuildRecord $release $sample
if ($branchRecord.tag -or $branchRecord.ignored -or $branchRecord.runId -cne '4321') {throw 'Unexpected branch identity'}
$sample.ref = "refs/tags/checks/windows/$release/1"
$tagRecord = New-ComposerBuildRecord $release $sample | ConvertTo-Json | ConvertFrom-Json
if ($tagRecord.tag -cne "checks/windows/$release/1" -or $tagRecord.commit -cne $sample.commit) {throw 'Tag missing'}
foreach ($invalid in @(
  @{head = 'b' * 40}, @{id = ''}, @{attempt = '0'}, @{repository = 'https://example.org/path'},
  @{ref = 'refs/tags/checks/windows/0.1.0-alpha.35/1'}, @{ref = "refs/tags/checks/windows/$release/0"}
)) {
  $bad = $sample.Clone()
  foreach ($key in $invalid.Keys) { $bad[$key] = $invalid[$key] }
  $refused = $false
  try { $null = New-ComposerBuildRecord $release $bad } catch { $refused = $true }
  if (!$refused) {throw 'Invalid identity accepted'}
}
Write-Output 'Verified local, branch and tagged build identities and six refusals'
foreach ($record in @($localRecord, $branchRecord, $tagRecord)) {
  $guide = Get-ComposerWindowsGuide $record
  $root = if ($record.source -ceq 'local') { 'seangalliher/blueprint-composer/blob/main' } else { "example/composer/blob/$($sample.commit)" }
  foreach ($link in @('alpha-preview.md#finance-sandbox-registration','alpha-preview.md#two-starting-points','invoice-pilot.md#connected-pilot--read-only-finance-check')) {
    if (!$guide.Contains("](https://github.com/$root/docs/$link)")) { throw "Missing guide link $link" }
  }
  if ($guide -match '\]\((?!https://)' -or !$guide.Contains('https://www.npmjs.com/package/@microsoft/copilot-studio-mcp')) {
    throw 'Installed guide links must work outside the repository'
  }
}
Write-Output 'Checked installed guide links for local, branch and tagged builds'
