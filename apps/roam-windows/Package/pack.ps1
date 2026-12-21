# Packs the app as MSIX (ERNDL-1387), as one of its variants (README, "Variants"; variants.conf): one package per
# architecture from its `dotnet publish` folder, then one bundle of them, all unsigned (sign.ps1 signs the bundle; the
# packages in it need no signatures of their own). One publish serves both variants: the variant is the package's
# (its manifest, its logos), and the app knows its own by its package's Name. A package holds the folder as published,
# less its .pdb files, plus the manifest, the variant's logos (logos.sh) and a resources.pri in place of Pi.pri: the
# app's resources and the logos in one index. Windows picks the logos' sizes through the package's resources.pri, and
# the app reads its own resources from resources.pri once there is one (with Pi.pri beside a resources.pri of the logos
# alone, WinUI found none of its own and the app crashed at start, measured).
#   pack.ps1 -Publish <folder>[,<folder>...] [-Variant dev|public] -Version <YYYY.MMDD.HHMM.0> -Publisher <subject>
#     -Out <folder> [-Channel https://dl.earendil.com/<dl app>/<channel>/]
# Each folder's architecture is its Pi.exe's (its PE header). Variant is dev unless given. Publisher is the subject of
# the certificate sign.ps1 signs with: Windows refuses a package whose Publisher is not its signer's subject. Writes to
# Out (emptied first), <file> the variant's PI_FILE (Pi-Roam-Dev, Pi-Roam):
#   <file>_<version>.msixbundle, packages\<file>_<version>_<arch>.msix
# and prints each file's size; this script alone names the bundle. With a channel, the address of its folder (ending
# in /), also Pi.appinstaller, the channel's App Installer file (Pi.appinstaller in this folder is its template), its
# own address <Channel>Pi.appinstaller, naming this bundle at <Channel>files/<file>_<version>.msixbundle, published
# after the bundle: dl.earendil.com's layout (ERNDL-1608). Every package carries the same file at its root, where the
# app reads its channel's feed address (ERNDL-1388). Without a channel the packages name no feed: a development
# package, which never updates.
param(
  [Parameter(Mandatory)] [string[]]$Publish,
  [ValidateSet('dev', 'public')] [string]$Variant = 'dev',
  [Parameter(Mandatory)] [string]$Version,
  [Parameter(Mandatory)] [string]$Publisher,
  [Parameter(Mandatory)] [string]$Out,
  [string]$Channel
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\sdk.ps1"
. "$PSScriptRoot\pe.ps1"
. "$PSScriptRoot\variant.ps1"
$own = Variant $Variant
# A folder's address, as the channel's file names its parts by it: HTTPS (the app takes no other feed, ERNDL-1388),
# no query or fragment.
if ($Channel -and $Channel -notmatch '^https://[^?#\s]+/$') { throw "not a channel folder's HTTPS address: $Channel" }
# The version is a UTC minute (ERNDL-1219), its parts written as numbers: anything else is refused before any work
# (makeappx would take 0.0.0.0 for the bundle as "now", and a later build could carry a lower version).
if ($Version -notmatch '^(\d{4})\.([1-9]\d{2,3})\.(0|[1-9]\d{0,3})\.0$') {
  throw "not a YYYY.MMDD.HHMM.0 version: $Version"
}
$year, $monthDay, $hourMinute = [int]$Matches[1], [int]$Matches[2], [int]$Matches[3]
try {
  $month, $hour = [math]::Floor($monthDay / 100), [math]::Floor($hourMinute / 100)
  [void][datetime]::new($year, $month, $monthDay % 100, $hour, $hourMinute % 100, 0)
} catch {
  throw "not a UTC minute: $Version"
}
# Full paths: .NET's calls (ReadAllBytes, Save) resolve a relative one against the process's folder, not PowerShell's.
$Publish = @($Publish | ForEach-Object { (Resolve-Path -LiteralPath $_).ProviderPath })
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)

# A file left from an earlier run (one held open, say) is never packed again: removing it fails the run.
if (Test-Path -LiteralPath $Out) { Remove-Item -Recurse -Force -LiteralPath $Out }
$packages = New-Item -ItemType Directory (Join-Path $Out 'packages')
$work = New-Item -ItemType Directory (Join-Path $Out 'work')

