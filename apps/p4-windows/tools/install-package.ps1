# Installs a bundle for `tools/vm package` in the desktop session (through desktop-run.ps1: Add-AppxPackage fails in
# SSH's session 0), with the user's limited token, as the person installs it, holding the VM's lock while it runs
# (lock.ps1). A Pi of the package running is ended. An installed package of the bundle's family (its name and
# signer, read from the bundle) at the same or a later version is removed first: a rebuild, or a package of HEAD after
# one of edits (whose version is the minute it was made). Packages of other signers (a release-signed Earendil.PiDev)
# are left alone. The app's data stays, as after any uninstall.
#   install-package.ps1 -Bundle <file.msixbundle> -Lock <lock file> -RunId <the tools/vm run's lock id>
param(
  [Parameter(Mandatory)] [string]$Bundle,
  [Parameter(Mandatory)] [string]$Lock, [Parameter(Mandatory)] [string]$RunId
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lock.ps1"
TakeLock $Lock $RunId
try {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($Bundle)
  try {
    $reader = New-Object IO.StreamReader ($zip.GetEntry('AppxMetadata/AppxBundleManifest.xml').Open())
    $identity = ([xml]$reader.ReadToEnd()).Bundle.Identity
    $reader.Dispose()
  } finally {
    $zip.Dispose()
  }
  Get-AppxPackage -Name $identity.Name -Publisher $identity.Publisher |
    Where-Object { [version]$_.Version -ge [version]$identity.Version } | Remove-AppxPackage
  Add-AppxPackage -Path $Bundle -ForceTargetApplicationShutdown
  Get-AppxPackage -Name $identity.Name -Publisher $identity.Publisher |
    ForEach-Object { "installed: $($_.PackageFullName)" }
} finally {
  ReleaseLock $Lock "$RunId-started"
}
