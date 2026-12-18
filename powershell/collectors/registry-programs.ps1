<#
.SYNOPSIS
    Read-only Collector: programs listed under the Uninstall registry keys
    (HKLM 64-bit, HKLM 32-bit, HKCU). Prints one JSON array of MigrationItem objects.
.NOTES
    Skips system components, updates and entries without a display name.
    The registry has no available-version data, so availableVersion is omitted. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

try {
    $roots = @(
        @{ Path = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'; Scope = 'machine' },
        @{ Path = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'; Scope = 'machine-32bit' },
        @{ Path = 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'; Scope = 'user' }
    )

    $seen = @{}
    $items = @()
    foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root.Path)) { continue }
        foreach ($key in Get-ChildItem -LiteralPath $root.Path -ErrorAction SilentlyContinue) {
            $p = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
            if ($null -eq $p -or [string]::IsNullOrWhiteSpace($p.DisplayName)) { continue }
            if ($p.SystemComponent -eq 1) { continue }
            if ($p.ParentKeyName -or $p.ReleaseType -in @('Update', 'Hotfix', 'Security Update')) { continue }

            $dedupe = ("{0}|{1}" -f $p.DisplayName, $p.DisplayVersion).ToLowerInvariant()
            if ($seen.ContainsKey($dedupe)) { continue }
            $seen[$dedupe] = $true

            $installDate = $null
            if ("$($p.InstallDate)" -match '^(\d{4})(\d{2})(\d{2})$') {
                $installDate = "$($Matches[1])-$($Matches[2])-$($Matches[3])"
            }

            $items += ConvertTo-MigrationItem -Kind 'package' -Category 'Applications' -Name "$($p.DisplayName)" -Source 'registry' -Key $dedupe `
                -InstalledVersion "$($p.DisplayVersion)" `
                -Details ([ordered]@{
                    publisher       = "$($p.Publisher)"
                    installDate     = $installDate
                    installLocation = "$($p.InstallLocation)"
                    uninstallString = "$($p.UninstallString)"
                    registryScope   = $root.Scope
                    registryKey     = $key.PSChildName
                })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Registry programs collector failed: $($_.Exception.Message)"
}
