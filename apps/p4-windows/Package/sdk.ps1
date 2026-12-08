# The Windows SDK's packaging tools (makeappx, makepri, signtool) for pack.ps1 and sign.ps1: those of the
# Microsoft.Windows.SDK.BuildTools package Pi.csproj pins, where Pi's last restore put it (its project.assets.json: the
# package folder and the version restored, whatever NUGET_PACKAGES or a NuGet.config chose), for this machine's
# architecture, so every machine packs with the same tools, installed Windows SDK or not.
# Dot-sourced: . "$PSScriptRoot\sdk.ps1"

# The path of the SDK's tool <Name> (makeappx, makepri, signtool).
function SdkTool([string]$Name) {
  $assets = Join-Path $PSScriptRoot '..\Pi\obj\project.assets.json'
  if (-not (Test-Path -LiteralPath $assets)) { throw "no ${assets}: build Pi first" }
  $restore = Get-Content -Raw -LiteralPath $assets | ConvertFrom-Json
  $library = $restore.libraries.PSObject.Properties |
    Where-Object { $_.Name -like 'Microsoft.Windows.SDK.BuildTools/*' } | Select-Object -First 1
  if (-not $library) { throw "Pi's restore has no Microsoft.Windows.SDK.BuildTools: build Pi first" }
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  foreach ($folder in $restore.packageFolders.PSObject.Properties.Name) {
    $bin = Join-Path (Join-Path $folder $library.Value.path) 'bin'
    $tool = Get-ChildItem -LiteralPath $bin -Directory -ErrorAction SilentlyContinue |
      ForEach-Object { Join-Path $_.FullName "$arch\$Name.exe" } | Where-Object { Test-Path -LiteralPath $_ } |
      Select-Object -First 1
    if ($tool) { return $tool }
  }
  throw "no $Name.exe for $arch in $($library.Name)"
}

# Runs an SDK tool; its output (makeappx lists every file it packs) is shown only when it fails, stderr included. Native
# stderr is collected as text with errors not stopping: under Windows PowerShell 5.1, `2>&1` with 'Stop' throws at the
# tool's first stderr line, before its exit code and the rest of its message.
function RunSdkTool([string]$Name, [string[]]$Arguments) {
  $tool = SdkTool $Name
  $ErrorActionPreference = 'Continue'
  $output = & $tool @Arguments 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code) {
    $output | Write-Host
    throw "$Name failed ($code)"
  }
}
