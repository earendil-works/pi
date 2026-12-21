# Turns on the OpenSSH server and lets the Mac's key in. Runs as an administrator (or SYSTEM) inside Windows:
# tools/vm setup runs it through `prlctl exec` on Parallels; on QEMU it serves it and you type the line it prints in an
# administrator PowerShell.
# Idempotent.
param([Parameter(Mandatory)] [string]$PublicKey)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

if ((Get-WindowsCapability -Online -Name 'OpenSSH.Server*').State -ne 'Installed') {
  Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' | Out-Null
}
Set-Service sshd -StartupType Automatic
Start-Service sshd
# The capability's rule covers only private networks, and a VM's network is often public (Parallels: measured).
# Any profile, but only from the local subnet: the Mac (Parallels' shared network, QEMU's 10.0.2.2).
if (-not (Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (sshd)' -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 | Out-Null
}
Set-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -Enabled True -Profile Any -RemoteAddress LocalSubnet
# PowerShell as the SSH shell: tools/vm's commands are PowerShell.
New-Item -Path HKLM:\SOFTWARE\OpenSSH -Force | Out-Null
New-ItemProperty -Path HKLM:\SOFTWARE\OpenSSH -Name DefaultShell -Value "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -PropertyType String -Force | Out-Null

# Administrators' keys live in one file that only Administrators and SYSTEM may access, or sshd ignores it.
$keys = "$env:ProgramData\ssh\administrators_authorized_keys"
if (-not (Test-Path $keys) -or -not (Select-String -Path $keys -SimpleMatch $PublicKey -Quiet)) {
  Add-Content -Path $keys -Value $PublicKey -Encoding ascii
}
icacls $keys /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' | Out-Null
'SSH OK'
