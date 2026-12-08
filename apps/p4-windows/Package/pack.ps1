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
$makeappx = SdkTool makeappx
$makepri = SdkTool makepri

Remove-Item -Recurse -Force $Out -ErrorAction SilentlyContinue
$packages = New-Item -ItemType Directory -Force (Join-Path $Out 'packages')
$work = New-Item -ItemType Directory -Force (Join-Path $Out 'work')

# Runs an SDK tool, its output shown only when it fails (makeappx lists every file it packs).
function Run([string]$Tool, [string[]]$Arguments) {
  $output = & $Tool @Arguments 2>&1
  if ($LASTEXITCODE) {
    $output | Write-Host
    throw "$(Split-Path -Leaf $Tool) failed ($LASTEXITCODE)"
  }
}

# The architecture of the program at Path, from its PE header's machine field.
function Architecture([string]$Path) {
  $bytes = [IO.File]::ReadAllBytes($Path)
  $header = [BitConverter]::ToInt32($bytes, 0x3C)
  switch ([BitConverter]::ToUInt16($bytes, $header + 4)) {
    0x8664 { 'x64' }
    0xAA64 { 'arm64' }
    default { throw "$Path is for neither x64 nor ARM64" }
  }
}

# The manifest for one architecture: the template with the identity this build gives it.
function Manifest([string]$Architecture, [string]$Path) {
  $manifest = [xml](Get-Content -Raw (Join-Path $PSScriptRoot 'AppxManifest.xml'))
  $identity = $manifest.Package.Identity
  $identity.Publisher = $Publisher
  $identity.Version = $Version
  $identity.ProcessorArchitecture = $Architecture
  $manifest.Save($Path)
}

# The channel's App Installer file: the template with the feed's address and this bundle's identity and address.
if ($PSCmdlet.ParameterSetName -eq 'Feed') {
  $feed = [xml](Get-Content -Raw (Join-Path $PSScriptRoot 'Pi.appinstaller'))
  $feed.AppInstaller.Uri = $FeedUri
  $feed.AppInstaller.Version = $Version
  $main = $feed.AppInstaller.MainBundle
  $main.Name = ([xml](Get-Content -Raw (Join-Path $PSScriptRoot 'AppxManifest.xml'))).Package.Identity.Name
  $main.Publisher = $Publisher
  $main.Version = $Version
  $main.Uri = $BundleUri
  $feed.Save((Join-Path $Out 'Pi.appinstaller'))
}

# MakePri's default configuration: the folder indexer takes the logos with their qualifiers, the PRI indexer Pi.pri.
Run $makepri @('createconfig', '/cf', "$work\priconfig.xml", '/dq', 'en-US', '/pv', '10.0.0', '/o')

foreach ($folder in $Publish) {
  $arch = Architecture (Join-Path $folder 'Pi.exe')
  $layout = Join-Path $work $arch
  Copy-Item -Recurse $folder $layout
  Get-ChildItem -Recurse -Filter *.pdb $layout | Remove-Item
  Copy-Item -Recurse -Force (Join-Path $PSScriptRoot 'Assets\*') (New-Item -ItemType Directory -Force "$layout\Assets")
  Manifest $arch (Join-Path $layout 'AppxManifest.xml')
  if ($feed) { Copy-Item (Join-Path $Out 'Pi.appinstaller') $layout }
  # Indexed from a folder of their own: the layout's other files (the languages' .mui folders among them) are no
  # resources of the package.
  $index = New-Item -ItemType Directory (Join-Path $work "index-$arch")
  Copy-Item -Recurse (Join-Path $PSScriptRoot 'Assets') $index
  Move-Item "$layout\Pi.pri" $index
  Run $makepri @('new', '/pr', $index, '/cf', "$work\priconfig.xml", '/mn', "$layout\AppxManifest.xml",
    '/of', "$layout\resources.pri", '/o')
  Run $makeappx @('pack', '/o', '/d', $layout, '/p', (Join-Path $packages "Pi_$($Version)_$arch.msix"))
}
$bundle = Join-Path $Out "Pi_$Version.msixbundle"
Run $makeappx @('bundle', '/o', '/d', $packages, '/p', $bundle, '/bv', $Version)
Remove-Item -Recurse -Force $work

foreach ($file in @(Get-ChildItem $packages) + @(Get-Item $bundle)) {
  '{0} {1:N1} MB' -f $file.Name, ($file.Length / 1MB)
}
