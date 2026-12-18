<#
.SYNOPSIS
    Read-only Collector: custom entries in the hosts file (default localhost lines are skipped).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Exit 0 with [] when the file is missing. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    $path = Join-Path $env:windir 'System32\drivers\etc\hosts'
    $items = @()
    if (Test-Path -LiteralPath $path) {
        $seen = @{}
        foreach ($raw in (Get-Content -LiteralPath $path -ErrorAction Stop)) {
            $comment = $null
            $line = $raw
            $i = $line.IndexOf('#')
            if ($i -ge 0) { $comment = $line.Substring($i + 1).Trim(); $line = $line.Substring(0, $i) }
            $line = $line.Trim()
            if (-not $line) { continue }
            $parts = @($line -split '\s+')
            if ($parts.Count -lt 2) { continue }
            $ip = $parts[0]
            $hostnames = @($parts[1..($parts.Count - 1)])
            if (($ip -eq '127.0.0.1' -or $ip -eq '::1') -and $hostnames.Count -eq 1 -and $hostnames[0] -eq 'localhost') { continue }
            $key = "$ip $($hostnames -join ' ')".ToLowerInvariant()
            if ($seen.ContainsKey($key)) { continue }
            $seen[$key] = $true
            $items += ConvertTo-MigrationItem -Kind 'hosts-entry' -Category 'Network' -Name ($hostnames -join ' ') -Source 'hosts' -Key $key `
                -Details ([ordered]@{ ip = $ip; hostnames = $hostnames; comment = $comment; file = $path })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Hosts file collector failed: $($_.Exception.Message)"
}
