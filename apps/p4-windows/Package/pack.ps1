# Packs the app as MSIX (ERNDL-1387): one package per architecture from its `dotnet publish` folder, then one bundle of
# them, all unsigned (sign.ps1 signs the bundle; the packages in it need no signatures of their own). A package holds
# the folder as published, less its .pdb files, plus the manifest, the logos (Assets, logos.sh) and a resources.pri in
# place of Pi.pri: the app's resources and the logos in one index. Windows picks the logos' sizes through the package's
# resources.pri, and the app reads its own resources from resources.pri once there is one (with Pi.pri beside a
# resources.pri of the logos alone, WinUI found none of its own and the app crashed at start, measured).
#   pack.ps1 -Publish <folder>[,<folder>...] -Version <YYYY.MMDD.HHMM.0> -Publisher <subject> -Out <folder>
#     [-FeedUri https://dl.earendil.com/pi-windows-dev/<channel>/Pi.appinstaller
#      -BundleUri https://dl.earendil.com/pi-windows-dev/<channel>/files/Pi_<version>.msixbundle]
# Each folder's architecture is its Pi.exe's (its PE header). Publisher is the subject of the certificate sign.ps1 signs
# with: Windows refuses a package whose Publisher is not its signer's subject. Writes to Out (emptied first):
#   Pi_<version>.msixbundle, packages\Pi_<version>_<arch>.msix
# and prints each file's size. With a channel's addresses (FeedUri, where its App Installer file is published;
# BundleUri, where this bundle is), also Pi.appinstaller, the channel's App Installer file naming this bundle
# (Pi.appinstaller in this folder is its template), published after the bundle; every package carries the same file at
# its root, where the app reads its channel's feed address (ERNDL-1388). dl.earendil.com (ERNDL-1608) takes the file
# only at its channel's feed address and with the bundle under the channel's files/. Without them the packages name no
# feed: a development package, which never updates.
[CmdletBinding(DefaultParameterSetName = 'NoFeed')]
param(
  [Parameter(Mandatory)] [string[]]$Publish,
  [Parameter(Mandatory)] [string]$Version,
  [Parameter(Mandatory)] [string]$Publisher,
  [Parameter(Mandatory)] [string]$Out,
  [Parameter(Mandatory, ParameterSetName = 'Feed')] [string]$FeedUri,
  [Parameter(Mandatory, ParameterSetName = 'Feed')] [string]$BundleUri
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\sdk.ps1"
$withFeed = $PSCmdlet.ParameterSetName -eq 'Feed'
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

# The architecture of the program at Path, from its PE header's machine field.
function Architecture([string]$Path) {
  $file = [IO.File]::OpenRead($Path)
  try {
    $reader = New-Object IO.BinaryReader $file
    $file.Position = 0x3C
    $file.Position = $reader.ReadInt32() + 4
    $machine = $reader.ReadUInt16()
  } finally {
    $file.Dispose()
  }
  switch ($machine) {
    0x8664 { 'x64' }
    0xAA64 { 'arm64' }
    default { throw "$Path is for neither x64 nor ARM64" }
  }
}

# A template of this folder with its comments left out: they are notes for this repository, not for every installed
# package's manifest or the feed dl.earendil.com serves byte for byte.
function Template([string]$Name) {
  $document = [xml](Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot $Name))
  foreach ($comment in @($document.SelectNodes('//comment()'))) { [void]$comment.ParentNode.RemoveChild($comment) }
  $document
}

# The manifest for one architecture: the template with the identity this build gives it.
function Manifest([string]$Architecture, [string]$Path) {
  $manifest = Template 'AppxManifest.xml'
  $identity = $manifest.Package.Identity
  $identity.Publisher = $Publisher
  $identity.Version = $Version
  $identity.ProcessorArchitecture = $Architecture
  $manifest.Save($Path)
}

# The channel's App Installer file: the template with the feed's address and this bundle's identity and address.
$feed = Join-Path $work 'Pi.appinstaller'
if ($withFeed) {
  $installer = Template 'Pi.appinstaller'
  $installer.AppInstaller.Uri = $FeedUri
  $installer.AppInstaller.Version = $Version
  $main = $installer.AppInstaller.MainBundle
  $main.Name = (Template 'AppxManifest.xml').Package.Identity.Name
  $main.Publisher = $Publisher
  $main.Version = $Version
  $main.Uri = $BundleUri
  $installer.Save($feed)
}

# MakePri's default configuration: the folder indexer takes the logos with their qualifiers, the PRI indexer Pi.pri.
RunSdkTool makepri @('createconfig', '/cf', "$work\priconfig.xml", '/dq', 'en-US', '/pv', '10.0.0', '/o')

foreach ($folder in $Publish) {
  $arch = Architecture (Join-Path $folder 'Pi.exe')
  $layout = Join-Path $work $arch
  # A second folder of the same architecture would be copied into the first's layout.
  if (Test-Path -LiteralPath $layout) { throw "two publish folders for $arch" }
  Copy-Item -Recurse -LiteralPath $folder $layout
  Get-ChildItem -Recurse -Filter *.pdb -LiteralPath $layout | Remove-Item
  Copy-Item -Recurse -Force (Join-Path $PSScriptRoot 'Assets\*') (New-Item -ItemType Directory -Force "$layout\Assets")
  Manifest $arch (Join-Path $layout 'AppxManifest.xml')
  if ($withFeed) { Copy-Item -LiteralPath $feed $layout }
  # Indexed from a folder of their own: the layout's other files (the languages' .mui folders among them) are no
  # resources of the package.
  $index = New-Item -ItemType Directory (Join-Path $work "index-$arch")
  Copy-Item -Recurse (Join-Path $PSScriptRoot 'Assets') $index
  Move-Item -LiteralPath "$layout\Pi.pri" $index
  RunSdkTool makepri @('new', '/pr', $index, '/cf', "$work\priconfig.xml", '/mn', "$layout\AppxManifest.xml",
    '/of', "$layout\resources.pri", '/o')
  RunSdkTool makeappx @('pack', '/o', '/d', $layout, '/p', (Join-Path $packages "Pi_$($Version)_$arch.msix"))
}
$bundle = Join-Path $Out "Pi_$Version.msixbundle"
RunSdkTool makeappx @('bundle', '/o', '/d', $packages, '/p', $bundle, '/bv', $Version)
# The feed beside the bundle only once the bundle is there: a run that failed leaves no feed to publish.
if ($withFeed) { Move-Item -LiteralPath $feed $Out }
Remove-Item -Recurse -Force -LiteralPath $work

foreach ($file in @(Get-ChildItem -LiteralPath $packages) + @(Get-Item -LiteralPath $bundle)) {
  '{0} {1:N1} MB' -f $file.Name, ($file.Length / 1MB)
}
