# The contents report of a bundle (ERNDL-1710, after the macOS app's, ERNDL-1089): what each package holds, file by
# file, so a run's summary says what a build ships and what changed since the newest signed nightly.
#   contents.ps1 -Bundle <file.msixbundle> -Out <folder> [-Previous <folder>]
# Writes into Out (made; it must not exist):
#   report.json  per package: its file name, size and architecture, and every file in it with its size, SHA-256 and,
#                for a program (pe.ps1), its signer's CN
#   summary.md   per package: its size, the files' total, their count and sizes by kind (extension)
#   diff.md      with Previous (a folder holding an earlier report.json): per architecture the files added, removed
#                and changed, sizes before and after, and programs whose signer changed; else a line saying there was
#                none to compare with
param(
  [Parameter(Mandatory)] [string]$Bundle,
  [Parameter(Mandatory)] [string]$Out,
  [string]$Previous
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\pe.ps1"
Add-Type -AssemblyName System.IO.Compression.FileSystem

$Bundle = (Resolve-Path -LiteralPath $Bundle).ProviderPath
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)
if (Test-Path -LiteralPath $Out) { throw "$Out exists" }
New-Item -ItemType Directory $Out | Out-Null

# The report of the package file (an .msix) at Path, named Name in the bundle: every file in it, unpacked into Work.
function PackageReport([string]$Path, [string]$Name, [string]$Work) {
  [IO.Compression.ZipFile]::ExtractToDirectory($Path, $Work)
  $root = (Resolve-Path -LiteralPath $Work).ProviderPath.TrimEnd('\')
  $files = foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object FullName) {
    $signer = $null
    if (IsProgram $file.FullName) {
      $certificate = (Get-AuthenticodeSignature -LiteralPath $file.FullName).SignerCertificate
      $signer = if ($certificate) { $certificate.GetNameInfo('SimpleName', $false) } else { 'unsigned' }
    }
    [pscustomobject]@{
      path = $file.FullName.Substring($root.Length + 1).Replace('\', '/')
      size = $file.Length
      sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash.ToLowerInvariant()
      signer = $signer
    }
  }
  [pscustomobject]@{
    file = $Name
    size = (Get-Item -LiteralPath $Path).Length
    architecture = Architecture (Join-Path $root 'Pi.exe')
    files = @($files)
  }
}

# Megabytes, one decimal.
function MB([double]$Bytes) { '{0:N1} MB' -f ($Bytes / 1MB) }

# A signed size difference in megabytes.
function Delta([double]$Bytes) { '{0}{1:N2} MB' -f $(if ($Bytes -ge 0) { '+' } else { '' }), ($Bytes / 1MB) }

$work = Join-Path ([IO.Path]::GetTempPath()) ('pi-contents-' + [guid]::NewGuid().ToString('n'))
New-Item -ItemType Directory $work | Out-Null
try {
  $zip = [IO.Compression.ZipFile]::OpenRead($Bundle)
  try {
    # The packages at the bundle's root, each to a path of this script's: the report runs also after a failed
    # verify, on a bundle nothing vouches for.
    $entries = @($zip.Entries | Where-Object { $_.FullName -like '*.msix' -and $_.FullName -notmatch '[\\/]' } |
      Sort-Object FullName)
    $index = 0
    $packages = foreach ($entry in $entries) {
      $index++
      $file = Join-Path $work "$index.msix"
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $file)
      PackageReport $file $entry.FullName (Join-Path $work "$index")
    }
  } finally {
    $zip.Dispose()
  }
} finally {
  Remove-Item -Recurse -Force -LiteralPath $work
}
$report = [pscustomobject]@{
  bundle = Split-Path -Leaf $Bundle
  size = (Get-Item -LiteralPath $Bundle).Length
  packages = @($packages)
}
[IO.File]::WriteAllText((Join-Path $Out 'report.json'), (ConvertTo-Json -Depth 6 $report))

$summary = @("### Contents of $($report.bundle) ($(MB $report.size))", '')
foreach ($package in $report.packages) {
  $total = ($package.files | Measure-Object -Property size -Sum).Sum
  $summary += "**$($package.architecture)**: $($package.file), $(MB $package.size); " +
    "$($package.files.Count) files, $(MB $total) unpacked"
  $summary += '', '| Kind | Files | Size |', '| -- | --: | --: |'
  $kinds = $package.files | Group-Object { [IO.Path]::GetExtension($_.path).ToLowerInvariant() } |
    Sort-Object { -($_.Group | Measure-Object -Property size -Sum).Sum }
  foreach ($kind in $kinds) {
    $kindSize = ($kind.Group | Measure-Object -Property size -Sum).Sum
    $summary += "| $(if ($kind.Name) { $kind.Name } else { '(none)' }) | $($kind.Count) | $(MB $kindSize) |"
  }
  $summary += ''
}
[IO.File]::WriteAllLines((Join-Path $Out 'summary.md'), [string[]]$summary)

if (-not $Previous) {
  [IO.File]::WriteAllText((Join-Path $Out 'diff.md'), "No diff: no earlier report to compare with.`n")
  return
}
$before = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $Previous 'report.json') | ConvertFrom-Json
$diff = @(
  "### Changes since $($before.bundle)", '',
  "Bundle: $(MB $before.size) to $(MB $report.size) ($(Delta ($report.size - $before.size)))", ''
)
foreach ($package in $report.packages) {
  $old = $before.packages | Where-Object { $_.architecture -eq $package.architecture }
  if (-not $old) {
    $diff += "**$($package.architecture)**: new", ''
    continue
  }
  $oldFiles = @{}
  foreach ($file in $old.files) { $oldFiles[$file.path] = $file }
  $lines = @()
  foreach ($file in $package.files) {
    $was = $oldFiles[$file.path]
    if (-not $was) {
      $lines += "| added | $($file.path) | | $($file.size) |"
      continue
    }
    $oldFiles.Remove($file.path)
    if ($was.sha256 -ne $file.sha256) { $lines += "| changed | $($file.path) | $($was.size) | $($file.size) |" }
    if ($was.signer -ne $file.signer) { $lines += "| signer | $($file.path) | $($was.signer) | $($file.signer) |" }
  }
  foreach ($path in $oldFiles.Keys | Sort-Object) { $lines += "| removed | $path | $($oldFiles[$path].size) | |" }
  $diff += "**$($package.architecture)**: $(MB $old.size) to $(MB $package.size) " +
    "($(Delta ($package.size - $old.size))), $($lines.Count) changes"
  if ($lines) { $diff += @('', '| Change | File | Before | After |', '| -- | -- | --: | --: |') + $lines }
  $diff += ''
}
$now = @($report.packages | ForEach-Object { $_.architecture })
foreach ($old in $before.packages | Where-Object { $now -notcontains $_.architecture }) {
  $diff += "**$($old.architecture)**: removed", ''
}
[IO.File]::WriteAllLines((Join-Path $Out 'diff.md'), [string[]]$diff)
