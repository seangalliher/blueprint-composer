# Validate the reviewed main build before Windows runs the installer.
function Confirm-ComposerRun($Run, [string]$RunId) {
  if ("$($Run.id)" -cne $RunId -or $Run.path -cne '.github/workflows/ci.yml' -or
      $Run.conclusion -cne 'success' -or $Run.event -cne 'push' -or $Run.head_branch -cne 'main' -or
      $Run.head_sha -cnotmatch '^[a-f0-9]{40}\z' -or
      $Run.head_repository.full_name -cne 'seangalliher/blueprint-composer') {
    throw 'Expected successful Composer CI on main'
  }
}

function Confirm-ComposerCandidate {
  param($Run, [string]$RunId, [string]$Digest, [string]$Version, [string]$Folder)
  if ($Version -cnotmatch '^[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+\z' -or
      $RunId -cnotmatch '^[1-9][0-9]{0,18}\z' -or $Digest -cnotmatch '^[a-f0-9]{64}\z') {
    throw 'Invalid candidate parameters'
  }
  Confirm-ComposerRun $Run $RunId
  $name = "ProcessBlueprintComposer-$Version-win-x64.exe"
  $files = @(Get-ChildItem -LiteralPath $Folder -Filter '*.exe')
  if ($files.Count -ne 1 -or $files[0].Name -cne $name -or
      (Get-FileHash -LiteralPath $files[0].FullName).Hash.ToLowerInvariant() -cne $Digest -or
      (Get-Content -LiteralPath "$Folder/SHA256SUMS.txt" -Raw).TrimEnd() -cne "$Digest  $name") {
    throw 'Installer or checksum differs from the reviewed candidate'
  }
  $record = Get-Content -LiteralPath "$Folder/composer.build.json" -Raw | ConvertFrom-Json
  if ($record.source -cne 'actions' -or $record.version -cne $Version -or
      $record.repository -cne $Run.head_repository.full_name -or $record.commit -cne $Run.head_sha -or
      $record.runId -cne $RunId -or $record.attempt -cne "$($Run.run_attempt)" -or
      $record.unsigned -isnot [bool] -or !$record.unsigned -or $record.tag) {
    throw 'Unexpected candidate identity'
  }
}

function Get-ComposerChecksumInstructions {
  param([string]$Digest, [string]$Name)
  $block = @'
```powershell
$expected = '{0}'
$file = '.\{1}'
if ((Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash -ne $expected) {{
  throw 'Checksum mismatch. Do not run Setup.'
}} else {{
  'Installer matches the reviewed SHA-256.'
}}
```
'@
  $block -f $Digest,$Name
}

# Only the previously selected first-use installer keeps the preview name.
function Get-ComposerProductName([string]$Commit) {
  if (Get-ComposerStudyChecks $Commit) { return 'Blueprint Composer' }
  return 'Company Composer'
}

