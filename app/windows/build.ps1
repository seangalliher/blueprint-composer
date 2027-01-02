# Run from Windows with Node 24 and the .NET Framework 4.8 compiler.
param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
if (!$SkipBuild) {
  npm run build
  if ($LASTEXITCODE) {throw 'Build failed'}
}
cargo build --release --locked --manifest-path src-tauri/Cargo.toml
if ($LASTEXITCODE) {throw 'Desktop build failed'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Drawing
$out = [IO.Path]::GetFullPath((Join-Path (Get-Location) 'build'))
$stage = Join-Path $out ('stage-' + [guid]::NewGuid().ToString('N'))
$pkg = Join-Path $stage 'release'
New-Item -ItemType Directory -Path "$pkg/app","$pkg/tools/studio-bridge","$pkg/samples/process-documents/source-to-pay" -Force | Out-Null
$runtime = Join-Path $env:TEMP 'pbc-node24.zip'
$expected = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
if (!(Test-Path $runtime) -or (Get-FileHash $runtime).Hash -ne $expected) {
  Invoke-WebRequest 'https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip' -OutFile $runtime -UseBasicParsing
}
if ((Get-FileHash $runtime).Hash -ne $expected) {throw 'Runtime checksum mismatch'}
[IO.Compression.ZipFile]::ExtractToDirectory($runtime,$stage)
Move-Item -LiteralPath "$stage/node-v24.24.0-win-x64" -Destination "$pkg/runtime"
Copy-Item -LiteralPath src-tauri/target/release/composer-desktop.exe -Destination $pkg
node "$PSScriptRoot/build-protection.mjs" "$pkg/app/build"
if ($LASTEXITCODE) {throw 'Finance helper build failed'}
Copy-Item -LiteralPath dist,dist-server -Destination "$pkg/app" -Recurse
Copy-Item -LiteralPath package.json,package-lock.json -Destination "$pkg/app"
Copy-Item -LiteralPath ../tools/studio-bridge/package.json,../tools/studio-bridge/package-lock.json -Destination "$pkg/tools/studio-bridge"
Copy-Item -LiteralPath ../samples/process-documents/source-to-pay/invoice-exception-triage.md -Destination "$pkg/samples/process-documents/source-to-pay"
Copy-Item -LiteralPath ../LICENSE,../NOTICE -Destination $pkg
$notices = Join-Path $pkg 'THIRD-PARTY-NOTICES.txt'
# Never ship the developer's node_modules. Build from the pinned public
# artifacts in the fresh release directory, without running package scripts.
$node = Join-Path $pkg 'runtime/node.exe'
$npm = Join-Path $pkg 'runtime/node_modules/npm/bin/npm-cli.js'
Push-Location -LiteralPath "$pkg/app"
try {
  & $node $npm ci --omit=dev --ignore-scripts --no-audit --no-fund --no-bin-links --registry=https://registry.npmjs.org/
  if ($LASTEXITCODE) {throw 'Could not prepare the offline application runtime'}
  & $node "$PSScriptRoot/verify-runtime.mjs"
  if ($LASTEXITCODE) {throw 'Review the offline application runtime'}
  & $node "$PSScriptRoot/write-app-notices.mjs" $notices
  if ($LASTEXITCODE) {throw 'Review application dependency notices'}
} finally { Pop-Location }
# Include the locked Windows dependency set, including build-time crates.
# Keep machine-specific Cargo paths out of the distributable.
$metadata = cargo metadata --locked --format-version 1 --filter-platform x86_64-pc-windows-msvc --manifest-path src-tauri/Cargo.toml
if ($LASTEXITCODE) {throw 'Windows crate inventory failed'}
$crates = ($metadata | ConvertFrom-Json -Depth 100 -AsHashtable).packages | Where-Object { $_.source } | Sort-Object name,version
if (!($crates | Where-Object name -eq 'tauri')) {throw 'Tauri missing from the Windows crate inventory'}
$native = Join-Path $pkg 'RUST-NOTICES.txt'
& "$PSScriptRoot/write-native-notices.ps1" -Crates $crates -OutputPath $native
$icon = Join-Path $stage 'icon.ico'
$bmp=New-Object Drawing.Bitmap(64,64)
$g=[Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode='AntiAlias'
$g.Clear([Drawing.Color]::FromArgb(37,69,155))
$pen=New-Object Drawing.Pen([Drawing.Color]::White,4)
$g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(16,16),[Drawing.Point]::new(32,16),[Drawing.Point]::new(32,48),[Drawing.Point]::new(48,48)))
$g.FillEllipse([Drawing.Brushes]::White,9,9,14,14)
$g.FillEllipse([Drawing.Brushes]::Aqua,40,40,16,16)
$g.DrawLine($pen,32,30,48,30)
$g.FillEllipse([Drawing.Brushes]::White,42,24,12,12)
$stream=[IO.File]::Create($icon)
[Drawing.Icon]::FromHandle($bmp.GetHicon()).Save($stream)
$stream.Dispose()
$g.Dispose()
$bmp.Dispose()
# Tauri inherits the package version from Cargo.toml. Stamp both .NET executables from the compiled shell.
$release=[Diagnostics.FileVersionInfo]::GetVersionInfo("$pkg\composer-desktop.exe").ProductVersion
if ($release -cnotmatch '^\d+\.\d+\.\d+-alpha\.\d+$') {throw 'Unexpected desktop release version'}
. "$PSScriptRoot/build-record.ps1"
$runInfo = $null
if ($env:GITHUB_ACTIONS -ceq 'true') {
  if ($SkipBuild) {throw 'Actions must build the checked-out sources'}
  $headCommit = git rev-parse HEAD
  if ($LASTEXITCODE) {throw 'Missing checkout identity'}
  $runInfo = @{
    head = $headCommit; commit = $env:GITHUB_SHA; repository = $env:GITHUB_REPOSITORY
    id = $env:GITHUB_RUN_ID; attempt = $env:GITHUB_RUN_ATTEMPT; ref = $env:GITHUB_REF
  }
}
$record = New-ComposerBuildRecord -Release $release -Run $runInfo
Get-ComposerWindowsGuide $record | Set-Content -Encoding UTF8 -NoNewline -LiteralPath "$pkg/README.md"
$record | ConvertTo-Json |
  Set-Content -Encoding Ascii -LiteralPath "$pkg/composer.build.json"
