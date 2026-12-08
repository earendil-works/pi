# Installs a bundle for `tools/vm package` in the desktop session (through desktop-run.ps1: Add-AppxPackage fails in
# SSH's session 0), with the user's limited token, as the person installs it. A Pi of the package running is ended. An
# installed Earendil.PiDev of the same or a later version is removed first: a rebuild, or a package of HEAD after one of
# edits (whose version is the minute it was made). The app's data stays, as after any uninstall.
#   install-package.ps1 -Bundle <file.msixbundle>
param([Parameter(Mandatory)] [string]$Bundle)
$ErrorActionPreference = 'Stop'
$version = [version]([IO.Path]::GetFileNameWithoutExtension($Bundle) -replace '^Pi_', '')
Get-AppxPackage Earendil.PiDev | Where-Object { [version]$_.Version -ge $version } | Remove-AppxPackage
Add-AppxPackage -Path $Bundle -ForceTargetApplicationShutdown
Get-AppxPackage Earendil.PiDev | ForEach-Object { "installed: $($_.PackageFullName)" }