# Derive the copy for maintainers from the same installer and build record
# that passed the rehearsal. Nothing is posted or uploaded here.
function Get-ComposerReleaseNotes {
  param($Run, [string]$RunId, [string]$Digest, [string]$Version, [string]$Folder)
  Confirm-ComposerCandidate $Run $RunId $Digest $Version $Folder
  $attempt = "$($Run.run_attempt)"
  if ($attempt -cnotmatch '^[1-9][0-9]*\z') { throw 'Invalid build attempt' }
  $repo = 'https://github.com/seangalliher/blueprint-composer'
  $tree = "$repo/blob/$($Run.head_sha)"
  $name = "ProcessBlueprintComposer-$Version-win-x64.exe"
  $copy = @'
## Company Composer {0} for Windows x64

Upgrading from Blueprint Composer or Process Blueprint Composer? Setup
keeps your workspace. Open **Company Composer** from Start.

Your supplier billed for ten units. The warehouse received eight. Use the
[invoice example]({1}/docs/first-blueprint.md) to decide what an agent
should check and where a person needs to review the discrepancy.

### Before installing

This Alpha installer is **unsigned**. Follow your organization's software
policy. Download `{2}` from the release assets. In the folder where you
saved it, run this PowerShell check. It only reads the file.

{3}

Stop if the command fails. A match checks file integrity and does not verify
the publisher. Compare with the digest in the [release review]({4}/issues/21).

### Try it locally

Run Setup as your normal Windows user with WebView2 installed. Leave the
Studio connector unchecked for local design. Open the invoice example,
change the reviewer and save your own copy. Reopen it to check your work.

For connected testing, review the [setup requirements]({1}/app/windows/README.md)
and [supported workflows]({1}/docs/alpha-preview.md). The optional Microsoft
connector downloads separately. A local design never activates a workflow.

[Explore more blueprints](https://composerblueprints.com/#explorer) or
[share feedback]({4}/issues). Leave out business records, credentials and tenant details.

[Source commit]({4}/commit/{5}) · [Build {6}, attempt {7}]({4}/actions/runs/{6}/attempts/{7})
'@
  if (Get-ComposerStudyChecks $Run.head_sha) {
    $copy = $copy.Replace('Company Composer','Blueprint Composer').Replace('Upgrading from Blueprint Composer or Process Blueprint Composer?', 'Upgrading from Process Blueprint Composer?')
  }
  $instructions = Get-ComposerChecksumInstructions $Digest $name
  $copy -f $Version,$tree,$name,$instructions,$repo,$Run.head_sha,$RunId,$attempt
}

# Check the generated references even if maintainers edit the surrounding prose.
# Never open a URL from public release text.
function Confirm-ComposerReferences([string]$Body, [string]$Commit, $Run, [switch]$Complete) {
  $seen = @{}
  $repo = 'https://github.com/seangalliher/blueprint-composer'
  $tree = "$repo/blob/$Commit"
  $build = "Build $($Run.id), attempt $($Run.run_attempt)"
  $expected = @{
    'Explore more blueprints' = 'https://composerblueprints.com/#explorer'
    'share feedback' = "$repo/issues"
    'invoice example' = "$tree/docs/first-blueprint.md"
    'setup requirements' = "$tree/app/windows/README.md"
    'supported workflows' = "$tree/docs/alpha-preview.md"
    'Source commit' = "$repo/commit/$Commit"
    'release review' = "$repo/issues/21"
    $build = "$repo/actions/runs/$($Run.id)/attempts/$($Run.run_attempt)"
  }
  foreach ($link in [regex]::Matches($Body,'\[([^\]\r\n]+)\]\(([^)\r\n]*)\)')) {
    $label = $link.Groups[1].Value
    $target = $link.Groups[2].Value
    if ($expected.ContainsKey($label)) {
      if ($target -cne $expected[$label]) { throw 'Release reference differs from the reviewed build' }
      $seen[$label] = $true
    } elseif ($label -match '^Build [0-9]+, attempt ') {
      throw 'Release reference lists a different build or attempt'
    }
  }
  if ($Complete -and $seen.Count -ne $expected.Count) { throw 'Release reference missing in generated notes' }
}

# Check the exact Git objects used by release readers, even when main has moved on.
function Confirm-ComposerGuide([string]$Commit, [string]$Version) {
  if ($Commit -cnotmatch '^[0-9a-f]{40}\z') { throw 'Invalid guide commit' }
  $setup = git show "${Commit}:app/windows/README.md"
  if ($LASTEXITCODE -or !($setup -join "`n").Contains("ProcessBlueprintComposer-$Version-win-x64.exe")) {
    throw 'Guide installer name differs from the reviewed version'
  }
  $guide = git show "${Commit}:docs/first-blueprint.md"
  if ($LASTEXITCODE -or !$guide) { throw 'Missing first blueprint walkthrough' }
  $preview = git show "${Commit}:docs/alpha-preview.md"
  if ($LASTEXITCODE -or !$preview) { throw 'Missing Alpha guide' }
  $anchors = foreach ($line in $preview) {
    if ($line -match '^#{1,6} +(.+)$') { ($Matches[1].Trim().ToLowerInvariant() -replace '[^a-z0-9 -]','').Replace(' ','-') }
  }
  foreach ($link in [regex]::Matches(($guide -join "`n"),'\]\(([^)]+)\)')) {
    $path = $link.Groups[1].Value
    if ($path -cin 'https://composerblueprints.com/#explorer','https://github.com/seangalliher/process-blueprints#contribute') { continue }
    if ($path -cmatch '^alpha-preview\.md#([a-z0-9-]+)$') {
      if ($anchors -cnotcontains $Matches[1]) { throw 'Missing Alpha guide section' }
    } elseif ($path -cmatch '^images/[a-zA-Z0-9_-]+\.png$') {
      $kind = git cat-file -t "${Commit}:docs/$path"
      if ($LASTEXITCODE -or $kind -cne 'blob') { throw 'Missing walkthrough image' }
    } else { throw 'Review new walkthrough link before release' }
  }
}

function Confirm-ComposerRelease {
  param($Release, [string]$Version, [string]$Commit, [string]$TagCommit, [string]$Digest, $Run)
  $tag = "v$Version"
  if ($Release.tag_name -cne $tag -or $Release.draft -ne $false -or !$Release.published_at -or
      $TagCommit -cne $Commit -or $Release.body -notmatch '\bunsigned\b') {
    throw 'Check published version, source commit and unsigned disclosure'
  }
  $names = @("ProcessBlueprintComposer-$Version-win-x64.exe",'SHA256SUMS.txt','composer.build.json')
  # Never evaluate release text. Check the published helper as text against
  # the reviewed bytes. A maintainer may also publish prose without a helper.
  $body = ([string]$Release.body).Replace("`r`n","`n")
  if ($Digest -cnotmatch '^[a-f0-9]{64}\z') {throw 'Missing reviewed installer digest'}
  $expected = (Get-ComposerChecksumInstructions $Digest $names[0]).Replace("`r`n","`n")
  $withoutHelper = $body.Replace($expected,'')
  if ($withoutHelper -match 'Get-FileHash|\$expected\s*=|Installer matches the reviewed SHA-256' -or
      $body.IndexOf($expected,[StringComparison]::Ordinal) -ne $body.LastIndexOf($expected,[StringComparison]::Ordinal)) {
    throw 'Installer instructions differ from the reviewed checksum check'
  }
  foreach ($line in $withoutHelper.Split("`n")) {
    if ($line -notmatch 'installer|\.exe|sha-?256') {continue}
    foreach ($hash in [regex]::Matches($line,'(?i)\b[a-f0-9]{64}\b')) {
      if ($hash.Value -ne $Digest) {throw 'Installer instructions list a different checksum'}
    }
  }
  Confirm-ComposerReferences $body $Commit $Run
  if (@($Release.assets).Count -ne $names.Count) {throw 'Unexpected public assets'}
  foreach ($name in $names) {
    $url = "https://github.com/seangalliher/blueprint-composer/releases/download/$tag/$name"
    $matching = @($Release.assets | Where-Object {
      $_.name -ceq $name -and $_.browser_download_url -ceq $url -and $_.state -ceq 'uploaded'
    })
    if ($matching.Count -ne 1) {throw "Missing or mismatched public asset $name"}
    if ($name -ceq $names[0] -and $matching[0].digest -and $matching[0].digest -cne "sha256:$Digest") {
      throw 'Installer asset digest differs from the reviewed checksum'
    }
  }
}

# The pinned first-use build predates changes to the library and Home.
# Only these two reviewed scripts may come from history. Never load tests
# selected by a run ID, an arbitrary input commit or a failed assertion.
function Get-ComposerStudyChecks([string]$Commit) {
  if ($Commit -cne 'cae92cb876870be0abb7bf686e6f0335a61fd069') {return}
  return [ordered]@{
    'home-smoke.mjs' = '1383b10848ac5a8adcffb5cf610c313ce0fa4f302bddcda5c40bc11e9df75751'
    'collection-smoke.mjs' = '52a3f5230d6894e84d05a16bf23c5a27e0dd9fc2e8a4d92785ef48839504509d'
  }
}

function Write-ComposerStudyCheck([string]$Commit, [string]$File, [string]$Folder) {
  $checks = Get-ComposerStudyChecks $Commit
  if (!$checks -or $File -cnotin $checks.Keys) {throw 'Unexpected study check'}
  if ($PSVersionTable.PSVersion -lt [version]'7.4') {throw 'Binary Git output requires PowerShell 7.4'}
  $repo = Split-Path (Split-Path $PSScriptRoot)
  $path = Join-Path $Folder "study-$File"
  if (Test-Path -LiteralPath $path) {throw 'Study check already present'}
  git -C $repo show "${Commit}:app/windows/$File" > $path
  if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant() -cne $checks[$File]) {
    throw 'Study check failed integrity verification'
  }
}

