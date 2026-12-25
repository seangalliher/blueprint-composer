# Only include public build identifiers. Never serialize a checkout path, remote URL or environment dump.
function New-ComposerBuildRecord {
  param(
    [Parameter(Mandatory)][string]$Release,
    [hashtable]$Run
  )
  if ($Release -cnotmatch '^\d+\.\d+\.\d+-alpha\.\d+$') { throw 'Invalid release' }
  $record = [ordered]@{ version = $Release; source = 'local'; unsigned = $true }
  if ($null -eq $Run) { return $record }
  if ($Run.commit -cnotmatch '^[a-f0-9]{40}$' -or $Run.commit -cne $Run.head -or
      $Run.repository -cnotmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' -or
      $Run.id -cnotmatch '^[1-9]\d*$' -or $Run.attempt -cnotmatch '^[1-9]\d*$') {
    throw 'Invalid Actions build identity'
  }
  $record.source = 'actions'
  $record.repository = $Run.repository
  $record.commit = $Run.commit
  $record.runId = $Run.id
  $record.attempt = $Run.attempt
  if ($Run.ref -clike 'refs/tags/*') {
    if ($Run.ref -cnotmatch ('^refs/tags/checks/windows/' + [regex]::Escape($Release) + '/[1-9]\d*$')) {
      throw 'Verification tag does not match the desktop version'
    }
    $record.tag = $Run.ref.Substring('refs/tags/'.Length)
  }
  return $record
}

# The installed README sits beside the launcher, outside the source tree.
function Get-ComposerWindowsGuide {
  param([Parameter(Mandatory)]$Record)
  $root = 'https://github.com/seangalliher/blueprint-composer/blob/main'
  if ($Record.source -ceq 'actions') {
    $root = "https://github.com/$($Record.repository)/blob/$($Record.commit)"
  }
  $guide = Get-Content -Raw -Encoding UTF8 -LiteralPath "$PSScriptRoot/README.md"
  return $guide.Replace('](../../docs/', "]($root/docs/")
}
