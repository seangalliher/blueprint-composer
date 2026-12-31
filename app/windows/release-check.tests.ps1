$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/release-check.ps1"
function Assert-Refused([scriptblock]$Check, [string]$Expected) {
  try { & $Check } catch {
    if ($_.Exception.Message -notlike $Expected) { throw }
    return
  }
  throw "Expected failure $Expected"
}
. "$PSScriptRoot/runtime-check.ps1"
function Test-ComposerRuntimeFixture([string[]]$Names, [string]$Content = 'fixture') {
  $buffer = [IO.MemoryStream]::new()
  try {
    $zip = [IO.Compression.ZipArchive]::new($buffer,'Create',$true)
    try {
      foreach ($name in $Names) {
        $stream = $zip.CreateEntry($name).Open()
        try { $stream.Write([Text.Encoding]::UTF8.GetBytes($Content)) } finally { $stream.Dispose() }
      }
    } finally { $zip.Dispose() }
    $buffer.Position = 0
    $zip = [IO.Compression.ZipArchive]::new($buffer,'Read')
    try {
      $digest = Get-ComposerRuntimeDigest $zip 'runtime/'
      Assert-Refused { Assert-ComposerRuntime $zip } 'Bundled files differ*'
      return $digest
    } finally { $zip.Dispose() }
  } finally { $buffer.Dispose() }
}
$files = @('runtime/node.exe','runtime/npm')
$original = Test-ComposerRuntimeFixture $files
if ((Test-ComposerRuntimeFixture @('runtime\npm','app/index.js','runtime/node.exe')) -cne $original) {
  throw 'Archive order, separator or unrelated file changed runtime identity'
}
if ((Test-ComposerRuntimeFixture $files 'changed') -ceq $original -or
    (Test-ComposerRuntimeFixture @('runtime/node.exe')) -ceq $original -or
    (Test-ComposerRuntimeFixture @('runtime/node.exe','runtime/other')) -ceq $original) {
  throw 'Missed a runtime file change'
}
Assert-Refused { Test-ComposerRuntimeFixture @('runtime/npm') } 'No Node executable*'
Assert-Refused { Test-ComposerRuntimeFixture @('runtime/node.exe','runtime/NODE.EXE') } 'Invalid or duplicate*'
Assert-Refused { Test-ComposerRuntimeFixture @('app/../runtime/node.exe') } 'Noncanonical*'
Assert-Refused { Test-ComposerRuntimeFixture @('Runtime/node.exe') } 'Unexpected runtime directory case'
. "$PSScriptRoot/audit-candidate.ps1"
Assert-Refused { Confirm-ComposerDependencies 'HEAD' } 'Invalid audit source commit'
$audit = '{"auditReportVersion":2,"metadata":{"dependencies":{"prod":2},"vulnerabilities":{"info":0,"low":0,"moderate":1,"high":0,"critical":0,"total":1}}}'
Assert-ComposerAudit ($audit | ConvertFrom-Json -AsHashtable) 0
Assert-Refused { Assert-ComposerAudit ($audit | ConvertFrom-Json -AsHashtable) 1 } 'Candidate audit failed*'
Assert-Refused { Assert-ComposerAudit @{} 0 } 'Incomplete production audit'
foreach ($severity in 'high','critical') {
  $report = $audit | ConvertFrom-Json -AsHashtable
  $report.metadata.vulnerabilities.Remove($severity)
  Assert-Refused { Assert-ComposerAudit $report 0 } 'Incomplete advisory counts'
  $report.metadata.vulnerabilities[$severity] = 1L
  $report.metadata.vulnerabilities.total = 2L
  Assert-Refused { Assert-ComposerAudit $report 0 } 'Review candidate advisories'
}
$cargoLock = @'
version = 4

[[package]]
name = "composer-desktop"
version = "0.1.0-alpha.34"

[[package]]
name = "sample"
version = "1.2.3"
source = "registry+https://github.com/rust-lang/crates.io-index"
'@
$package = @{package=@{name='sample';version='1.2.3';ecosystem='crates.io'}}
$cargo = @{results=@(@{source=@{type='lockfile'};packages=@($package)})}
if ((Assert-ComposerCargoReport $cargoLock $cargo 0) -ne 1) {throw 'Expected one registry crate'}
Assert-Refused { Assert-ComposerCargoReport $cargoLock $cargo 2 } 'Cargo scan reported*'
Assert-Refused { Assert-ComposerCargoReport $cargoLock @{} 0 } 'Incomplete Cargo scan'
Assert-Refused { Assert-ComposerCargoReport ($cargoLock.Replace('registry+','git+')) $cargo 0 } 'Unsupported Cargo source*'
Assert-Refused { Assert-ComposerCargoReport ($cargoLock.Replace('1.2.3','1.2.4')) $cargo 0 } 'Unexpected Cargo package'
$package.vulnerabilities = @(@{id='example'})
Assert-Refused { Assert-ComposerCargoReport $cargoLock $cargo 0 } 'Review Cargo advisories'
$package.Remove('vulnerabilities')
$cargo.results[0].packages = @($package,$package)
Assert-Refused { Assert-ComposerCargoReport $cargoLock $cargo 0 } 'Unexpected Cargo package'
$cargo.results[0].packages = @()
Assert-Refused { Assert-ComposerCargoReport $cargoLock $cargo 0 } 'Incomplete Cargo scan'

