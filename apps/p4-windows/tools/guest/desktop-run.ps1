# Runs a program in the signed-in user's desktop session, as the user would start it (limited token).
# SSH commands run in session 0, where windows are invisible and some APIs fail (Add-AppxPackage: 0x80070005), so
# GUI apps, WebView2 and installs go through a one-off scheduled task with an interactive logon instead.
#
#   desktop-run.ps1 -Exe C:\dev\app.exe [-Arguments '...'] [-WorkingDirectory C:\dev] [-Env 'A=1','B=2']
#       starts it and returns at once (the program keeps running after the task ends)
#   desktop-run.ps1 -Exe ... -Wait [-TimeoutSec 600]
#       waits for it to exit, prints its stdout and stderr, and exits with its exit code
param(
  [Parameter(Mandatory)] [string]$Exe,
  [string]$Arguments = '',
  [string]$WorkingDirectory = '',
  [string[]]$Env = @(),
  [switch]$Wait,
  [int]$TimeoutSec = 600
)
$ErrorActionPreference = 'Stop'
$dir = 'C:\Users\Public\desktop-run'
New-Item -ItemType Directory -Force $dir | Out-Null
$id = [guid]::NewGuid().ToString('n')
$out = "$dir\$id.out"
$err = "$dir\$id.err"
$done = "$dir\$id.done"
if (-not $WorkingDirectory) { $WorkingDirectory = Split-Path -Parent $Exe }

# Single quotes in PowerShell literals are escaped by doubling them.
function Quote([string]$s) { "'" + $s.Replace("'", "''") + "'" }
$lines = @()
foreach ($pair in $Env) {
  $name, $value = $pair -split '=', 2
  $lines += "[Environment]::SetEnvironmentVariable($(Quote $name), $(Quote $value))"
}
$lines += "Set-Location -LiteralPath $(Quote $WorkingDirectory)"
$argList = if ($Arguments) { " -ArgumentList $(Quote $Arguments)" } else { '' }
if ($Wait) {
  $lines += "`$code = -1; try { `$p = Start-Process -FilePath $(Quote $Exe)$argList -Wait -PassThru -NoNewWindow -RedirectStandardOutput $(Quote $out) -RedirectStandardError $(Quote $err); `$code = `$p.ExitCode } catch { `$_ | Out-File -Append $(Quote $err) } finally { Set-Content $(Quote "$done.tmp") `$code; Move-Item -Force $(Quote "$done.tmp") $(Quote $done) }"
} else {
  $lines += "Start-Process -FilePath $(Quote $Exe)$argList"
}
$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($lines -join "`n"))

$name = "desktop-run-$id"
$action = New-ScheduledTaskAction -Execute powershell.exe -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand $encoded"
$principal = New-ScheduledTaskPrincipal -UserId "$env:COMPUTERNAME\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds ([Math]::Max($TimeoutSec, 60)))
Register-ScheduledTask -TaskName $name -Action $action -Principal $principal -Settings $settings -ErrorAction Stop | Out-Null
try {
  Start-ScheduledTask -TaskName $name
  if ($Wait) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while (-not (Test-Path $done) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
    foreach ($f in $out, $err) { if (Test-Path $f) { Get-Content $f; Remove-Item $f } }
    # The marker is written whole, then renamed into place: once it exists it holds the exit code.
    if (Test-Path $done) { $code = [int](Get-Content $done -Raw).Trim(); Remove-Item $done; exit $code }
    Write-Error "timed out after $TimeoutSec s"
  } else {
    # The task is done once the wrapper has called Start-Process.
    $deadline = (Get-Date).AddSeconds(30)
    do { Start-Sleep -Milliseconds 200 } while ((Get-ScheduledTask -TaskName $name).State -eq 'Running' -and (Get-Date) -lt $deadline)
  }
} finally {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false
}
