# A variant's values (README, "Variants") as variants.conf defines them, for pack.ps1, verify.ps1 and tools/vm.
# Dot-sourced: . "$PSScriptRoot\variant.ps1"

# The variants variants.conf defines.
$script:variantNames = @('dev', 'public')

# The values of the variant <Variant> (dev or public): Name (the package's Name), DisplayName, Alias (without .exe),
# Logos (the logos' folder, a full path) and File (the bundle's file name before _<version>.msixbundle). Throws for
# another variant, or one variants.conf does not define in full.
function Variant([string]$Variant) {
  if ($script:variantNames -cnotcontains $Variant) { throw "no variant $Variant (dev or public)" }
  $values = @{}
  foreach ($line in Get-Content -LiteralPath (Join-Path $PSScriptRoot 'variants.conf')) {
    if ($line -cmatch "^PI_([A-Z_]+)_$Variant = (.+)$") { $values[$Matches[1]] = $Matches[2] }
  }
  foreach ($key in 'NAME', 'DISPLAY_NAME', 'ALIAS', 'LOGOS', 'FILE') {
    if (-not $values[$key]) { throw "variants.conf has no PI_${key}_$Variant" }
  }
  [pscustomobject]@{
    Name = $values.NAME
    DisplayName = $values.DISPLAY_NAME
    Alias = $values.ALIAS
    Logos = Join-Path $PSScriptRoot $values.LOGOS
    File = $values.FILE
  }
}

# Every variant's values.
function Variants { $script:variantNames | ForEach-Object { Variant $_ } }
