# The VM's lock (tools/vm, LOCK): a file holding its owner's id. A program a `tools/vm` run starts in the desktop
# session (the UI tests, ui-test.ps1; a package's install, install-package.ps1) takes the lock over from the run when
# it starts and releases it when it ends, so the lock is held as long as the program runs, also when the run on the Mac
# was cut off meanwhile; the run's own release (its exit trap, which runs ReleaseLock with this file's functions sent
# along) then finds the lock no longer its own and leaves it. A program that never started leaves the lock with the
# run, which releases it; one that starts after the run released it refuses to run. Every read and change of the owner
# happens under the file's own handle, never shared for writing, so a takeover and a release never interleave (a release
# that read the run's id could otherwise delete the lock the program had just taken over).
# Dot-sourced: . "$PSScriptRoot\lock.ps1"

# Opens the lock file for reading and changing its owner, shared only for deletion (ReleaseLock deletes through its own
# handle); waits while another holds it; null when there is no lock.
function OpenLock([string]$Lock) {
  for ($try = 0; $try -lt 200; $try++) {
    try {
      return [IO.File]::Open($Lock, 'Open', 'ReadWrite', 'Delete')
    } catch [IO.FileNotFoundException] {
      return $null
    } catch [IO.IOException] {
      Start-Sleep -Milliseconds 50
    } catch [UnauthorizedAccessException] {
      # Being deleted (ReleaseLock): gone in a moment.
      Start-Sleep -Milliseconds 50
    }
  }
  throw "the VM's lock ($Lock) stayed open elsewhere"
}

# The owner the open lock names.
function LockOwner([IO.FileStream]$File) {
  $File.Position = 0
  (New-Object IO.StreamReader($File, [Text.Encoding]::UTF8, $true, 1024, $true)).ReadToEnd()
}

# Takes the lock over from the run <RunId> (its owner becomes "<RunId>-started"); exits with 3 when it is not that
# run's (released, or another's).
function TakeLock([string]$Lock, [string]$RunId) {
  $file = OpenLock $Lock
  try {
    if (-not $file -or (LockOwner $file) -ne $RunId) {
      [Console]::Error.WriteLine("the VM's lock ($Lock) is no longer held by ${RunId}: not run")
      exit 3
    }
    $bytes = [Text.Encoding]::UTF8.GetBytes("$RunId-started")
    $file.SetLength(0)
    $file.Write($bytes, 0, $bytes.Length)
  } finally {
    if ($file) { $file.Dispose() }
  }
}

# Releases the lock if <Owner> holds it: the run's own id (its exit trap), or "<RunId>-started" (the program that took
# it over).
function ReleaseLock([string]$Lock, [string]$Owner) {
  $file = OpenLock $Lock
  if (-not $file) { return }
  try {
    # Deleted through this handle: gone once it closes, and nobody opens it in between.
    if ((LockOwner $file) -eq $Owner) { [IO.File]::Delete($Lock) }
  } finally {
    $file.Dispose()
  }
}
