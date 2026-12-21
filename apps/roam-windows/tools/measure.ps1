# Measures a published build of the app inside the VM (tools/vm measure runs it over SSH), as the macOS app is measured
# (ERNDL-1084, "How it is measured"; apps/roam-mac/scripts/measure.swift):
#   measure.ps1 size <dir>                 MB on disk by part: .NET, Windows App SDK, C#/WinRT projection, WebView2 SDK, app
#   measure.ps1 run <exe> <data> <runs> <id>
#                                          in the desktop session: a first launch (its time printed apart), then <runs>
#                                          launches, each its time to the page shown and its settled memory; medians
#                                          and ranges. Stops at the first launch that goes wrong (exit 1), or when the
#                                          file <data>.<id>.stop appears (exit 130: tools/vm measure <id> was
#                                          interrupted; each measure has an id of its own, so no marker is left for
#                                          another)
#   measure.ps1 stop <exe> <data>          ends the app and waits until it and its WebView2 processes are gone (Stop: the
#                                          app ended after 10 s, its WebView2 processes after 15 s; fails after 30 s)
# Time: from the process's start to the app's switch to shown, seen from outside through UI Automation as the macOS
# app's measurement sees its log line: the window's cover (`loading`, PageCoverView) seen, then gone. No hook in the
# page. UI Automation is asked every 20 ms from the launch on, so the time is late by up to that and the call's own
# time. The cover is on screen from XAML's first frame until the page is shown; a launch whose cover UI Automation never
# saw within 15 s of finding the window stops the measurement as missed, rather than waiting for a cover gone.
# Memory: private bytes (what the process committed for itself, which no other process shares), summed over the app's
# process and its WebView2 processes, read once settled: at least 30 s after the page was shown, a browser and a
# renderer among them, and every process within 0.25 MiB of its sample 4 s before (the Mac's rule, on Windows'
# counter).
# Parts are told apart by file name: the names in the .NET runtime pack and in the Windows App SDK packages of the
# NuGet cache. The app is the process of that exe path; its WebView2 processes are those whose user data folder is
# <data> (the measurement's own, given to the app as WEBVIEW2_USER_DATA_FOLDER: a Debug build's are never counted or
# ended).
param(
  [Parameter(Mandatory)] [string]$Command, [Parameter(Mandatory)] [string]$Target, [string]$Data, [int]$Runs = 5,
  [string]$Id = ''
)
$ErrorActionPreference = 'Stop'

function App { @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Target }) }

# The WebView2 processes on <data>, each with its kind: browser, or its --type (renderer, gpu-process, utility...).
function WebView {
  # WebView2 keeps its data in EBWebView under the folder it is given; the browser quotes it, its children not.
  $folder = [regex]::Escape((Join-Path $Data 'EBWebView'))
  $argument = '--user-data-dir=("' + $folder + '"|' + $folder + '(\s|$))'
  @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -match $argument } |
    ForEach-Object {
      $kind = if ($_.CommandLine -match '--type=(\S+)') { $Matches[1] } else { 'browser' }
      [pscustomobject]@{ Id = $_.ProcessId; Kind = $kind; Path = $_.ExecutablePath }
    })
}

# Ends the app and its WebView2 processes: the app closed (its window's close), else ended after 10 s; its WebView2
# processes end with it, else are ended after 15 s; fails after 30 s.
function Stop {
  foreach ($app in App) { [void]$app.CloseMainWindow() }
  $deadline = (Get-Date).AddSeconds(30)
  $kill = (Get-Date).AddSeconds(10)
  $force = (Get-Date).AddSeconds(15)
  while ((@(App).Count -gt 0 -or @(WebView).Count -gt 0) -and (Get-Date) -lt $deadline) {
    if ((Get-Date) -gt $kill) { App | Stop-Process -Force -ErrorAction SilentlyContinue }
    if ((Get-Date) -gt $force) { WebView | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } }
    Start-Sleep -Milliseconds 200
  }
  $left = @(App | ForEach-Object { $_.Id }) + @(WebView | ForEach-Object { $_.Id })
  if ($left.Count -gt 0) { throw "still running after 30 s: $($left -join ', ')" }
  # The profile's files released.
  Start-Sleep 1
}

# Stops the measurement if tools/vm asked for it (it was interrupted).
function CheckStop {
  if (Test-Path "$Data.$Id.stop") {
    Stop
    Write-Output 'measurement stopped: tools/vm was interrupted'
    exit 130
  }
}

