# Invoked by build.ps1 with Cargo's locked Windows package inventory.
param(
  [Parameter(Mandatory)] [object[]] $Crates,
  [Parameter(Mandatory)] [string] $OutputPath
)
$ErrorActionPreference='Stop'
$extras=@{
    'webview2-com@0.39.1'='webview2-rs.txt'
    'webview2-com-macros@0.8.1'='webview2-rs.txt'
    'webview2-com-sys@0.39.1'='webview2-rs.txt'
    'alloc-stdlib@0.3.0'='alloc-stdlib.txt'
    'selectors@0.41.0'='MPL-2.0.txt'
}
$writer = [IO.StreamWriter]::new($OutputPath, $false, [Text.Encoding]::UTF8)
try {
    $writer.WriteLine('Windows Rust dependencies including build tools. The unmodified source for each package is available at its listed download URL.')
    foreach ($crate in $Crates) {
        if ($crate.source -ne 'registry+https://github.com/rust-lang/crates.io-index') {
            throw "Review the source for $($crate.name) before packaging"
        }
        $writer.WriteLine()
        $writer.WriteLine("Package $($crate.name) $($crate.version) · $($crate.license)")
        $writer.WriteLine("https://crates.io/api/v1/crates/$($crate.name)/$($crate.version)/download")
        $files = Get-ChildItem -File -LiteralPath (Split-Path -Parent $crate.manifest_path) |
          Where-Object { $_.Name -match '^(LICENSE|LICENCE|COPYING|NOTICE|COPYRIGHT)([-_.].*)?$' } | Sort-Object Name
        if (!$files) {
            $extra=$extras["$($crate.name)@$($crate.version)"]
            if (!$extra) {throw "Review missing license text for $($crate.name) $($crate.version)"}
            $files=Get-Item -LiteralPath (Join-Path $PSScriptRoot "notices/$extra")
        }
        foreach ($file in $files) {
            $writer.WriteLine($file.Name)
            $writer.WriteLine([IO.File]::ReadAllText($file.FullName))
        }
    }
} finally { $writer.Dispose() }
