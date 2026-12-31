# Audit only the manifests from the selected commit. The current checkout
# can contain a different app dependency tree for running browser tests.
function Assert-ComposerAudit($Report, [int]$Code) {
  if ($Code -ne 0) {throw 'Candidate audit failed. Inspect npm audit locally before promotion.'}
  $counts = $Report.metadata.vulnerabilities
  if ($Report.auditReportVersion -ne 2 -or $Report.error -or
      $Report.metadata.dependencies.prod -isnot [long] -or $Report.metadata.dependencies.prod -lt 1) {
    throw 'Incomplete production audit'
  }
  $total = 0
  foreach ($severity in 'info','low','moderate','high','critical','total') {
    if ($counts.$severity -isnot [long] -or $counts.$severity -lt 0) {throw 'Incomplete advisory counts'}
    if ($severity -ne 'total') {$total += $counts.$severity}
  }
  if ($counts.total -ne $total -or $counts.high -or $counts.critical) {throw 'Review candidate advisories'}
}

function Assert-ComposerAuditLock([string]$Expected, [string]$Staged) {
  if ((Get-FileHash -LiteralPath $Expected -ErrorAction Stop).Hash -cne
      (Get-FileHash -LiteralPath $Staged -ErrorAction Stop).Hash) {
    throw 'Release check lock differs from candidate'
  }
}

# Accept the Cargo v4 layout produced by the locked desktop build. Only the
# local shell can lack a registry source. Match identities, not just totals.
function Assert-ComposerCargoReport([string]$Lock, $Report, [int]$Code) {
  if ($Code -ne 0) {throw 'Cargo scan reported findings or failed. Inspect OSV-Scanner before promotion.'}
  $expected = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $blocks = $Lock -csplit '(?m)^\[\[package\]\]\r?$'
  if ($blocks[0] -cnotmatch '(?m)^version = 4\r?$') {throw 'Unsupported Cargo lock'}
  $local = 0
  foreach ($block in ($blocks | Select-Object -Skip 1)) {
    if ($block -cnotmatch '^\r?\nname = "([A-Za-z0-9_-]+)"\r?\nversion = "([0-9][A-Za-z0-9.+-]*)"\r?\n') {
      throw 'Unsupported Cargo package'
    }
    $name = $Matches[1]
    $version = $Matches[2]
    if ($name -ceq 'composer-desktop' -and $block -cnotmatch '(?m)^source') {
      $local++
      continue
    }
    if ($block -cnotmatch '(?m)^source = "registry\+https://github\.com/rust-lang/crates\.io-index"\r?$' -or
        !$expected.Add("$name@$version")) {throw 'Unsupported Cargo source or duplicate package'}
  }
  $count = $expected.Count
  if ($local -ne 1 -or !$count -or $Report.results.Count -ne 1 -or
      $Report.results[0].source.type -cne 'lockfile' -or $Report.results[0].packages -isnot [array]) {
    throw 'Incomplete Cargo scan'
  }
  foreach ($row in $Report.results[0].packages) {
    $p = $row.package
    if ($row.vulnerabilities.Count -or $row.groups.Count) {throw 'Review Cargo advisories'}
    if ($p.ecosystem -cne 'crates.io' -or !$expected.Remove("$($p.name)@$($p.version)")) {throw 'Unexpected Cargo package'}
  }
  if ($expected.Count) {throw 'Incomplete Cargo scan'}
  return $count
}

