# Restorer: Wi-Fi profiles. Plan command form: netsh wlan add profile filename='<xml>' user=all
# Requires elevation (user=all). Profile XML comes from the decrypted payload.
function Import-WifiProfile {
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { throw "Wi-Fi profile not found: $Path" }
    Invoke-Native -FilePath 'netsh' -Arguments @('wlan', 'add', 'profile', "filename=$Path", 'user=all')
}
