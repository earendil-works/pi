# Writes a channel's App Installer file (ERNDL-1387) for a signed bundle, published after it: the bundle's identity
# (Name, Publisher, Version), read from the bundle's own manifest, so the file names exactly what was signed, at the
# address it is published at; the file's own address, where Windows and the app look for the next one; the file's
# Version the bundle's. Where the files are published is the publishing step's (pkg.earendil.com, not built yet).
#   appinstaller.ps1 -Bundle <file.msixbundle> -BundleUri <https://...> -FeedUri <https://.../Pi.appinstaller>
#     -Out <file>
param(
  [Parameter(Mandatory)] [string]$Bundle,
  [Parameter(Mandatory)] [string]$BundleUri,
  [Parameter(Mandatory)] [string]$FeedUri,
  [Parameter(Mandatory)] [string]$Out
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path $Bundle))
try {
  $reader = New-Object IO.StreamReader ($zip.GetEntry('AppxMetadata/AppxBundleManifest.xml').Open())
  $identity = ([xml]$reader.ReadToEnd()).Bundle.Identity
  $reader.Dispose()
} finally {
  $zip.Dispose()
}
$file = [xml](Get-Content -Raw (Join-Path $PSScriptRoot 'Pi.appinstaller'))
$file.AppInstaller.Uri = $FeedUri
$file.AppInstaller.Version = $identity.Version
$main = $file.AppInstaller.MainBundle
$main.Name = $identity.Name
$main.Publisher = $identity.Publisher
$main.Version = $identity.Version
$main.Uri = $BundleUri
$file.Save([IO.Path]::GetFullPath($Out))
