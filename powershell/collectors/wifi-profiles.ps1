<#
.SYNOPSIS
    Read-only Collector: saved Wi-Fi profiles. Prints one JSON array of MigrationItem objects.
.NOTES
    Wi-Fi keys are NEVER read or emitted. This script never asks netsh for key material and never exports
    profile XML. Each profile carries only a secretRef (name, type, sourcePath) so the Secret Bundle step
    can export the key later. Profile names come from the profile list of netsh; the label text is
    localized, so lines of the form "label : name" are parsed. Exit 0 with [] when there is no WLAN
    service or no profile. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    if (-not (Test-CommandAvailable 'netsh')) {
        Write-CollectorWarning 'netsh not found; no Wi-Fi profiles to report.'
        Write-MigrationJson @()
        exit 0
    }
    $r = Invoke-NativeCapture -FilePath 'netsh' -Arguments @('wlan', 'show', 'profiles')
    $names = @()
    foreach ($line in $r.Lines) {
        if ($line -match '^\s+\S.*?\s:\s(.+?)\s*$') { $names += $Matches[1] }
    }
    if ($r.ExitCode -ne 0 -and $names.Count -eq 0) {
        Write-CollectorWarning 'WLAN profiles are not available (no wireless interface or service not running).'
        Write-MigrationJson @()
        exit 0
    }
    $items = @()
    foreach ($n in ($names | Sort-Object -Unique)) {
        $item = ConvertTo-MigrationItem -Kind 'wifi' -Category 'Network' -Name $n -Source 'wlan' -Key $n `
            -Details ([ordered]@{ profileName = $n; keyIncluded = $false })
        $item['secretRef'] = [ordered]@{ name = $n; type = 'wifi-key'; sourcePath = "wlan:profile/$n" }
        $items += $item
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Wi-Fi profiles collector failed: $($_.Exception.Message)"
}
