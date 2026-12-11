# Checks a signed bundle and its channel's App Installer file as CI's verify job runs it (ERNDL-1710; ERNDL-1327, part
# 6), before anything of them is installed or published:
#   - the bundle's signature is valid on this PC (signtool's default policy) and timestamped, by the subject Publisher;
#   - the bundle is Earendil.PiDev at Version for Publisher and holds exactly two packages, x64 and ARM64, of the same
#     identity, at most 30 MB each (ERNDL-1219's target), the bundle at most 100 MB (dl.earendil.com's upload limit);
#   - in each package: its manifest's identity; a Pi.exe for its architecture, signed by Publisher and timestamped, and
#     every other program Microsoft's (code.ps1); no .pdb; the merged resources.pri and no Pi.pri (pack.ps1); and at
#     its root the very bytes of the channel's App Installer file;
#   - the channel's file: its own Uri FeedUri and Version, one MainBundle naming the bundle's identity at BundleUri,
#     nothing else (what the app's UpdateFeed and dl's publish accept).
# Prints the sizes. Throws at the first failure.
#   verify.ps1 -Bundle <Pi_<version>.msixbundle> -Installer <Pi.appinstaller> -Publisher <subject> -Version <version>
#     -FeedUri <https://.../Pi.appinstaller> -BundleUri <https://.../files/Pi_<version>.msixbundle>
param(
  [Parameter(Mandatory)] [string]$Bundle,
  [Parameter(Mandatory)] [string]$Installer,
  [Parameter(Mandatory)] [string]$Publisher,
  [Parameter(Mandatory)] [string]$Version,
  [Parameter(Mandatory)] [string]$FeedUri,
  [Parameter(Mandatory)] [string]$BundleUri
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\sdk.ps1"
. "$PSScriptRoot\pe.ps1"
Add-Type -AssemblyName System.IO.Compression.FileSystem

$name = 'Earendil.PiDev'
$architectures = @('arm64', 'x64')
$packageLimit = 30MB
$bundleLimit = 100MB
$foundation = 'http://schemas.microsoft.com/appx/manifest/foundation/windows10'
$bundleXml = 'http://schemas.microsoft.com/appx/2013/bundle'
$installerXml = 'http://schemas.microsoft.com/appx/appinstaller/2021'

$Bundle = (Resolve-Path -LiteralPath $Bundle).ProviderPath
$Installer = (Resolve-Path -LiteralPath $Installer).ProviderPath

# Fails unless Actual equals Expected, naming What.
function Expect([string]$What, $Actual, $Expected) {
  if ($Actual -cne $Expected) { throw "${What} is '$Actual', not '$Expected'" }
}

# The signature of the file at Path: valid, timestamped, by Publisher.
function ExpectSigned([string]$Path) {
  $signature = Get-AuthenticodeSignature -LiteralPath $Path
  Expect "$Path's signature" $signature.Status 'Valid'
  Expect "$Path's signer" $signature.SignerCertificate.Subject $Publisher
  if (-not $signature.TimeStamperCertificate) { throw "$Path's signature has no timestamp" }
}

# An XML file read as untrusted input: no DTD.
function ReadXml([IO.Stream]$Stream) {
  $settings = New-Object Xml.XmlReaderSettings
  $settings.DtdProcessing = 'Prohibit'
  $reader = [Xml.XmlReader]::Create($Stream, $settings)
  try {
    $document = New-Object Xml.XmlDocument
    $document.Load($reader)
    $document
  } finally {
    $reader.Dispose()
  }
}

# The element's attributes other than namespace declarations, as name=value, sorted.
function Attributes([Xml.XmlElement]$Element) {
  ($Element.Attributes | Where-Object { $_.Name -ne 'xmlns' -and $_.Prefix -ne 'xmlns' } |
    ForEach-Object { "$($_.Name)=$($_.Value)" } | Sort-Object) -join '; '
}

# The entry Name of the zip archive at Path, extracted to Destination.
function ExtractEntry([string]$Path, [string]$Entry, [string]$Destination) {
  $zip = [IO.Compression.ZipFile]::OpenRead($Path)
  try {
    $found = $zip.GetEntry($Entry)
    if (-not $found) { throw "$Path has no $Entry" }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($found, $Destination)
  } finally {
    $zip.Dispose()
  }
}

# The bundle: signed as a whole, its size, its manifest.
RunSdkTool signtool @('verify', '/pa', $Bundle)
ExpectSigned $Bundle
$bundleSize = (Get-Item -LiteralPath $Bundle).Length
if ($bundleSize -gt $bundleLimit) { throw "the bundle is $bundleSize bytes, over $bundleLimit" }
$work = Join-Path ([IO.Path]::GetTempPath()) ('pi-verify-' + [guid]::NewGuid().ToString('n'))
New-Item -ItemType Directory $work | Out-Null
try {
  ExtractEntry $Bundle 'AppxMetadata/AppxBundleManifest.xml' "$work\bundle.xml"
  $stream = [IO.File]::OpenRead("$work\bundle.xml")
  try { $manifest = (ReadXml $stream).DocumentElement } finally { $stream.Dispose() }
  $namespaces = New-Object Xml.XmlNamespaceManager (New-Object Xml.NameTable)
  $namespaces.AddNamespace('b', $bundleXml)
  $namespaces.AddNamespace('f', $foundation)
  $identity = $manifest.SelectSingleNode('b:Identity', $namespaces)
  Expect "the bundle's identity" (Attributes $identity) "Name=$name; Publisher=$Publisher; Version=$Version"
  $packages = @($manifest.SelectNodes('b:Packages/b:Package', $namespaces))
  Expect "the bundle's packages" (($packages | ForEach-Object { "$($_.Type) $($_.Architecture)" } | Sort-Object) -join ', ') `
    (($architectures | ForEach-Object { "application $_" }) -join ', ')

  $installerBytes = [IO.File]::ReadAllBytes($Installer)
  $sizes = @()
  foreach ($package in $packages) {
    $arch = $package.Architecture
    Expect "the $arch package's version" $package.Version $Version
    $file = "$work\$arch.msix"
    ExtractEntry $Bundle $package.FileName $file
    $size = (Get-Item -LiteralPath $file).Length
    if ($size -gt $packageLimit) { throw "the $arch package is $size bytes, over $packageLimit" }
    $sizes += '{0} {1:N1} MB' -f $package.FileName, ($size / 1MB)
    $layout = "$work\$arch"
    [IO.Compression.ZipFile]::ExtractToDirectory($file, $layout)

    $stream = [IO.File]::OpenRead("$layout\AppxManifest.xml")
    try { $own = (ReadXml $stream).DocumentElement } finally { $stream.Dispose() }
    Expect "the $arch package's identity" (Attributes $own.SelectSingleNode('f:Identity', $namespaces)) `
      "Name=$name; ProcessorArchitecture=$arch; Publisher=$Publisher; Version=$Version"
    Expect "the $arch package's Pi.exe" (Architecture "$layout\Pi.exe") $arch
    ExpectSigned "$layout\Pi.exe"
    & "$PSScriptRoot\code.ps1" -Folder $layout
    $pdbs = @(Get-ChildItem -LiteralPath $layout -Recurse -File -Filter *.pdb)
    if ($pdbs) { throw "the $arch package holds $($pdbs[0].Name)" }
    if (-not (Test-Path -LiteralPath "$layout\resources.pri")) { throw "the $arch package has no resources.pri" }
    if (Test-Path -LiteralPath "$layout\Pi.pri") { throw "the $arch package holds Pi.pri beside resources.pri" }
    $carried = "$layout\Pi.appinstaller"
    if (-not (Test-Path -LiteralPath $carried)) { throw "the $arch package carries no Pi.appinstaller" }
    if ([Convert]::ToBase64String([IO.File]::ReadAllBytes($carried)) -cne [Convert]::ToBase64String($installerBytes)) {
      throw "the $arch package's Pi.appinstaller is not the channel's"
    }
  }

  # The channel's file, as the app and dl read it.
  $stream = [IO.File]::OpenRead($Installer)
  try { $feed = (ReadXml $stream).DocumentElement } finally { $stream.Dispose() }
  Expect "the channel file's root" "{$($feed.NamespaceURI)}$($feed.LocalName)" "{$installerXml}AppInstaller"
  Expect "the channel file's root attributes" (Attributes $feed) "Uri=$FeedUri; Version=$Version"
  $children = @($feed.ChildNodes | Where-Object { $_.NodeType -ne 'Whitespace' -and $_.NodeType -ne 'Comment' })
  Expect "the channel file's children" (($children | ForEach-Object { "{$($_.NamespaceURI)}$($_.LocalName)" }) -join ', ') `
    "{$installerXml}MainBundle"
  Expect "the channel file's MainBundle" (Attributes $children[0]) `
    "Name=$name; Publisher=$Publisher; Uri=$BundleUri; Version=$Version"
  if ($children[0].HasChildNodes) { throw "the channel file's MainBundle has content" }
} finally {
  Remove-Item -Recurse -Force -LiteralPath $work
}
$sizes
'{0} {1:N1} MB' -f (Split-Path -Leaf $Bundle), ($bundleSize / 1MB)
"verified: $Bundle, signed by $Publisher, and its channel file"