# Installer versions alone cannot distinguish the offline and earlier Alpha 34 builds.
# Require a full main checkout so missing history cannot silently reduce coverage.
function Test-ComposerBundledDesigner([string]$Commit) {
  $first = 'b025f2e8a12e8df02c3fc2dacd8a9a9c81d2a133'
  if ($Commit -cnotmatch '^[a-f0-9]{40}\z') { throw 'Invalid candidate commit' }
  $shallow = git rev-parse --is-shallow-repository
  if ($LASTEXITCODE -or $shallow -cne 'false') { throw 'Incomplete release history' }
  git merge-base --is-ancestor $Commit HEAD
  if ($LASTEXITCODE) { throw 'Candidate outside checked main history' }
  git merge-base --is-ancestor $first $Commit
  if ($LASTEXITCODE -eq 0) { return $true }
  git merge-base --is-ancestor $Commit $first
  if ($LASTEXITCODE) { throw 'Cannot classify candidate setup' }
  return $false
}

# The older installers can still run the original portfolio scenario.
function Get-ComposerUpgradeScenario([string]$BaseCommit, [string]$NewCommit) {
  $links = '99973f54ef2fb6d5523974f3927d5dcc949e066c'
  $review = 'dad209da100601fc509d2a822c60aa2e44b9a1d8'
  if ((git rev-parse --is-shallow-repository) -cne 'false') { throw 'Incomplete upgrade history' }
  $scenario = 'mapping'
  foreach ($pair in @(@($links,$BaseCommit),@($review,$NewCommit))) {
    if ($pair[1] -cnotmatch '^[a-f0-9]{40}\z') { throw 'Invalid upgrade commit' }
    git merge-base --is-ancestor $pair[0] $pair[1]
    if ($LASTEXITCODE -eq 0) { continue }
    git merge-base --is-ancestor $pair[1] $pair[0]
    if ($LASTEXITCODE) { throw 'Cannot classify upgrade history' }
    $scenario = 'portfolio'
  }
  return $scenario
}

# Called only from the full-history checkout used by the upgrade rehearsal.
function Confirm-ComposerUpgrade($Prior, $Next) {
  foreach ($build in $Prior, $Next) {
    if ($build.commit -cnotmatch '^[a-f0-9]{40}\z' -or
        $build.version -cnotmatch '^[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+\z') {
      throw 'Invalid upgrade identity'
    }
  }
  $from = [version]$Prior.version.Replace('-alpha.', '.')
  $to = [version]$Next.version.Replace('-alpha.', '.')
  if ($to -lt $from) { throw 'Candidate version would downgrade Composer' }
  if (!$Next.record -or ($from -eq $to -and !$Prior.record)) {
    throw 'Missing required build record'
  }
  if ($Prior.commit -ceq $Next.commit) { throw 'Candidate commit is unchanged' }
  git merge-base --is-ancestor $Prior.commit $Next.commit
  if ($LASTEXITCODE -ne 0) { throw 'Candidate must descend from baseline' }
  git merge-base --is-ancestor $Next.commit HEAD
  if ($LASTEXITCODE -ne 0) { throw 'Candidate must be on the checked main history' }
}
