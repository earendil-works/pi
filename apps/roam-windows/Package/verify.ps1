# Checks a signed bundle and its channel's App Installer file as CI's verify job runs it (ERNDL-1710; ERNDL-1327, part
# 6), before anything of them is installed or published:
#   - the channel's file: at most 64 KiB, its own Uri <Channel>Pi.appinstaller and Version, one MainBundle naming the
#     bundle's identity at <Channel>files/<the bundle's file name>, nothing else (what the app's UpdateFeed and dl's
#     publish accept), Channel the address of the channel's folder, ending in / (pack.ps1's -Channel);
#   - the bundle's signature is valid on this PC (signtool's default policy) and timestamped, by the subject Publisher;
#   - the bundle is the variant's (variants.conf): named <PI_FILE>_<Version>.msixbundle as pack.ps1 names it, its
#     identity PI_NAME at Version for Publisher; it holds exactly two packages, x64 and ARM64, of the same identity, at
#     most 30 MB each (ERNDL-1219's target), the bundle at most 100 MB (dl.earendil.com's upload limit);
#   - in each package: its manifest's identity, and display names and app execution alias the variant's; a Pi.exe for
#     its architecture, signed by Publisher and timestamped, and every other program Microsoft's (code.ps1); no .pdb;
#     the merged resources.pri and no Pi.pri (pack.ps1); and at its root the very bytes of the channel's App Installer
#     file.
# Prints the sizes. Throws at the first failure.
#   verify.ps1 -Bundle <<file>_<version>.msixbundle> -Installer <Pi.appinstaller> -Variant <dev|public>
#     -Publisher <subject> -Version <version> -Channel <https://.../>
param(
  [Parameter(Mandatory)] [string]$Bundle,
  [Parameter(Mandatory)] [string]$Installer,
  [Parameter(Mandatory)] [ValidateSet('dev', 'public')] [string]$Variant,
  [Parameter(Mandatory)] [string]$Publisher,
  [Parameter(Mandatory)] [string]$Version,
  [Parameter(Mandatory)] [string]$Channel
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\sdk.ps1"
. "$PSScriptRoot\pe.ps1"
. "$PSScriptRoot\variant.ps1"
Add-Type -AssemblyName System.IO.Compression.FileSystem

$wanted = Variant $Variant
$name = $wanted.Name
$architectures = @('arm64', 'x64')
$packageLimit = 30MB
$bundleLimit = 100MB
$foundation = 'http://schemas.microsoft.com/appx/manifest/foundation/windows10'
$bundleXml = 'http://schemas.microsoft.com/appx/2013/bundle'
$installerXml = 'http://schemas.microsoft.com/appx/appinstaller/2021'

$Bundle = (Resolve-Path -LiteralPath $Bundle).ProviderPath
$Installer = (Resolve-Path -LiteralPath $Installer).ProviderPath
$bundleName = Split-Path -Leaf $Bundle
$FeedUri = "${Channel}Pi.appinstaller"
$BundleUri = "${Channel}files/$bundleName"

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

# Fails unless Element's attributes, namespace declarations aside, are exactly Expected's names with its values.
function ExpectAttributes(
  [string]$What, [Xml.XmlElement]$Element, [Collections.Specialized.OrderedDictionary]$Expected
) {
  $actual = @($Element.Attributes | Where-Object { $_.Name -ne 'xmlns' -and $_.Prefix -ne 'xmlns' })
  Expect "${What}'s attributes" (($actual | ForEach-Object Name | Sort-Object) -join ', ') `
    (($Expected.Keys | Sort-Object) -join ', ')
  foreach ($attribute in $Expected.Keys) {
    Expect "${What}'s $attribute" $Element.GetAttribute($attribute) $Expected[$attribute]
  }
}

# The entry Entry of the zip archive at Path, extracted to Destination.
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

Expect "the bundle's file name" $bundleName "$($wanted.File)_$Version.msixbundle"

# The channel's file, as the app (Pi.Core/UpdateFeed.cs: at most 64 KiB) and dl read it.
if ((Get-Item -LiteralPath $Installer).Length -gt 64KB) {
  throw "the channel's file is over 64 KiB, which the app refuses"
}
$stream = [IO.File]::OpenRead($Installer)
try { $feed = (ReadXml $stream).DocumentElement } finally { $stream.Dispose() }
Expect "the channel file's root" "{$($feed.NamespaceURI)}$($feed.LocalName)" "{$installerXml}AppInstaller"
ExpectAttributes "the channel file's root" $feed ([ordered]@{ Uri = $FeedUri; Version = $Version })
$children = @($feed.ChildNodes | Where-Object { $_.NodeType -ne 'Whitespace' -and $_.NodeType -ne 'Comment' })
$names = ($children | ForEach-Object { "{$($_.NamespaceURI)}$($_.LocalName)" }) -join ', '
Expect "the channel file's children" $names "{$installerXml}MainBundle"
ExpectAttributes "the channel file's MainBundle" $children[0] ([ordered]@{
    Name = $name; Publisher = $Publisher; Version = $Version; Uri = $BundleUri
  })
if ($children[0].HasChildNodes) { throw "the channel file's MainBundle has content" }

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
  $namespaces.AddNamespace('uap', 'http://schemas.microsoft.com/appx/manifest/uap/windows10')
  $namespaces.AddNamespace('uap5', 'http://schemas.microsoft.com/appx/manifest/uap/windows10/5')
  $identity = $manifest.SelectSingleNode('b:Identity', $namespaces)
  ExpectAttributes "the bundle's identity" $identity ([ordered]@{
      Name = $name; Publisher = $Publisher; Version = $Version
    })
  $packages = @($manifest.SelectNodes('b:Packages/b:Package', $namespaces))
  $kinds = ($packages | ForEach-Object { "$($_.Type) $($_.Architecture)" } | Sort-Object) -join ', '
  Expect "the bundle's packages" $kinds (($architectures | ForEach-Object { "application $_" }) -join ', ')

  $installerHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Installer).Hash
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
    ExpectAttributes "the $arch package's identity" $own.SelectSingleNode('f:Identity', $namespaces) ([ordered]@{
        Name = $name; ProcessorArchitecture = $arch; Publisher = $Publisher; Version = $Version
      })
    $displayName = $own.SelectSingleNode('f:Properties/f:DisplayName', $namespaces).InnerText
    Expect "the $arch package's display name" $displayName $wanted.DisplayName
    $application = $own.SelectSingleNode('f:Applications/f:Application', $namespaces)
    Expect "the $arch package's app's display name" `
      $application.SelectSingleNode('uap:VisualElements', $namespaces).GetAttribute('DisplayName') $wanted.DisplayName
    $aliases = @($application.SelectNodes('f:Extensions/uap5:Extension/uap5:AppExecutionAlias/uap5:ExecutionAlias',
        $namespaces) | ForEach-Object { $_.GetAttribute('Alias') })
    Expect "the $arch package's app execution aliases" ($aliases -join ', ') "$($wanted.Alias).exe"
    Expect "the $arch package's Pi.exe" (Architecture "$layout\Pi.exe") $arch
    ExpectSigned "$layout\Pi.exe"
    & "$PSScriptRoot\code.ps1" -Folder $layout
    $pdbs = @(Get-ChildItem -LiteralPath $layout -Recurse -File -Filter *.pdb)
    if ($pdbs) { throw "the $arch package holds $($pdbs[0].Name)" }
    if (-not (Test-Path -LiteralPath "$layout\resources.pri")) { throw "the $arch package has no resources.pri" }
    if (Test-Path -LiteralPath "$layout\Pi.pri") { throw "the $arch package holds Pi.pri beside resources.pri" }
    $carried = "$layout\Pi.appinstaller"
    if (-not (Test-Path -LiteralPath $carried)) { throw "the $arch package carries no Pi.appinstaller" }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $carried).Hash -cne $installerHash) {
      throw "the $arch package's Pi.appinstaller is not the channel's"
    }
  }

} finally {
  Remove-Item -Recurse -Force -LiteralPath $work
}
$sizes
'{0} {1:N1} MB' -f (Split-Path -Leaf $Bundle), ($bundleSize / 1MB)
"verified: $Bundle, signed by $Publisher, and its channel file"