# A template of this folder with its comments left out: they are notes for this repository, not for every installed
# package's manifest or the feed dl.earendil.com serves byte for byte.
function Template([string]$Name) {
  $document = [xml](Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot $Name))
  foreach ($comment in @($document.SelectNodes('//comment()'))) { [void]$comment.ParentNode.RemoveChild($comment) }
  $document
}

# The manifest for one architecture: the template with the variant's names and the identity this build gives it.
function Manifest([string]$Architecture, [string]$Path) {
  $manifest = Template 'AppxManifest.xml'
  $manifest.Package.Properties.DisplayName = $own.DisplayName
  $application = $manifest.Package.Applications.Application
  $application.VisualElements.DisplayName = $own.DisplayName
  $application.VisualElements.Description = $own.DisplayName
  $application.Extensions.Extension.AppExecutionAlias.ExecutionAlias.Alias = "$($own.Alias).exe"
  $identity = $manifest.Package.Identity
  $identity.Name = $own.Name
  $identity.Publisher = $Publisher
  $identity.Version = $Version
  $identity.ProcessorArchitecture = $Architecture
  $manifest.Save($Path)
}

$bundleName = "$($own.File)_$Version.msixbundle"

# The channel's App Installer file: the template with the feed's address and this bundle's identity and address.
$feed = Join-Path $work 'Pi.appinstaller'
if ($Channel) {
  $installer = Template 'Pi.appinstaller'
  $installer.AppInstaller.Uri = "${Channel}Pi.appinstaller"
  $installer.AppInstaller.Version = $Version
  $main = $installer.AppInstaller.MainBundle
  $main.Name = $own.Name
  $main.Publisher = $Publisher
  $main.Version = $Version
  $main.Uri = "${Channel}files/$bundleName"
  $installer.Save($feed)
}

# MakePri's default configuration: the folder indexer takes the logos with their qualifiers, the PRI indexer Pi.pri.
RunSdkTool makepri @('createconfig', '/cf', "$work\priconfig.xml", '/dq', 'en-US', '/pv', '10.0.0', '/o')

foreach ($folder in $Publish) {
  $arch = Architecture (Join-Path $folder 'Pi.exe')
  $layout = Join-Path $work $arch
  # A second folder of the same architecture would be copied into the first's layout.
  if (Test-Path -LiteralPath $layout) { throw "two publish folders for $arch" }
  # The publish folder's files into the layout, its debug symbols (.pdb) left out: they never ship, and Native AOT's
  # are a large part of the folder, so they are skipped rather than copied and deleted again.
  $root = $folder.TrimEnd('\')
  foreach ($file in Get-ChildItem -Recurse -File -Force -LiteralPath $root) {
    if ($file.Extension -eq '.pdb') { continue }
    $target = $layout + $file.FullName.Substring($root.Length)
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
    [IO.File]::Copy($file.FullName, $target)
  }
  Copy-Item -Recurse -Force (Join-Path $own.Logos '*') (New-Item -ItemType Directory -Force "$layout\Assets")
  Manifest $arch (Join-Path $layout 'AppxManifest.xml')
  if ($Channel) { Copy-Item -LiteralPath $feed $layout }
  # Indexed from a folder of their own: the layout's other files (the languages' .mui folders among them) are no
  # resources of the package.
  $index = New-Item -ItemType Directory (Join-Path $work "index-$arch")
  Copy-Item -Recurse (Join-Path $own.Logos '*') (New-Item -ItemType Directory "$index\Assets")
  Move-Item -LiteralPath "$layout\Pi.pri" $index
  RunSdkTool makepri @('new', '/pr', $index, '/cf', "$work\priconfig.xml", '/mn', "$layout\AppxManifest.xml",
    '/of', "$layout\resources.pri", '/o')
  $package = Join-Path $packages "$($own.File)_$($Version)_$arch.msix"
  RunSdkTool makeappx @('pack', '/o', '/d', $layout, '/p', $package)
}
$bundle = Join-Path $Out $bundleName
RunSdkTool makeappx @('bundle', '/o', '/d', $packages, '/p', $bundle, '/bv', $Version)
# The feed beside the bundle only once the bundle is there: a run that failed leaves no feed to publish.
if ($Channel) { Move-Item -LiteralPath $feed $Out }
Remove-Item -Recurse -Force -LiteralPath $work

foreach ($file in @(Get-ChildItem -LiteralPath $packages) + @(Get-Item -LiteralPath $bundle)) {
  '{0} {1:N1} MB' -f $file.Name, ($file.Length / 1MB)
}