Assert-Refused { Test-ComposerBundledDesigner 'HEAD' } 'Invalid candidate commit'
Assert-Refused { Test-ComposerBundledDesigner ('0' * 40) 2>$null } 'Candidate outside*'
if (Test-ComposerBundledDesigner 'd11a188afe463eb018e70d98a04fa6c5b840b36a') { throw 'Legacy installer misclassified' }
foreach ($commit in 'b025f2e8a12e8df02c3fc2dacd8a9a9c81d2a133',(git rev-parse HEAD)) {
  if (!(Test-ComposerBundledDesigner $commit)) { throw 'Missing bundled installer checks' }
}
$folder = [IO.Directory]::CreateTempSubdirectory('composer-check-').FullName
try {
  $studyCommit = 'cae92cb876870be0abb7bf686e6f0335a61fd069'
  if (Get-ComposerStudyChecks ('a' * 40)) {throw 'Unexpected historical walkthrough'}
  Assert-Refused { Write-ComposerStudyCheck $studyCommit 'other.mjs' $folder } 'Unexpected study check'
  Assert-Refused { Write-ComposerStudyCheck ('a' * 40) 'home-smoke.mjs' $folder } 'Unexpected study check'
  foreach ($script in 'home-smoke.mjs','collection-smoke.mjs') {
    try {
      Write-ComposerStudyCheck $studyCommit $script $folder
      Assert-Refused { Write-ComposerStudyCheck $studyCommit $script $folder } 'Study check already present'
    } finally {
      Remove-Item -LiteralPath (Join-Path $folder "study-$script") -ErrorAction SilentlyContinue
    }
  }
  . "$PSScriptRoot/verify-notices.ps1"
  Assert-Refused { Confirm-ComposerNotices HEAD $folder $folder } 'Invalid notice source commit'
  $expectedNotice = Join-Path $folder 'expected.txt'
  $actualNotice = Join-Path $folder 'actual.txt'
  try {
    $checkNotice = { Assert-ComposerNotice $expectedNotice $actualNotice }
    $heading = "Package tauri 2.0.0 · MIT"
    [IO.File]::WriteAllText($expectedNotice, "$heading`nFull notice")
    Assert-Refused $checkNotice 'Missing or changed notice*'
    [IO.File]::WriteAllText($actualNotice, $heading)
    Assert-Refused $checkNotice 'Missing or changed notice*'
    [IO.File]::WriteAllText($actualNotice, "$heading`nFull notice")
    & $checkNotice
    Assert-ComposerAuditLock $expectedNotice $actualNotice
    [IO.File]::WriteAllText($actualNotice, "$heading`nFull notice`nExtra text")
    Assert-Refused { Assert-ComposerAuditLock $expectedNotice $actualNotice } 'Release check lock differs*'
    Assert-Refused $checkNotice 'Missing or changed notice*'
  } finally {
    Remove-Item -LiteralPath $expectedNotice,$actualNotice -ErrorAction SilentlyContinue
  }
  $version = '0.1.0-alpha.34'
  $name = "ProcessBlueprintComposer-$version-win-x64.exe"
  $repo = 'seangalliher/blueprint-composer'
  $sha = 'a' * 40
  $run = @{id=123;head_repository=@{full_name=$repo};path='.github/workflows/ci.yml';conclusion='success'
    event='push';head_branch='main';head_sha=$sha;run_attempt=1}
  $record = @{version=$version;source='actions';unsigned=$true;repository=$repo;commit=$sha;runId='123';attempt='1'}
  $record | ConvertTo-Json | Set-Content "$folder/composer.build.json"
  Set-Content "$folder/$name" 'fixture'
  $digest = (Get-FileHash "$folder/$name").Hash.ToLowerInvariant()
  Set-Content "$folder/SHA256SUMS.txt" "$digest  $name"
  Confirm-ComposerGuide '7463847bb2174024ff6c7566d180567e2f778c15' $version
  Assert-Refused { Confirm-ComposerGuide '7463847bb2174024ff6c7566d180567e2f778c15' '0.1.0-alpha.33' } 'Guide installer*'
  Assert-Refused { Confirm-ComposerGuide 'HEAD' $version } 'Invalid guide*'
  $candidate = { Confirm-ComposerCandidate $run '123' $digest $version $folder }
  & $candidate
  $notes = { Get-ComposerReleaseNotes $run '123' $digest $version $folder }
  $draft = & $notes
  foreach ($value in $name,$digest,"/blob/$sha/docs/first-blueprint.md",'/runs/123/attempts/1','**unsigned**','Get-FileHash') {
    if (!$draft.Contains($value)) { throw "Missing draft detail $value" }
  }
  Confirm-ComposerRun $run '123'
  foreach ($bad in @{event='pull_request'},@{path='.github/workflows/ui.yml'},@{head_repository=@{full_name='other/repo'}},@{conclusion='failure'}) {
    $untrusted = $run.Clone()
    foreach ($key in $bad.Keys) { $untrusted[$key] = $bad[$key] }
    Assert-Refused { Confirm-ComposerRun $untrusted '123' } 'Expected successful Composer CI*'
  }
  $run.head_branch = 'other'
  Assert-Refused $candidate 'Expected successful*'
  $run.head_branch = 'main'
  $run.run_attempt = 2
  Assert-Refused $candidate 'Unexpected candidate*'
  $run.run_attempt = 1
  Set-Content "$folder/$name" 'changed'
  $other = (Get-FileHash "$folder/$name").Hash.ToLowerInvariant()
  Set-Content "$folder/SHA256SUMS.txt" "$other  $name"
  Assert-Refused $candidate 'Installer or checksum*'
  Assert-Refused $notes 'Installer or checksum*'
  $assets = foreach ($file in $name,'SHA256SUMS.txt','composer.build.json') {
    @{name=$file;state='uploaded';browser_download_url="https://github.com/$repo/releases/download/v$version/$file"}
  }
  $release = @{tag_name="v$version";draft=$false;published_at='2026-01-01';body='Unsigned preview';assets=$assets}
  $public = { Confirm-ComposerRelease $release $version $sha $sha $digest $run }
  & $public
  Confirm-ComposerReferences $draft $sha $run -Complete
  Assert-Refused { Confirm-ComposerReferences ($draft.Replace('[invoice example]', '[guide]')) $sha $run -Complete } 'Release reference missing*'
  $release.body = $draft
  & $public
  $release.body = $draft.Replace('composerblueprints.com/#explorer','composerblueprints.com/')
  Assert-Refused $public 'Release reference*'
  $release.body = $draft.Replace("/blob/$sha/",'/blob/main/')
  Assert-Refused $public 'Release reference*'
  $release.body = $draft.Replace("/commit/$sha","/commit/$('b' * 40)")
  Assert-Refused $public 'Release reference*'
  $release.body = $draft.Replace('/runs/123/attempts/1','/runs/123/attempts/2')
  Assert-Refused $public 'Release reference*'
  $release.body = $draft.Replace('Build 123, attempt 1','Build 124, attempt 1')
  Assert-Refused $public 'Release reference*'
  $release.body = $draft.Replace('docs/first-blueprint.md','docs/missing.md')
  Assert-Refused $public 'Release reference*'
  $release.body = "$draft`n$draft"
  Assert-Refused $public 'Installer instructions*'
  $release.body = "$draft`nInstaller SHA-256 $other"
  Assert-Refused $public 'Installer instructions*'
  $release.body = "Unsigned preview. Installer SHA256 $digest"
  & $public
  $release.body = $draft.Replace($digest,$other)
  Assert-Refused $public 'Installer instructions*'
  $release.body = $draft.Replace($name,'OldInstaller.exe')
  Assert-Refused $public 'Installer instructions*'
  $release.body = $draft.Replace('Get-FileHash','Get-Item')
  Assert-Refused $public 'Installer instructions*'
  $release.body = $draft.Replace($digest,'')
  Assert-Refused $public 'Installer instructions*'
  $release.body = $draft.Replace("`r`n","`n").Replace("`n","`r`n")
  $assets[0].digest = "sha256:$digest"
  & $public
  $assets[0].digest = "sha256:$other"
  Assert-Refused $public 'Installer asset*'
  $assets[0].Remove('digest')
  Assert-Refused { Confirm-ComposerRelease $release $version $sha ('b' * 40) $digest $run } 'Check published*'
  $release.draft = $true
  Assert-Refused $public 'Check published*'
  $release.draft = $false
  $release.body = 'Preview'
  Assert-Refused $public 'Check published*'
  $release.body = 'Unsigned preview'
  $assets[0].browser_download_url = 'https://example.org/other.exe'
  Assert-Refused $public 'Missing or mismatched*'
  Write-Output 'Passed candidate integrity, provenance and public asset checks'
} finally {
  foreach ($file in $name,'composer.build.json','SHA256SUMS.txt') {
    Remove-Item -LiteralPath (Join-Path $folder $file) -ErrorAction SilentlyContinue
  }
  [IO.Directory]::Delete($folder)
}
