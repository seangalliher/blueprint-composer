# Compare the files Setup ships with the unpacked Node Windows x64 distribution.
# Regenerate the reference only from the independently reviewed upstream zip.
function Get-ComposerRuntimeDigest([IO.Compression.ZipArchive]$Archive, [string]$Prefix) {
  $hashes = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach ($entry in $Archive.Entries) {
    $name = $entry.FullName.Replace('\','/')
    if ($name -match '(^/|//|[:\x00-\x1f]|[. ](?:/|$))') { throw 'Noncanonical package path' }
    if (!$name.StartsWith($Prefix,[StringComparison]::OrdinalIgnoreCase)) { continue }
    if (!$name.StartsWith($Prefix,[StringComparison]::Ordinal)) { throw 'Unexpected runtime directory case' }
    if ($name.EndsWith('/') -and !$entry.Length) { continue }
    $path = $name.Substring($Prefix.Length)
    if (!$path -or $path -match '[\x00-\x1f]' -or $hashes.ContainsKey($path)) { throw 'Invalid or duplicate runtime file' }
    $stream = $entry.Open()
    try {
      $hashes.Add($path,[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)).ToLowerInvariant())
    } finally { $stream.Dispose() }
  }
  if (!$hashes.ContainsKey('node.exe')) { throw 'No Node executable in the runtime' }
  $paths = [string[]]$hashes.Keys
  [Array]::Sort($paths,[StringComparer]::Ordinal)
  $lines = [Text.StringBuilder]::new()
  foreach ($path in $paths) {
    [void]$lines.Append($hashes[$path]).Append('  ').Append($path).Append([char]10)
  }
  [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($lines.ToString()))).ToLowerInvariant()
}

function Assert-ComposerRuntime([IO.Compression.ZipArchive]$Archive) {
  # node-v24.24.0-win-x64.zip SHA-256 97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc
  if ((Get-ComposerRuntimeDigest $Archive 'runtime/') -cne '679cfdd1c44caa6f2ec58df76c90257a028d9e5fe9b4231e237451a935d04b61') {
    throw 'Bundled files differ from the reviewed Node 24.24.0 distribution'
  }
}

function Confirm-ComposerRuntime([string]$Installer) {
  # Use metadata only. Do not load the assembly or execute anything from it.
  $file = [IO.File]::OpenRead((Get-Item -LiteralPath $Installer).FullName)
  try {
    $pe = [Reflection.PortableExecutable.PEReader]::new($file)
    try {
      $metadata = [Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe)
      $matchesFound = @(foreach ($handle in $metadata.ManifestResources) {
        $resource = $metadata.GetManifestResource($handle)
        if ($metadata.GetString($resource.Name) -ceq 'payload') { $resource }
      })
      if ($matchesFound.Count -ne 1 -or !$matchesFound[0].Implementation.IsNil) { throw 'Expected one embedded payload' }
      $dir = $pe.PEHeaders.CorHeader.ResourcesDirectory
      $offset = [int]$matchesFound[0].Offset
      $reader = $pe.GetSectionData($dir.RelativeVirtualAddress).GetReader($offset,($dir.Size - $offset))
      $length = $reader.ReadInt32()
      if ($length -le 0 -or $length -gt $reader.RemainingBytes) { throw 'Invalid embedded payload size' }
      $payload = [IO.MemoryStream]::new($reader.ReadBytes($length),$false)
      try {
        $archive = [IO.Compression.ZipArchive]::new($payload,[IO.Compression.ZipArchiveMode]::Read)
        try { Assert-ComposerRuntime $archive } finally { $archive.Dispose() }
      } finally { $payload.Dispose() }
    } finally { $pe.Dispose() }
  } finally { $file.Dispose() }
}
