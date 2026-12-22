# Signs files with signtool from sdk.ps1, timestamped by Microsoft's service: the app's Pi.exe in each publish folder
# before pack.ps1 packs it, then the bundle pack.ps1 made (ERNDL-1327: the packages inside the bundle need no
# signatures of their own; every other program in them is Microsoft's, code.ps1). One of two ways:
#   sign.ps1 -Path <file>[,<file>...] -Thumbprint <SHA-1 of a code signing certificate in Cert:\CurrentUser\My>
#     a certificate in the user's store: a test certificate that only test machines trust (tools/vm package;
#     pi-roam-windows-release.yml's sign-test job makes a throwaway one in the run, ERNDL-1710).
#   sign.ps1 -Path <file>[,<file>...] -Metadata <metadata.json> -Dlib <Azure.CodeSigning.Dlib.dll>
#     Earendil Inc.'s certificate through Azure Artifact Signing (pi-roam-windows-release.yml's sign job): the
#     signtool plugin of Microsoft.ArtifactSigning.Client for signtool's architecture, the account and profile in
#     metadata.json (Endpoint, CodeSigningAccountName, CertificateProfileName), signed in through Azure (the job's
#     azure/login). Its certificates last 72 hours: the timestamp keeps the signature valid after that.
# signtool refuses to sign a bundle with a certificate whose subject is not the bundle's Publisher.
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string[]]$Path,
  [Parameter(Mandatory, ParameterSetName = 'Store')] [string]$Thumbprint,
  [Parameter(Mandatory, ParameterSetName = 'ArtifactSigning')] [string]$Metadata,
  [Parameter(Mandatory, ParameterSetName = 'ArtifactSigning')] [string]$Dlib
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\sdk.ps1"
$certificate = if ($PSCmdlet.ParameterSetName -eq 'Store') {
  @('/s', 'My', '/sha1', $Thumbprint)
} else {
  @('/dlib', $Dlib, '/dmdf', $Metadata)
}
RunSdkTool signtool (@('sign', '/fd', 'SHA256', '/tr', 'http://timestamp.acs.microsoft.com', '/td', 'SHA256') +
  $certificate + $Path)
