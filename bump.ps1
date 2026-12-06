# Run after changing any file, before pushing:  ./bump.ps1
# Stamps a new version so every phone picks up the update by itself.
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$enc = New-Object System.Text.UTF8Encoding $false
foreach ($pair in @(
  @('js/version.js', "APP_VERSION = '[^']*'", "APP_VERSION = '$stamp'"),
  @('sw.js', "VERSION = 'sweetnest-[^']*'", "VERSION = 'sweetnest-$stamp'")
)) {
  $path = Join-Path $PSScriptRoot $pair[0]
  $text = [IO.File]::ReadAllText($path) -replace $pair[1], $pair[2]
  [IO.File]::WriteAllText($path, $text, $enc)
}
Write-Output "Sweet Nest version $stamp"