function Confirm-ComposerCargo([string]$Commit, [switch]$CheckStagedLocks) {
  if ($Commit -cnotmatch '^[0-9a-f]{40}\z' -or !$IsWindows -or $PSVersionTable.PSVersion -lt [version]'7.4') {
    throw 'Expected Windows PowerShell 7.4 or newer and full Cargo candidate commit'
  }
  $repo = Split-Path (Split-Path $PSScriptRoot)
  $dir = [IO.Directory]::CreateTempSubdirectory('composer-cargo-').FullName
  $tool = Join-Path $dir 'osv-scanner.exe'
  $lock = Join-Path $dir 'Cargo.lock'
  try {
    git -C $repo show "$($Commit):app/src-tauri/Cargo.lock" > $lock
    if ($LASTEXITCODE) {throw 'Missing candidate Cargo.lock'}
    if ($CheckStagedLocks) {Assert-ComposerAuditLock $lock "$repo/app/src-tauri/Cargo.lock"}
    Invoke-WebRequest 'https://github.com/google/osv-scanner/releases/download/v2.8.1/osv-scanner_windows_amd64.exe' -OutFile $tool -TimeoutSec 120 -ErrorAction Stop
    if ((Get-FileHash $tool -Algorithm SHA256).Hash -ine 'aa70d283726977941ff7a0f227601f763b359b68d81f24e8514e7fe7b90809af') {
      throw 'Unexpected OSV-Scanner digest'
    }
    Push-Location -LiteralPath $dir
    try {
      $report = & $tool scan source --lockfile=Cargo.lock --format=json --all-packages
      $code = $LASTEXITCODE
      $count = Assert-ComposerCargoReport (Get-Content $lock -Raw) ($report | ConvertFrom-Json -AsHashtable -ErrorAction Stop) $code
      $digest = (Get-FileHash $lock).Hash.ToLowerInvariant()
      Write-Output "Cargo at $Commit OSV scan passed for $count registry packages. Lock SHA-256 $digest"
    } finally { Pop-Location }
  } finally {
    foreach ($file in $tool,$lock) {Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue}
    [IO.Directory]::Delete($dir)
  }
}

function Confirm-ComposerDependencies([string]$Commit, [switch]$CheckStagedLocks) {
  if ($Commit -cnotmatch '^[0-9a-f]{40}\z') {throw 'Invalid audit source commit'}
  if ($PSVersionTable.PSVersion -lt [version]'7.4') {throw 'Binary Git output requires PowerShell 7.4'}
  $repo = Split-Path (Split-Path $PSScriptRoot)
  git -C $repo merge-base --is-ancestor $Commit HEAD
  if ($LASTEXITCODE) {throw 'Audit commit outside reviewed history'}
  Confirm-ComposerCargo $Commit -CheckStagedLocks:$CheckStagedLocks
  foreach ($area in 'app','tools/studio-bridge') {
    $dir = [IO.Directory]::CreateTempSubdirectory('composer-audit-').FullName
    try {
      foreach ($file in 'package.json','package-lock.json') {
        git -C $repo show "${Commit}:$area/$file" > "$dir/$file"
        if ($LASTEXITCODE) {throw "Missing audit source $area/$file"}
      }
      $lock = Join-Path $dir 'package-lock.json'
      if ($CheckStagedLocks) { Assert-ComposerAuditLock $lock "$repo/$area/package-lock.json" }
      Push-Location -LiteralPath $dir
      try {
        $result = npm audit --omit=dev --audit-level=high --ignore-scripts --package-lock-only --json 2>$null
        $code = $LASTEXITCODE
        try { $report = $result | ConvertFrom-Json -AsHashtable -ErrorAction Stop }
        catch { throw "No readable audit report for $area" }
        Assert-ComposerAudit $report $code
        $counts = $report.metadata.vulnerabilities
        $digest = (Get-FileHash -LiteralPath $lock).Hash.ToLowerInvariant()
        Write-Output "$area at $Commit production npm audit passed. High 0, critical 0, lower severities $($counts.total). Lock SHA-256 $digest"
      } finally { Pop-Location }
    } finally {
      foreach ($file in 'package.json','package-lock.json') {
        Remove-Item -LiteralPath (Join-Path $dir $file) -ErrorAction SilentlyContinue
      }
      [IO.Directory]::Delete($dir)
    }
  }
}
