# Installs the development tools into C:\Tools. tools/vm setup copies this script to C:\Tools and runs it over SSH
# (as the signed-in user, an administrator). Idempotent: rerun to update.
#   C:\Tools\dotnet           .NET SDK for the machine's architecture, on the machine PATH, DOTNET_ROOT
#   C:\Tools\desktop-run.ps1  runs a program in the user's desktop session
#   dotnet-trace              CPU traces of .NET processes (a global tool, %USERPROFILE%\.dotnet\tools)
#   C:\Tools\BuildTools       with -NativeAot: the MSVC Build Tools (C++ for ARM64 and x64), which Native AOT links with
param([string]$DotnetChannel = '10.0', [switch]$NativeAot)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tools = 'C:\Tools'
New-Item -ItemType Directory -Force $tools | Out-Null

$installer = "$tools\dotnet-install.ps1"
Invoke-WebRequest -UseBasicParsing https://dot.net/v1/dotnet-install.ps1 -OutFile $installer
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
& $installer -Channel $DotnetChannel -InstallDir "$tools\dotnet" -Architecture $arch -NoPath

function Add-MachinePath([string]$dir) {
  $path = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  if (-not ($path -split ';' -contains $dir)) { [Environment]::SetEnvironmentVariable('Path', "$path;$dir", 'Machine') }
}
Add-MachinePath "$tools\dotnet"
Add-MachinePath $tools
[Environment]::SetEnvironmentVariable('DOTNET_ROOT', "$tools\dotnet", 'Machine')
[Environment]::SetEnvironmentVariable('DOTNET_CLI_TELEMETRY_OPTOUT', '1', 'Machine')
[Environment]::SetEnvironmentVariable('DOTNET_NOLOGO', '1', 'Machine')

& "$tools\dotnet\dotnet.exe" tool update -g dotnet-trace
if ($LASTEXITCODE) { throw "dotnet-trace was not installed: $LASTEXITCODE" }

if ($NativeAot) {
  $bootstrapper = "$tools\vs_BuildTools.exe"
  Invoke-WebRequest -UseBasicParsing https://aka.ms/vs/17/release/vs_BuildTools.exe -OutFile $bootstrapper
  $process = Start-Process $bootstrapper -Wait -PassThru -ArgumentList '--quiet', '--wait', '--norestart', '--nocache',
    '--installPath', "$tools\BuildTools", '--add', 'Microsoft.VisualStudio.Component.VC.Tools.ARM64',
    '--add', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '--add', 'Microsoft.VisualStudio.Component.Windows11SDK.26100'
  # 3010: installed, a restart pending.
  if ($process.ExitCode -notin 0, 3010) { throw "the Build Tools' installer failed: $($process.ExitCode)" }
}
& "$tools\dotnet\dotnet.exe" --list-sdks
'SETUP OK'
