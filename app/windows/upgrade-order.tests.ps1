$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/release-check.ps1"
function Assert-UpgradeRefused($First, $Second, $Reason) {
  try { Confirm-ComposerUpgrade $First $Second } catch {
    if ($_.Exception.Message -notlike $Reason) { throw }
    return
  }
  throw "Expected failure $Reason"
}
$prior = @{version='0.1.0-alpha.34';commit=(git rev-parse HEAD~1);record='first'}
$next = @{version='0.1.0-alpha.34';commit=(git rev-parse HEAD);record='second'}
Confirm-ComposerUpgrade $prior $next
Assert-UpgradeRefused $prior $prior 'Candidate commit is unchanged'
Assert-UpgradeRefused $next $prior 'Candidate must descend*'
$next.version = '0.1.0-alpha.33'
Assert-UpgradeRefused $prior $next 'Candidate version would downgrade*'
$next.version = $prior.version
$prior.record = $null
Assert-UpgradeRefused $prior $next 'Missing required build record'
$prior.version = '0.1.0-alpha.33'
Confirm-ComposerUpgrade $prior $next
$next.record = $null
Assert-UpgradeRefused $prior $next 'Missing required build record'
$next.commit = 'invalid'
Assert-UpgradeRefused $prior $next 'Invalid upgrade identity'
$links = '99973f54ef2fb6d5523974f3927d5dcc949e066c'
$review = 'dad209da100601fc509d2a822c60aa2e44b9a1d8'
if ((Get-ComposerUpgradeScenario $links $review) -cne 'mapping') {throw 'Missing mapping coverage'}
if ((Get-ComposerUpgradeScenario (git rev-parse "$links^") $review) -cne 'portfolio') {throw 'Incompatible baseline'}
if ((Get-ComposerUpgradeScenario $links $links) -cne 'portfolio') {throw 'Incompatible target'}
Write-Output 'Verified same-Alpha and cross-Alpha ordering and six refusals'
