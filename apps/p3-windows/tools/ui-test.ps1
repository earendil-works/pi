# Runs the UI tests in the desktop session for `tools/vm ui-test` (through desktop-run.ps1, with PI_APP set) and then
# releases the VM's lock that run holds, also when the `tools/vm` command that started them was cut off: its own exit
# leaves the lock while this runs (tools/vm, `lock`), since the tests go on driving the Debug build's Pi and the desktop
# settings until they end.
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
