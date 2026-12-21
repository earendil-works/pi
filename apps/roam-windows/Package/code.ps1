# Checks the programs in a publish folder or an unpacked package (ERNDL-1327, ERNDL-1710): every file that is a
# program (a PE file: it starts with "MZ"; the .dll, .exe, .winmd and .mui files today) other than the app's own
# Pi.exe at the folder's root is Microsoft's, its Authenticode signature valid on this PC and timestamped, by one of the
# subjects below. So nothing unsigned or of another signer ships, and the release job signs only Pi.exe: Earendil Inc.
# never signs code that is not its own. A new program from a new dependency fails here until it is looked at; its
# signer goes below only when it is a Microsoft one. Prints the number of programs checked.
#   code.ps1 -Folder <folder>
param([Parameter(Mandatory)] [string]$Folder)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\pe.ps1"

# The Windows App SDK's and WebView2's signers, read from a publish of 2026-12-10: Microsoft Corporation (issued by
# Microsoft Code Signing PCA 2011 and 2024) and Microsoft Windows (Windows Production PCA 2023). Issuers rotate; the
# signature's validity on this PC checks the chain.
$microsoft = @(
  'CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US',
  'CN=Microsoft Windows, O=Microsoft Corporation, L=Redmond, S=Washington, C=US'
)

$root = (Resolve-Path -LiteralPath $Folder).ProviderPath.TrimEnd('\')
$app = Join-Path $root 'Pi.exe'
if (-not (Test-Path -LiteralPath $app)) { throw "no Pi.exe in $root" }
$failures = @()
$count = 0
foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -File) {
  if (-not (IsProgram $file.FullName)) { continue }
  $count++
  if ($file.FullName -eq $app) { continue }
  $name = $file.FullName.Substring($root.Length + 1)
  $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
  if ($signature.Status -ne 'Valid') {
    $failures += "${name}: $($signature.Status)"
  } elseif ($microsoft -notcontains $signature.SignerCertificate.Subject) {
    $failures += "${name}: signed by $($signature.SignerCertificate.Subject)"
  } elseif (-not $signature.TimeStamperCertificate) {
    $failures += "${name}: no timestamp"
  }
}
if ($failures) {
  $failures | Write-Host
  throw "$($failures.Count) programs in $root are not Microsoft's, validly signed and timestamped"
}
"$count programs in $root, Pi.exe and $($count - 1) of Microsoft's"
