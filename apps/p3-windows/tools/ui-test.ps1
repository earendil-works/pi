# Runs the UI tests in the desktop session for `tools/vm ui-test` (through desktop-run.ps1, with PI_APP set) and then
# releases the VM's lock, which that command handed to them before it queued them, also when it was cut off since: the
# tests go on driving the Debug build's Pi and the desktop settings until they end.
#   ui-test.ps1 -DotNet <dotnet.exe> -Arguments '<dotnet test arguments>' -Lock <lock file> -LockId <id>
param(
  [Parameter(Mandatory)] [string]$DotNet, [Parameter(Mandatory)] [string]$Arguments,
  [Parameter(Mandatory)] [string]$Lock, [Parameter(Mandatory)] [string]$LockId
)
$code = 1
try {
  $tests = Start-Process -FilePath $DotNet -ArgumentList $Arguments -NoNewWindow -Wait -PassThru
  $code = $tests.ExitCode
} finally {
  if ((Get-Content $Lock -ErrorAction SilentlyContinue) -eq $LockId) { Remove-Item -Force $Lock }
}
exit $code
