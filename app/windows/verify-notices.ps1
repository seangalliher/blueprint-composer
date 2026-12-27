# Read only the reviewed manifests. Never run build scripts from an older checkout.
function Assert-ComposerNotice([string]$Expected, [string]$Installed) {
  if (!(Test-Path -LiteralPath $Expected -PathType Leaf) -or
      !(Test-Path -LiteralPath $Installed -PathType Leaf) -or
      !(Get-Item -LiteralPath $Expected).Length -or
      (Get-FileHash -Algorithm SHA256 -LiteralPath $Expected).Hash -cne
      (Get-FileHash -Algorithm SHA256 -LiteralPath $Installed).Hash) {
    throw "Missing or changed notice: $([IO.Path]::GetFileName($Installed))"
  }
}

function Confirm-ComposerNotices([string]$Commit, [string]$Installed, [string]$Scratch) {
  if ($Commit -cnotmatch '^[0-9a-f]{40}\z') {throw 'Invalid notice source commit'}
  if ($PSVersionTable.PSVersion -lt [version]'7.4') {throw 'Binary Git output requires PowerShell 7.4'}
  $repo = Split-Path (Split-Path $PSScriptRoot)
  $review = Join-Path $Scratch "notice-review-$([guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Path "$review/app","$review/native/src" -ErrorAction Stop | Out-Null
  foreach ($file in 'LICENSE','NOTICE','app/package.json','app/package-lock.json','app/src-tauri/Cargo.toml','app/src-tauri/Cargo.lock') {
    $target = Join-Path $review ($file.Replace('app/src-tauri/', 'native/'))
    git -C $repo show "${Commit}:$file" > $target
    if ($LASTEXITCODE) {throw "Missing notice source $file"}
  }
  # Use the current trusted generators with the candidate's exact fallback text.
  # Local checkout line endings or subsequent edits must not affect old packages.
  New-Item -ItemType Directory -Path "$review/notices" -ErrorAction Stop | Out-Null
  Copy-Item -LiteralPath "$PSScriptRoot/write-app-notices.mjs","$PSScriptRoot/write-native-notices.ps1" -Destination $review
  $files = git -C $repo ls-tree -r --name-only $Commit -- app/windows/notices | Where-Object { $_ -clike '*.txt' }
  if ($LASTEXITCODE) {throw 'Cannot list reviewed notices'}
  foreach ($file in $files) {
    if ($file -cnotmatch '^app/windows/notices/([A-Za-z0-9][A-Za-z0-9._-]*\.txt)\z') {throw 'Invalid notice path'}
    $path = Join-Path "$review/notices" $Matches[1]
    git -C $repo show "${Commit}:$file" > $path
    if ($LASTEXITCODE) {throw "Cannot read $file"}
  }
  foreach ($name in 'LICENSE','NOTICE') {
    Assert-ComposerNotice "$review/$name" "$Installed/$name"
  }

  # Recreate the production dependencies separately from the installed modules.
  Push-Location -LiteralPath "$review/app"
  try {
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund --no-bin-links --registry=https://registry.npmjs.org/
    if ($LASTEXITCODE) {throw 'Failed to restore locked notice sources'}
    node "$PSScriptRoot/verify-runtime.mjs"
    if ($LASTEXITCODE) {throw 'Unexpected notice dependency inventory'}
    node "$review/write-app-notices.mjs" "$review/application.txt"
    if ($LASTEXITCODE) {throw 'Failed to regenerate application notices'}
  } finally { Pop-Location }
  Assert-ComposerNotice "$review/application.txt" "$Installed/THIRD-PARTY-NOTICES.txt"

  # Cargo needs a target for metadata. A blank file is sufficient. Nothing is built.
  [IO.File]::WriteAllText("$review/native/src/main.rs",'')
  $metadata = cargo metadata --locked --format-version 1 --filter-platform x86_64-pc-windows-msvc --manifest-path "$review/native/Cargo.toml"
  if ($LASTEXITCODE) {throw 'Cannot resolve reviewed Windows crate inventory'}
  $crates = @(($metadata | ConvertFrom-Json -Depth 100 -AsHashtable).packages | Where-Object { $_.source } | Sort-Object name,version)
  if (!($crates | Where-Object name -eq 'tauri')) {throw 'Missing desktop dependency'}
  & "$review/write-native-notices.ps1" -Crates $crates -OutputPath "$review/native.txt"
  Assert-ComposerNotice "$review/native.txt" "$Installed/RUST-NOTICES.txt"
  Write-Output "Verified project, application and $($crates.Count) native dependency notices against $Commit"
}
