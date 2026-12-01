# Measures a build of the app inside the VM (tools/vm measure runs it over SSH).
#   measure.ps1 size <dir>              MB on disk by part: .NET, Windows App SDK, C#/WinRT projection, WebView2 SDK, app
#   measure.ps1 start <exe path> <data>   the running app's start time, Unix ms (compared with the page's timeOrigin)
#   measure.ps1 memory <exe path> <data>  private and working set of the app and of its WebView2 processes
#   measure.ps1 stop <exe path> <data>    ends the app and waits until it and its WebView2 processes are gone (they end
#                                         with it; ended after 15 s; fails after 30 s)
# Parts are told apart by file name: the names in the .NET runtime pack and in the Windows App SDK packages of the
# NuGet cache. The app is the process of that exe path; its WebView2 processes are those whose user data folder is
# <data> (the measurement's own, given to the app as WEBVIEW2_USER_DATA_FOLDER: a Debug build's are never counted or
# ended).
param([Parameter(Mandatory)] [string]$Command, [Parameter(Mandatory)] [string]$Target, [string]$Data)
$ErrorActionPreference = 'Stop'

function App { @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Target }) }

function WebView {
  # WebView2 keeps its data in EBWebView under the folder it is given; the browser quotes it, its children not.
  $folder = [regex]::Escape((Join-Path $Data 'EBWebView'))
  $argument = '--user-data-dir=("' + $folder + '"|' + $folder + '(\s|$))'
  @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -match $argument })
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
  'start' {
    $process = @(App)
    if ($process.Count -ne 1) { throw "$($process.Count) processes of $Target" }
    $process = $process[0]
    [DateTimeOffset]::new($process.StartTime).ToUnixTimeMilliseconds()
  }
  'memory' {
    $process = @(App)
    if ($process.Count -ne 1) { throw "$($process.Count) processes of $Target" }
    $process = $process[0]
    $name = Split-Path -Leaf $Target
    '{0}: private {1:N0} MB, working set {2:N0} MB' -f $name, ($process.PrivateMemorySize64 / 1MB), ($process.WorkingSet64 / 1MB)
    $webView = @(WebView)
    $private = 0; $working = 0
    foreach ($w in $webView) {
      $p = Get-Process -Id $w.ProcessId -ErrorAction SilentlyContinue
      if (-not $p) { continue }
      $private += $p.PrivateMemorySize64; $working += $p.WorkingSet64
    }
    'WebView2: {0} processes, private {1:N0} MB, working set {2:N0} MB' -f @($webView).Count, ($private / 1MB), ($working / 1MB)
    'app + WebView2 private: {0:N0} MB' -f (($process.PrivateMemorySize64 + $private) / 1MB)
  }
  'stop' {
    # Ended, not closed: this runs in SSH's session, which cannot reach the app's window on the desktop.
    App | Stop-Process -Force -ErrorAction SilentlyContinue
    # WebView2 ends its processes once the app is gone; ones still there after 15 s are ended.
    $deadline = (Get-Date).AddSeconds(30)
    $force = (Get-Date).AddSeconds(15)
    while ((@(App).Count -gt 0 -or @(WebView).Count -gt 0) -and (Get-Date) -lt $deadline) {
      if ((Get-Date) -gt $force) { WebView | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
      Start-Sleep -Milliseconds 200
    }
    $left = @(App | ForEach-Object { $_.Id }) + @(WebView | ForEach-Object { $_.ProcessId })
    if ($left.Count -gt 0) { throw "still running after 30 s: $($left -join ', ')" }
    # The profile's files released.
    Start-Sleep 1
  }
  default { throw "unknown command $Command" }
}
