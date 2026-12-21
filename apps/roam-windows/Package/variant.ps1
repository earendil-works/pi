# A variant's values (README, "Variants") as variants.conf defines them, for pack.ps1 and verify.ps1.
# Dot-sourced: . "$PSScriptRoot\variant.ps1"

# The values of the variant <Variant> (dev or public): Name (the package's Name), DisplayName, Alias (without .exe),
# Logos (the logos' folder, a full path), File (the bundle's file name before _<version>.msixbundle), DlApp (its app on
# dl.earendil.com) and Channels (its channels there). Throws for a variant variants.conf does not define in full (the
# callers take only dev or public).
function Variant([string]$Variant) {
  $values = @{}
  foreach ($line in Get-Content -LiteralPath (Join-Path $PSScriptRoot 'variants.conf')) {
    if ($line -cmatch "^PI_([A-Z_]+)_$Variant = (.+)$") { $values[$Matches[1]] = $Matches[2] }
  }
  foreach ($key in 'NAME', 'DISPLAY_NAME', 'ALIAS', 'LOGOS', 'FILE', 'DL_APP', 'CHANNELS') {
    if (-not $values[$key]) { throw "variants.conf has no PI_${key}_$Variant" }
  }
  [pscustomobject]@{
    Name = $values.NAME
    DisplayName = $values.DISPLAY_NAME
    Alias = $values.ALIAS
    Logos = Join-Path $PSScriptRoot $values.LOGOS
    File = $values.FILE
    DlApp = $values.DL_APP
    Channels = @(-split $values.CHANNELS)
  }
}
