$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/release-check.ps1"
function Assert-Refused([scriptblock]$Check, [string]$Expected) {
  try { & $Check } catch {
    if ($_.Exception.Message -notlike $Expected) { throw }
    return
  }
  throw "Expected failure $Expected"
}
$folder = [IO.Directory]::CreateTempSubdirectory('composer-check-').FullName
try {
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
  $candidate = { Confirm-ComposerCandidate $run '123' $digest $version $folder }
  & $candidate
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
  $assets = foreach ($file in $name,'SHA256SUMS.txt','composer.build.json') {
    @{name=$file;state='uploaded';browser_download_url="https://github.com/$repo/releases/download/v$version/$file"}
  }
  $release = @{tag_name="v$version";draft=$false;published_at='2026-01-01';body='Unsigned preview';assets=$assets}
  $public = { Confirm-ComposerRelease $release $version $sha $sha }
  & $public
  Assert-Refused { Confirm-ComposerRelease $release $version $sha ('b' * 40) } 'Check published*'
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
