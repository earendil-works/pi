# Signs the bundle pack.ps1 made: the one packaging step that changes when Earendil Inc.'s certificate exists
# (ERNDL-1327: Artifact Signing through signtool's dlib, with a timestamp). Until then it signs with a certificate in
# the user's store, a self-signed test certificate that only test machines trust (tools/vm package). signtool refuses a
# certificate whose subject is not the bundle's Publisher.
#   sign.ps1 -Bundle <file.msixbundle> -Thumbprint <SHA-1 of a code signing certificate in Cert:\CurrentUser\My>
param(
  [Parameter(Mandatory)] [string]$Bundle,
  [Parameter(Mandatory)] [string]$Thumbprint
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\sdk.ps1"
$output = & (SdkTool signtool) sign /fd SHA256 /s My /sha1 $Thumbprint $Bundle 2>&1
if ($LASTEXITCODE) {
  $output | Write-Host
  throw "signtool failed ($LASTEXITCODE)"
}
