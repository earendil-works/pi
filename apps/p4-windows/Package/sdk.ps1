# The Windows SDK's packaging tools (makeappx, makepri, signtool) for pack.ps1 and sign.ps1: those of the
# Microsoft.Windows.SDK.BuildTools package Pi.csproj pins (restored by Pi's build), for this machine's architecture, so
# every machine packs with the same tools, installed Windows SDK or not. Dot-sourced: . "$PSScriptRoot\sdk.ps1"

# The path of the SDK's tool <Name> (makeappx, makepri, signtool).
function SdkTool([string]$Name) {
  $project = [xml](Get-Content -Raw (Join-Path $PSScriptRoot '..\Pi\Pi.csproj'))
  $version = ($project.Project.ItemGroup.PackageReference |
    Where-Object Include -eq 'Microsoft.Windows.SDK.BuildTools').Version
  $packages = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $env:USERPROFILE '.nuget\packages' }
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $bin = Join-Path $packages "microsoft.windows.sdk.buildtools\$version\bin"
  $tool = Get-ChildItem $bin -Directory -ErrorAction SilentlyContinue |
    ForEach-Object { Join-Path $_.FullName "$arch\$Name.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $tool) { throw "no $Name.exe in $bin (Microsoft.Windows.SDK.BuildTools $version): build Pi first" }
  $tool
}
