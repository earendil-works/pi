# Reading programs (PE files) for pack.ps1, code.ps1, verify.ps1 and contents.ps1.
# Dot-sourced: . "$PSScriptRoot\pe.ps1"

# Whether the file at Path is a program: a PE file, which starts with "MZ".
function IsProgram([string]$Path) {
  $file = [IO.File]::OpenRead($Path)
  try {
    $magic = New-Object byte[] 2
    $file.Read($magic, 0, 2) -eq 2 -and $magic[0] -eq 0x4D -and $magic[1] -eq 0x5A
  } finally {
    $file.Dispose()
  }
}

# The architecture of the program at Path, from its PE header's machine field: x64 or arm64.
function Architecture([string]$Path) {
  $file = [IO.File]::OpenRead($Path)
  try {
    $reader = New-Object IO.BinaryReader $file
    $file.Position = 0x3C
    $file.Position = $reader.ReadInt32() + 4
    $machine = $reader.ReadUInt16()
  } finally {
    $file.Dispose()
  }
  switch ($machine) {
    0x8664 { 'x64' }
    0xAA64 { 'arm64' }
    default { throw "$Path is for neither x64 nor ARM64" }
  }
}
