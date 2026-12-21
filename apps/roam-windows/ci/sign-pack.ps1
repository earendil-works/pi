# The signing job's work (ERNDL-1710; ERNDL-1327, parts 2 and 4), on the build's publish folders: unpacks them as
# checked (publish-zip.ps1), checks that every program in them but Pi.exe is Microsoft's (Package/code.ps1), signs each
# Pi.exe, packs the signed folders into the variant's bundle with its channel's App Installer file (Package/pack.ps1),
# signs the bundle (Package/sign.ps1). Runs only Microsoft's tools and this checkout's scripts on what it unpacked,
# nothing of the app. The certificate as sign.ps1 takes it: -Thumbprint (pi-roam-windows-ci.yml's sign job: a throwaway
# test certificate) or -Metadata and -Dlib (pi-roam-windows-release.yml's release job: Artifact Signing). The variant
# (dev or public, README "Variants") and the channel, its folder's address (ending in /), go to pack.ps1, which names
# the bundle (<file name>_<version>.msixbundle, Package/variants.conf) and places it at <channel>files/ in the channel's
# file, <channel>Pi.appinstaller, as on dl.earendil.com. The channel must be the variant's, whoever called (README,
# "CI"): on dl.earendil.com, dev's nightly and test of pi-roam-windows-dev or public's stable of pi-roam-windows
# (pi-roam-windows-release.yml's DEV_DL_APP and PUBLIC_DL_APP; ci/publish.sh holds the same pairs), signed by any
# publisher but the test one; on feed.invalid, which never resolves, the variant's app, signed by the test publisher
# only (pi-roam-windows-ci.yml's TEST_PUBLISHER).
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
$apps = @{ dev = 'pi-roam-windows-dev'; public = 'pi-roam-windows' }
$channels = @{ dev = @('nightly', 'test'); public = @('stable') }
$testPublisher = 'CN=Earendil Inc, O=Earendil Inc (test signing), C=US'
if ($Channel -cnotmatch '^https://([^/]+)/([^/]+)/([^/]+)/$') { throw "$Channel is no channel's folder" }
$channelHost, $app, $name = $Matches[1], $Matches[2], $Matches[3]
if ($app -cne $apps[$Variant]) { throw "$Channel is no channel of the $Variant variant (its app is $($apps[$Variant]))" }
$test = $Publisher -ceq $testPublisher
if ($channelHost -ceq 'feed.invalid') {
  if (-not $test) { throw "$Channel, a test channel, is for the test publisher only, not $Publisher" }
} elseif ($channelHost -ceq 'dl.earendil.com') {
  if ($test) { throw "$Channel is no channel for the test publisher" }
  if ($channels[$Variant] -cnotcontains $name) { throw "$Channel is no channel of the $Variant variant" }
} else {
  throw "$Channel is neither on dl.earendil.com nor a test channel on feed.invalid"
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
