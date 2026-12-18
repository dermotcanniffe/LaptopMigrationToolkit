<#
.SYNOPSIS
    Read-only Collector: built-in Windows VPN connection profiles (user and all-user).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Pre-shared keys and passwords are not exposed by Get-VpnConnection and are not read. Third-party VPN
    clients are covered by the package and settings Collectors. Exit 0 with [] when none. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    if (-not (Test-CommandAvailable 'Get-VpnConnection')) {
        Write-CollectorWarning 'Get-VpnConnection not available; no VPN profiles to report.'
        Write-MigrationJson @()
        exit 0
    }
    $items = @()
    $seen = @{}
    foreach ($all in @($false, $true)) {
        $scope = if ($all) { 'all-user' } else { 'user' }
        $conns = @()
        try {
            if ($all) { $conns = @(Get-VpnConnection -AllUserConnection -ErrorAction Stop) } else { $conns = @(Get-VpnConnection -ErrorAction Stop) }
        } catch {
            Write-CollectorWarning "Could not list $scope VPN connections: $($_.Exception.Message)"
        }
        foreach ($c in $conns) {
            if ($seen.ContainsKey("$scope|$($c.Name)")) { continue }
            $seen["$scope|$($c.Name)"] = $true
            $items += ConvertTo-MigrationItem -Kind 'vpn' -Category 'Network' -Name $c.Name -Source "vpn-$scope" -Key $c.Name `
                -Details ([ordered]@{
                    scope                = $scope
                    serverAddress        = "$($c.ServerAddress)"
                    tunnelType           = "$($c.TunnelType)"
                    authenticationMethod = @($c.AuthenticationMethod | ForEach-Object { "$_" })
                    encryptionLevel      = "$($c.EncryptionLevel)"
                    splitTunneling       = "$($c.SplitTunneling)"
                    rememberCredential   = "$($c.RememberCredential)"
                })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "VPN profiles collector failed: $($_.Exception.Message)"
}
