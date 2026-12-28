# Run from a full checkout before testing a release candidate. Do not print
# matching paths, patches or scanner output to a public Actions log.
param(
  [Parameter(Mandatory)][string]$Candidate,
  [Parameter(Mandatory)][string]$Scanner
)
$ErrorActionPreference = 'Stop'
$scannerPath = (Resolve-Path -LiteralPath $Scanner).Path
$root = '32fe6e23eb240d41c57f034068d686e278edca5f'
if ($Candidate -cnotmatch '^[a-f0-9]{40}\z') { throw 'Expected a full commit ID' }
$shallow = git rev-parse --is-shallow-repository
if ($LASTEXITCODE -or $shallow -cne 'false') { throw 'Need a full public checkout' }
$roots = @(git rev-list --max-parents=0 HEAD)
if ($LASTEXITCODE -or $roots.Count -ne 1 -or $roots[0] -cne $root) { throw 'Review unexpected history roots' }
git merge-base --is-ancestor $Candidate HEAD
if ($LASTEXITCODE) { throw 'Candidate must be included in the reviewed history' }

# Check every changed path, including files since removed or renamed.
$paths = git log --full-history --diff-merges=first-parent --no-renames --format= --name-only HEAD
if ($LASTEXITCODE -or !$paths) { throw 'Could not enumerate history' }
$sensitive = '(\.(log|db|sqlite[0-9]?|zip|pfx|pem|xlsx|mp4|env|har|exe|bak|key|p12|msi|dmp|webm|mov|7z|tar|gz|kdbx|vsix|pdb|dll)|(^|/)(\.env\..+|id_rsa|id_ed25519|cookies\.txt|auth\.json))"?$'
if (($paths -cne '.env.example') -match $sensitive) { throw 'Review possible private or generated files locally' }

# Positive control. Without exceptions the root commit must trip the detector.
# Exit 23 distinguishes a detection from a scanner or git failure.
$common = @('git','--no-banner','--redact=100','--ignore-gitleaks-allow','--exit-code=23')
$PSNativeCommandUseErrorActionPreference = $false
& $scannerPath @common "--log-opts=$root" . *> $null
if ($LASTEXITCODE -ne 23) { throw 'History scanner failed its fixture check' }
& $scannerPath @common "--gitleaks-ignore-path=$PSScriptRoot/.gitleaksignore" '--log-opts=--full-history --diff-merges=first-parent HEAD' . *> $null
if ($LASTEXITCODE -eq 23) { throw 'Review new history findings locally with redaction enabled' }
if ($LASTEXITCODE) { throw 'History scanner failed' }
$count = git rev-list --count HEAD
if ($LASTEXITCODE -or !$count) { throw 'Missing revision count' }
Write-Output "History checks passed for $count commits including $Candidate"
