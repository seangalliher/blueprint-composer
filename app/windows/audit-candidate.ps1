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

function Confirm-ComposerDependencies([string]$Commit, [switch]$CheckStagedLocks) {
  if ($Commit -cnotmatch '^[0-9a-f]{40}\z') {throw 'Invalid audit source commit'}
  if ($PSVersionTable.PSVersion -lt [version]'7.4') {throw 'Binary Git output requires PowerShell 7.4'}
  $repo = Split-Path (Split-Path $PSScriptRoot)
  git -C $repo merge-base --is-ancestor $Commit HEAD
  if ($LASTEXITCODE) {throw 'Audit commit outside reviewed history'}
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
