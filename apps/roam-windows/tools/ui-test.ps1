# Runs UI tests in the desktop session for `tools/vm ui-test` and `package-test` (through desktop-run.ps1, which sets
# PI_APP, or PI_BUNDLE and PI_FEED, for them), holding the VM's lock while they run (lock.ps1): they go on driving the
# Debug build's Pi, an installed package and the desktop settings until they end. The tests' filter comes in
# PI_TEST_FILTER_BASE64 (UTF-8, Base64): as data, never as PowerShell source, and as one argument to dotnet whatever
# it holds.
#   ui-test.ps1 -DotNet <dotnet.exe> -Platform <ARM64|x64> -Lock <lock file> -RunId <the tools/vm run's lock id>
param(
  [Parameter(Mandatory)] [string]$DotNet, [Parameter(Mandatory)] [string]$Platform,
  [Parameter(Mandatory)] [string]$Lock, [Parameter(Mandatory)] [string]$RunId
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\lock.ps1"
TakeLock $Lock $RunId
$code = 1
try {
  $filter = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:PI_TEST_FILTER_BASE64))
  & $DotNet test Pi.UITests\Pi.UITests.csproj --no-build "-p:Platform=$Platform" -v:minimal -nologo `
    --logger 'console;verbosity=normal' --filter $filter
  $code = $LASTEXITCODE
} finally {
  ReleaseLock $Lock "$RunId-started"
}
exit $code
