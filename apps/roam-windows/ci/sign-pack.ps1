# The signing job's work (ERNDL-1710; ERNDL-1327, parts 2 and 4), on the build's publish folders: unpacks them as
# checked (publish-zip.ps1), checks that every program in them but Pi.exe is Microsoft's (Package/code.ps1), signs each
# Pi.exe, packs the signed folders into the variant's bundle with its channel's App Installer file (Package/pack.ps1),
# signs the bundle (Package/sign.ps1). Runs only Microsoft's tools and this checkout's scripts on what it unpacked,
# nothing of the app. The certificate as sign.ps1 takes it: -Thumbprint (pi-roam-windows-ci.yml's sign job: a throwaway
# test certificate) or -Metadata and -Dlib (pi-roam-windows-release.yml's release job: Artifact Signing). The variant
# (dev or public, README "Variants") and the channel, its folder's address (ending in /), go to pack.ps1, which names
# the bundle (<file name>_<version>.msixbundle, Package/variants.conf) and places it at <channel>files/ in the channel's
# file, <channel>Pi.appinstaller, as on dl.earendil.com. The channel must be the variant's, whoever called (README,
# "CI"), its dl app (variants.conf's PI_DL_APP) and, by how the bundle is signed:
#   - through Artifact Signing (a release): one of the variant's channels (PI_CHANNELS) on dl.earendil.com;
#   - with a certificate of the user's store (-Thumbprint: CI's throwaway test certificate, whose subject signtool then
#     requires as the Publisher): a channel on feed.invalid, which never resolves, so a test package finds no update.
# Leaves the bundle and Pi.appinstaller in Out (made; it must not exist), and appends to Outputs (the step's
# GITHUB_OUTPUT) `bundle=<file name>`, `bundle-sha256=<hex>` and `installer-sha256=<hex>`.
#   sign-pack.ps1 -Zip <Pi-publish.zip> -Sha256 <hex> -Variant <dev|public> -Version <YYYY.MMDD.HHMM.0>
#     -Publisher <subject> -Channel <https://.../> -Out <folder> -Outputs <file>
#     (-Thumbprint <SHA-1> | -Metadata <metadata.json> -Dlib <Azure.CodeSigning.Dlib.dll>)
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string]$Zip,
  [Parameter(Mandatory)] [string]$Sha256,
  [Parameter(Mandatory)] [ValidateSet('dev', 'public')] [string]$Variant,
  [Parameter(Mandatory)] [string]$Version,
  [Parameter(Mandatory)] [string]$Publisher,
  [Parameter(Mandatory)] [string]$Channel,
  [Parameter(Mandatory)] [string]$Out,
  [Parameter(Mandatory)] [string]$Outputs,
  [Parameter(Mandatory, ParameterSetName = 'Store')] [string]$Thumbprint,
  [Parameter(Mandatory, ParameterSetName = 'ArtifactSigning')] [string]$Metadata,
  [Parameter(Mandatory, ParameterSetName = 'ArtifactSigning')] [string]$Dlib
)
$ErrorActionPreference = 'Stop'
$package = Join-Path $PSScriptRoot '..\Package'
. "$package\variant.ps1"
$own = Variant $Variant
$releaseHost = 'dl.earendil.com'
$testHost = 'feed.invalid'
if ($Channel -cnotmatch '^https://([^/]+)/([^/]+)/([^/]+)/$') { throw "$Channel is no channel's folder" }
$channelHost, $app, $name = $Matches[1], $Matches[2], $Matches[3]
if ($app -cne $own.DlApp) { throw "$Channel is no channel of the $Variant variant (its app is $($own.DlApp))" }
if ($PSCmdlet.ParameterSetName -eq 'Store') {
  if ($channelHost -cne $testHost) { throw "$Channel is no test channel (on $testHost) for a test certificate" }
} else {
  if ($channelHost -cne $releaseHost) { throw "$Channel is not on $releaseHost" }
  if ($own.Channels -cnotcontains $name) {
    throw "$Channel is no channel of the $Variant variant ($($own.Channels -join ', '))"
  }
}
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)
if (Test-Path -LiteralPath $Out) { throw "$Out exists" }
$certificate = if ($PSCmdlet.ParameterSetName -eq 'Store') {
  @{ Thumbprint = $Thumbprint }
} else {
  @{ Metadata = $Metadata; Dlib = $Dlib }
}
$work = Join-Path ([IO.Path]::GetTempPath()) ('pi-sign-pack-' + [guid]::NewGuid().ToString('n'))
try {
  & "$PSScriptRoot\publish-zip.ps1" -Unpack $Zip -Sha256 $Sha256 -Destination "$work\publish"
  $folders = @('win-arm64', 'win-x64') | ForEach-Object { Join-Path "$work\publish" $_ }
  foreach ($folder in $folders) { & "$package\code.ps1" -Folder $folder }
  & "$package\sign.ps1" -Path ($folders | ForEach-Object { Join-Path $_ 'Pi.exe' }) @certificate
  & "$package\pack.ps1" -Publish $folders -Variant $Variant -Version $Version -Publisher $Publisher `
    -Out "$work\packed" -Channel $Channel
  # pack.ps1 alone names the bundle: the one it wrote.
  $bundles = @(Get-ChildItem -LiteralPath "$work\packed" -Filter '*.msixbundle' -File)
  if ($bundles.Count -ne 1) { throw "pack.ps1 wrote $($bundles.Count) bundles, not one" }
  $bundle = $bundles[0].Name
  & "$package\sign.ps1" -Path "$work\packed\$bundle" @certificate
  New-Item -ItemType Directory $Out | Out-Null
  Move-Item -LiteralPath "$work\packed\$bundle", "$work\packed\Pi.appinstaller" -Destination $Out
} finally {
  Remove-Item -Recurse -Force -LiteralPath $work -ErrorAction SilentlyContinue
}
# Hex in lower case, as the other jobs compare them; ASCII, as GitHub reads its files (Windows PowerShell's `>>` writes
# UTF-16).
$hash = { param($Name) (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $Out $Name)).Hash.ToLowerInvariant() }
Add-Content -Encoding ASCII -LiteralPath $Outputs @(
  "bundle=$bundle",
  "bundle-sha256=$(& $hash $bundle)",
  "installer-sha256=$(& $hash 'Pi.appinstaller')"
)