Copy-Item -LiteralPath "$pkg/composer.build.json" -Destination "$out/composer.build.json"
$stamp=Join-Path $stage 'Release.cs'
$fileVersion=$release.Replace('-alpha.', '.')
@(
  ('[assembly: System.Reflection.AssemblyFileVersion("' + $fileVersion + '")]')
  ('partial class Composer { internal const string ReleaseVersion = "' + $release + '"; }')
) | Set-Content -LiteralPath $stamp -Encoding Ascii
$compiler="$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
$flags=@('/nologo','/platform:x64','/target:winexe','/optimize+','/codepage:65001','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll',"/win32icon:$icon")
$testFlags=$flags -replace '^/target:winexe$','/target:exe'
& $compiler @testFlags /define:SETUP /main:SetupMoveTests "/out:$stage\SetupMoveTests.exe" "$PSScriptRoot\Composer.cs" "$PSScriptRoot\SetupMoveTests.cs" $stamp
if ($LASTEXITCODE) {throw 'Setup move test compilation failed'}
& "$stage\SetupMoveTests.exe"
if ($LASTEXITCODE) {throw 'Setup move checks failed'}
& $compiler @flags "/out:$pkg\Composer.exe" "$PSScriptRoot\Composer.cs" $stamp
if ($LASTEXITCODE) {throw 'Launcher failed'}
node server/verify-connector-package.ts $pkg
if ($LASTEXITCODE) {throw 'Review optional Studio connector packaging'}
[IO.Compression.ZipFile]::CreateFromDirectory($pkg,"$stage\payload.zip",[IO.Compression.CompressionLevel]::Fastest,$false)
if ([Diagnostics.FileVersionInfo]::GetVersionInfo("$pkg\Composer.exe").ProductVersion -cne $release) {throw 'Unexpected launcher release version'}
$name="ProcessBlueprintComposer-$release-win-x64.exe"
& $compiler @flags /define:SETUP "/resource:$stage\payload.zip,payload" "/out:$out\$name" "$PSScriptRoot\Composer.cs" $stamp
if ($LASTEXITCODE) {throw 'Setup failed'}
foreach ($binary in @("$pkg/Composer.exe","$out/$name")) {
  if ([Diagnostics.FileVersionInfo]::GetVersionInfo($binary).FileVersion -cne $fileVersion) {throw 'Unexpected Windows file version'}
}
((Get-FileHash "$out\$name").Hash.ToLowerInvariant() + '  '+$name) | Set-Content -Encoding Ascii "$out/SHA256SUMS.txt"
if ((Split-Path $stage -Parent) -eq $out -and (Split-Path $stage -Leaf) -match '^stage-[a-f0-9]{32}$') {Remove-Item -LiteralPath $stage -Recurse -Force}
Get-Content "$out/SHA256SUMS.txt"
