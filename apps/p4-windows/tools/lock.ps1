# The VM's lock (tools/vm, LOCK) as the programs a `tools/vm` run starts in the desktop session hold it: the UI tests
# (ui-test.ps1) and a package's install (install-package.ps1). Such a program takes the lock over from the run when it
# starts and releases it when it ends, so the lock is held as long as it runs, also when the run on the Mac was cut off
# meanwhile; the run's own release (its exit trap) then finds the lock no longer its own and leaves it. A program that
# never started leaves the lock with the run, which releases it; one that starts after the run released it refuses to
# run. Dot-sourced: . "$PSScriptRoot\lock.ps1"

# Takes the lock over from the run <RunId>; exits with 3 when it is not that run's (released, or another's).
function TakeLock([string]$Lock, [string]$RunId) {
  if ((Get-Content -LiteralPath $Lock -ErrorAction SilentlyContinue) -ne $RunId) {
    [Console]::Error.WriteLine("the VM's lock ($Lock) is no longer held by ${RunId}: not run")
    exit 3
  }
  Set-Content -NoNewline -LiteralPath $Lock -Value "$RunId-started"
}

# Releases the lock taken over from the run <RunId>, as far as it is still this program's.
function ReleaseLock([string]$Lock, [string]$RunId) {
  if ((Get-Content -LiteralPath $Lock -ErrorAction SilentlyContinue) -eq "$RunId-started") {
    Remove-Item -Force -LiteralPath $Lock
  }
}
