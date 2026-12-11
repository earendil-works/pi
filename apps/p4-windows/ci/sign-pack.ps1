# The signing job's work (ERNDL-1710; ERNDL-1327, parts 2 and 4), on the build's publish folders: unpacks them as
# checked (publish-zip.ps1), checks that every program in them but Pi.exe is Microsoft's (Package/code.ps1), signs each
# Pi.exe, packs the signed folders into the bundle with its channel's App Installer file (Package/pack.ps1), signs the
# bundle (Package/sign.ps1). Runs only Microsoft's tools and this checkout's scripts on what it unpacked, nothing of the
# app. The certificate as sign.ps1 takes it: -Thumbprint (CI's unsigned path: a throwaway test certificate) or
# -Metadata and -Dlib (the release job: Artifact Signing). Writes Out (emptied first, pack.ps1):
# Pi_<version>.msixbundle and Pi.appinstaller.
#   sign-pack.ps1 -Zip <Pi-publish.zip> -Sha256 <hex> -Version <YYYY.MMDD.HHMM.0> -Publisher <subject>
#     -FeedUri <.../Pi.appinstaller> -BundleUri <.../files/Pi_<version>.msixbundle> -Out <folder>
#     (-Thumbprint <SHA-1> | -Metadata <metadata.json> -Dlib <Azure.CodeSigning.Dlib.dll>)
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string]$Zip,
  [Parameter(Mandatory)] [string]$Sha256,
  [Parameter(Mandatory)] [string]$Version,
  [Parameter(Mandatory)] [string]$Publisher,
  [Parameter(Mandatory)] [string]$FeedUri,
  [Parameter(Mandatory)] [string]$BundleUri,
  [Parameter(Mandatory)] [string]$Out,
  [Parameter(Mandatory, ParameterSetName = 'Store')] [string]$Thumbprint,
  [Parameter(Mandatory, ParameterSetName = 'ArtifactSigning')] [string]$Metadata,
  [Parameter(Mandatory, ParameterSetName = 'ArtifactSigning')] [string]$Dlib
)
$ErrorActionPreference = 'Stop'
$package = Join-Path $PSScriptRoot '..\Package'
$certificate = if ($PSCmdlet.ParameterSetName -eq 'Store') {
  @{ Thumbprint = $Thumbprint }
} else {
  @{ Metadata = $Metadata; Dlib = $Dlib }
}
$publish = Join-Path ([IO.Path]::GetTempPath()) ('pi-publish-' + [guid]::NewGuid().ToString('n'))
& "$PSScriptRoot\publish-zip.ps1" -Unpack $Zip -Sha256 $Sha256 -Destination $publish
$folders = @('win-arm64', 'win-x64') | ForEach-Object { Join-Path $publish $_ }
foreach ($folder in $folders) { & "$package\code.ps1" -Folder $folder }
& "$package\sign.ps1" -Path ($folders | ForEach-Object { Join-Path $_ 'Pi.exe' }) @certificate
& "$package\pack.ps1" -Publish $folders -Version $Version -Publisher $Publisher -Out $Out -FeedUri $FeedUri `
  -BundleUri $BundleUri
& "$package\sign.ps1" -Path (Join-Path $Out "Pi_$Version.msixbundle") @certificate
Remove-Item -Recurse -Force -LiteralPath $publish
