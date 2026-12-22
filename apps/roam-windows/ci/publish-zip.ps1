# The publish folders between the workflow's build job and the jobs that use them (ERNDL-1710): one zip of <root>\win-x64 and
# <root>\win-arm64 as published, their debug symbols (.pdb) among them: pack.ps1 leaves those out of the packages, and
# pi-roam-windows-release.yml's symbols job keeps them. Uploaded and downloaded as it is (`archive: false`,
# `skip-decompress`), so a job checks it before anything of it is written.
#   publish-zip.ps1 -Pack <root> -Zip <file>                       prints the zip's SHA-256
#   publish-zip.ps1 -Unpack <file> -Sha256 <hex> -Destination <folder>
# Unpack checks the SHA-256 the build job printed, then every entry (under win-x64\ or win-arm64\, no rooted path, no
# empty, '.' or '..' part nor one ending in a dot or a space, its full path inside Destination, no name twice in any
# case) and their count against a budget far above a publish's, then extracts into Destination, which must not exist,
# failing once the bytes written pass 1 GB.
[CmdletBinding()]
param(
  [Parameter(Mandatory, ParameterSetName = 'Pack')] [string]$Pack,
  [Parameter(Mandatory, ParameterSetName = 'Pack')] [string]$Zip,
  [Parameter(Mandatory, ParameterSetName = 'Unpack')] [string]$Unpack,
  [Parameter(Mandatory, ParameterSetName = 'Unpack')] [string]$Sha256,
  [Parameter(Mandatory, ParameterSetName = 'Unpack')] [string]$Destination
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$runtimes = @('win-arm64', 'win-x64')

if ($PSCmdlet.ParameterSetName -eq 'Pack') {
  $Pack = (Resolve-Path -LiteralPath $Pack).ProviderPath
  $Zip = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Zip)
  $found = @(Get-ChildItem -LiteralPath $Pack | ForEach-Object Name | Sort-Object)
  if (($found -join ',') -cne ($runtimes -join ',')) {
    throw "$Pack holds $($found -join ', '), not $($runtimes -join ', ')"
  }
  $archive = [IO.Compression.ZipFile]::Open($Zip, 'Create')
  try {
    foreach ($file in Get-ChildItem -LiteralPath $Pack -Recurse -File) {
      $name = $file.FullName.Substring($Pack.TrimEnd('\').Length + 1).Replace('\', '/')
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $name, 'Optimal')
    }
  } finally {
    $archive.Dispose()
  }
  return (Get-FileHash -Algorithm SHA256 -LiteralPath $Zip).Hash.ToLowerInvariant()
}

$actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $Unpack).Hash.ToLowerInvariant()
if ($actual -cne $Sha256) { throw "$Unpack is $actual, not the build's $Sha256" }
$Destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if (Test-Path -LiteralPath $Destination) { throw "$Destination exists" }
$limit = 1GB
# Every output path must lie below this, compared after Windows' own normalization.
$inside = [IO.Path]::GetFullPath($Destination).TrimEnd('\') + '\'
$archive = [IO.Compression.ZipFile]::OpenRead($Unpack)
try {
  if ($archive.Entries.Count -gt 5000) { throw "$Unpack holds $($archive.Entries.Count) entries" }
  $seen = New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  foreach ($entry in $archive.Entries) {
    # A folder's entry ends with a separator.
    $parts = $entry.FullName.TrimEnd('/', '\') -split '[\\/]'
    # Windows drops a part's trailing dots and spaces: '.. ' would be '..'.
    $odd = @($parts | Where-Object { $_ -eq '' -or $_ -eq '.' -or $_ -eq '..' -or $_ -match '[. ]$' }).Count
    if ($entry.FullName.StartsWith('/') -or $entry.FullName.StartsWith('\') -or $entry.FullName.Contains(':') -or
      $runtimes -cnotcontains $parts[0] -or $odd -or
      -not [IO.Path]::GetFullPath((Join-Path $Destination ($parts -join '\'))).StartsWith(
        $inside, 'OrdinalIgnoreCase')) {
      throw "$Unpack holds $($entry.FullName)"
    }
    if (-not $seen.Add(($parts -join '\'))) { throw "$Unpack holds $($entry.FullName) twice" }
  }
  # Each entry to the path its checked parts name, the bytes counted as they are written: an entry's declared size
  # is the archive's word, not a bound.
  $written = 0
  $buffer = New-Object byte[] 1MB
  foreach ($entry in $archive.Entries) {
    $path = [IO.Path]::GetFullPath((Join-Path $Destination ($entry.FullName.TrimEnd('/', '\') -replace '/', '\')))
    if ($entry.FullName.EndsWith('/') -or $entry.FullName.EndsWith('\')) {
      New-Item -ItemType Directory -Force $path | Out-Null
      continue
    }
    New-Item -ItemType Directory -Force (Split-Path -Parent $path) | Out-Null
    $source = $entry.Open()
    $target = [IO.File]::Open($path, 'CreateNew', 'Write')
    try {
      while (($read = $source.Read($buffer, 0, $buffer.Length)) -gt 0) {
        $written += $read
        if ($written -gt $limit) { throw "$Unpack unpacks to more than $limit bytes" }
        $target.Write($buffer, 0, $read)
      }
    } finally {
      $target.Dispose()
      $source.Dispose()
    }
  }
} finally {
  $archive.Dispose()
}
