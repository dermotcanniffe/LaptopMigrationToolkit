<#
.SYNOPSIS
    Read-only Collector: physical network adapter settings (IP mode, static addresses, DNS servers).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Virtual adapters (VPN, Hyper-V, WSL) are skipped. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    if (-not (Test-CommandAvailable 'Get-NetAdapter')) { Stop-Collector 'Get-NetAdapter is not available.' }
    $items = @()
    foreach ($a in (Get-NetAdapter -Physical | Sort-Object Name)) {
        $dhcp = $null
        $ips = @()
        $ipif = Get-NetIPInterface -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
        if ($ipif) { $dhcp = "$($ipif.Dhcp)" }
        if ($dhcp -eq 'Disabled') {
            $ips = @(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { "$($_.IPAddress)/$($_.PrefixLength)" })
        }
        $dns = @(Get-DnsClientServerAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ })
        $items += ConvertTo-MigrationItem -Kind 'network-adapter' -Category 'Network' -Name $a.Name -Source 'netadapter' -Key $a.Name `
            -Details ([ordered]@{
                description = "$($a.InterfaceDescription)"
                mediaType   = "$($a.PhysicalMediaType)"
                status      = "$($a.Status)"
                ipv4Dhcp    = $dhcp
                staticIPv4  = $ips
                dnsServers  = $dns
            })
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Network adapters collector failed: $($_.Exception.Message)"
}