# Launches the app on the measurement's data folder; its process.
function Launch {
  $start = New-Object Diagnostics.ProcessStartInfo $Target
  $start.UseShellExecute = $false
  $start.EnvironmentVariables['WEBVIEW2_USER_DATA_FOLDER'] = $Data
  [Diagnostics.Process]::Start($start)
}

# When the app's window showed the page: its cover seen through UI Automation, then gone.
function WaitShown($process) {
  $element = [Windows.Automation.AutomationElement]
  $ofProcess = New-Object Windows.Automation.PropertyCondition $element::ProcessIdProperty, $process.Id
  $cover = New-Object Windows.Automation.PropertyCondition $element::AutomationIdProperty, 'loading'
  $window = $null
  $found = $null
  $seen = $false
  $clock = [Diagnostics.Stopwatch]::StartNew()
  while ($clock.Elapsed.TotalSeconds -lt 60) {
    CheckStop
    if ($process.HasExited) { throw 'the app ended before its page was shown' }
    try {
      if (-not $window) {
        $window = $element::RootElement.FindFirst('Children', $ofProcess)
        if ($window) { $found = $clock.Elapsed.TotalSeconds }
      }
      if ($window -and -not $seen) {
        # The cover comes before the web view, so this search stops at it while it is up.
        $up = $window.FindFirst('Descendants', $cover)
        # From then on only the cover's parent's children are looked at: a search through the web view's own tree
        # would turn on the page's accessibility, which costs memory and time. Seen only with its parent found: a
        # cover gone meanwhile is a look missed.
        $above = if ($up) { [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($up) } else { $null }
        if ($above) {
          $parent = $above
          $seen = $true
        }
        elseif ($clock.Elapsed.TotalSeconds - $found -gt 15) {
          throw 'missed: UI Automation never saw the cover (shown before it could look, or never laid out)'
        }
      } elseif ($seen -and -not $parent.FindFirst('Children', $cover)) {
        return Get-Date
      }
    } catch [Windows.Automation.ElementNotAvailableException], [TimeoutException], [Runtime.InteropServices.COMException] {
      # UI Automation gives up on a busy app (a cold start in a VM without a GPU): ask again.
    }
    Start-Sleep -Milliseconds 20
  }
  throw 'the page was not shown within 60 s'
}

# Each process's private bytes, by id, with its kind; the app's process as kind app.
function Sample($process) {
  $sample = @{}
  $sample[$process.Id] = [pscustomobject]@{ Kind = 'app'; Bytes = (Get-Process -Id $process.Id).PrivateMemorySize64 }
  foreach ($w in WebView) {
    $p = Get-Process -Id $w.Id -ErrorAction SilentlyContinue
    # A process that could not be read makes no sample (as the macOS app's: every process read).
    if (-not $p) { return $null }
    $sample[$w.Id] = [pscustomobject]@{ Kind = $w.Kind; Bytes = $p.PrivateMemorySize64 }
  }
  $sample
}

# The settled sample of the app <process> shown at <shown>: at least 30 s after it, a browser and a renderer in it, and
# every process within 0.25 MiB of its sample 4 s before.
function Settle($process, $shown) {
  $previous = $null
  while (((Get-Date) - $shown).TotalSeconds -le 300) {
    Start-Sleep 4
    CheckStop
    if ($process.HasExited) { throw 'the app ended while its memory settled' }
    $sample = Sample $process
    if ($null -eq $sample) {
      $previous = $null
      continue
    }
    $kinds = @($sample.Values | ForEach-Object { $_.Kind })
    if (-not ($kinds -contains 'browser' -and $kinds -contains 'renderer')) {
      $previous = $null
      continue
    }
    $still = $previous -and $previous.Count -eq $sample.Count -and
      @($sample.Keys | Where-Object { -not $previous.ContainsKey($_) -or
        [Math]::Abs($sample[$_].Bytes - $previous[$_].Bytes) -ge 0.25MB }).Count -eq 0
    if ($still -and ((Get-Date) - $shown).TotalSeconds -ge 30) { return $sample }
    $previous = $sample
  }
  throw 'the memory did not settle within 300 s'
}

function Median($values) {
  $sorted = @($values | Sort-Object)
  $n = $sorted.Count
  if ($n % 2) { $sorted[($n - 1) / 2] } else { ($sorted[$n / 2 - 1] + $sorted[$n / 2]) / 2 }
}

# "median (lowest-highest)" of <values> over <scale>, with <digits> decimals.
function Cell($values, $scale, $digits) {
  $f = "{0:N$digits}"
  $sorted = @($values | Sort-Object)
  ($f -f ((Median $values) / $scale)) + ' (' + ($f -f ($sorted[0] / $scale)) + '-' + ($f -f ($sorted[-1] / $scale)) + ')'
}

switch ($Command) {
  'size' {
    $packages = "$env:USERPROFILE\.nuget\packages"
    $dotnet = @{}
    Get-ChildItem $packages -Directory -Filter 'microsoft.netcore.app.runtime.win-*' | Get-ChildItem -Recurse -File | ForEach-Object { $dotnet[$_.Name] = 1 }
    $appSdk = @{}
    Get-ChildItem $packages -Directory -Filter 'microsoft.windowsappsdk*' | Get-ChildItem -Recurse -File | ForEach-Object { $appSdk[$_.Name] = 1 }
    $root = (Resolve-Path $Target).Path
    $files = Get-ChildItem $root -Recurse -File
    function Part($file) {
      $name = $file.Name
      if ($name -like '*.pdb') { 'debug symbols (.pdb)' }
      elseif ($name -like 'Microsoft.Windows.SDK.NET*' -or $name -like 'WinRT.Runtime*') { 'C#/WinRT projection' }
      elseif ($name -like 'Microsoft.Web.WebView2*' -or $name -like 'WebView2Loader*') { 'WebView2 SDK' }
      elseif ($dotnet.ContainsKey($name)) { '.NET runtime' }
      elseif ($appSdk.ContainsKey($name)) { 'Windows App SDK' }
      else { 'app (exe, page, resources)' }
    }
    $total = ($files | Measure-Object Length -Sum).Sum
    '{0,-28} {1,7:N1} MB {2,4} files' -f 'total', ($total / 1MB), $files.Count
    $files | Group-Object { Part $_ } | Sort-Object { -($_.Group | Measure-Object Length -Sum).Sum } | ForEach-Object {
      '{0,-28} {1,7:N1} MB {2,4} files' -f $_.Name, (($_.Group | Measure-Object Length -Sum).Sum / 1MB), $_.Count
    }
    'largest:'
    $files | Sort-Object Length -Descending | Select-Object -First 8 | ForEach-Object { '  {0,6:N1} MB  {1}' -f ($_.Length / 1MB), $_.Name }
  }
  'run' {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $os = Get-CimInstance Win32_OperatingSystem
    $cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
    'Windows {0} ({1}), {2}, {3:N0} GB; {4} launches after one to warm up' -f $os.Caption, $os.BuildNumber, $cpu,
      ($os.TotalVisibleMemorySize / 1MB), $Runs
    $results = @()
    try {
      foreach ($index in 0..$Runs) {
        CheckStop
        Stop
        $process = Launch
        $shown = WaitShown $process
        $ready = ($shown - $process.StartTime).TotalSeconds
        if ($index -eq 0) {
          $version = (WebView | Where-Object { $_.Kind -eq 'browser' } | Select-Object -First 1).Path
          if ($version) { 'WebView2 {0}' -f (Get-Item $version).VersionInfo.ProductVersion }
          'first launch: shown {0:N2} s' -f $ready
          continue
        }
        $sample = Settle $process $shown
        $kinds = @{}
        foreach ($entry in $sample.Values) { $kinds[$entry.Kind] = $kinds[$entry.Kind] + $entry.Bytes }
        $total = ($sample.Values | Measure-Object Bytes -Sum).Sum
        $results += [pscustomobject]@{ Ready = $ready; Total = $total; Kinds = $kinds }
        $parts = ($kinds.Keys | Sort-Object | ForEach-Object { '{0} {1:N1}' -f $_, ($kinds[$_] / 1MB) }) -join ', '
        'launch {0}: shown {1:N2} s, private {2:N1} MiB ({3}; {4} processes)' -f $index, $ready, ($total / 1MB), $parts,
          $sample.Count
      }
    } finally {
      Stop
    }
    $kindNames = $results | ForEach-Object { $_.Kinds.Keys } | Sort-Object -Unique
    'shown (s): {0}' -f (Cell ($results | ForEach-Object { $_.Ready }) 1 2)
    'private, total (MiB): {0}' -f (Cell ($results | ForEach-Object { $_.Total }) 1MB 1)
    foreach ($kind in $kindNames) {
      '  {0} (MiB): {1}' -f $kind, (Cell ($results | ForEach-Object { [double]$_.Kinds[$kind] }) 1MB 1)
    }
  }
  'stop' { Stop }
  default { throw "unknown command $Command" }
}
