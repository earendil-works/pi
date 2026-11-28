# Measures a build of the app inside the VM (tools/vm measure runs it over SSH).
#   measure.ps1 size <dir>              MB on disk by part: .NET, Windows App SDK, C#/WinRT projection, WebView2 SDK, app
#   measure.ps1 start <exe name>        the running process's start time, Unix ms (compared with the page's timeOrigin)
#   measure.ps1 memory <exe name>       private and working set of the app and of its WebView2 processes
# Parts are told apart by file name: the names in the .NET runtime pack and in the Windows App SDK packages of the
# NuGet cache. The app's WebView2 processes are those whose command line names its data folder
# (%LocalAppData%\Earendil.Pi.Dev\WebView2).
param([Parameter(Mandatory)] [string]$Command, [Parameter(Mandatory)] [string]$Target)
$ErrorActionPreference = 'Stop'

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
    $process = Get-Process ([IO.Path]::GetFileNameWithoutExtension($Target))
    [DateTimeOffset]::new($process.StartTime).ToUnixTimeMilliseconds()
  }
  'memory' {
    $process = Get-Process ([IO.Path]::GetFileNameWithoutExtension($Target))
    '{0}: private {1:N0} MB, working set {2:N0} MB' -f $Target, ($process.PrivateMemorySize64 / 1MB), ($process.WorkingSet64 / 1MB)
    $webView = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*\Earendil.Pi.Dev\WebView2*' }
    $private = 0; $working = 0
    foreach ($w in $webView) {
      $p = Get-Process -Id $w.ProcessId -ErrorAction SilentlyContinue
      if (-not $p) { continue }
      $private += $p.PrivateMemorySize64; $working += $p.WorkingSet64
    }
    'WebView2: {0} processes, private {1:N0} MB, working set {2:N0} MB' -f @($webView).Count, ($private / 1MB), ($working / 1MB)
    'app + WebView2 private: {0:N0} MB' -f (($process.PrivateMemorySize64 + $private) / 1MB)
  }
  default { throw "unknown command $Command" }
}
