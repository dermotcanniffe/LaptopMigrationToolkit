<#
.SYNOPSIS
    Read-only Collector: Chocolatey packages. Prints one JSON array of MigrationItem objects.
.NOTES
    Exit 0 with [] when Chocolatey is not installed. Exit 1 when choco fails.
    Available versions come from 'choco outdated' and are best effort.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

try {
    if (-not (Test-CommandAvailable 'choco')) {
        Write-CollectorWarning 'choco not found; no Chocolatey packages to report.'
        Write-MigrationJson @()
        exit 0
    }

    $list = Invoke-NativeCapture -FilePath 'choco' -Arguments @('list', '--local-only', '--limit-output', '--no-color')
    if ($list.ExitCode -ne 0) { Stop-Collector "choco list failed with exit code $($list.ExitCode)." }

    $available = @{}
    try {
        $outdated = Invoke-NativeCapture -FilePath 'choco' -Arguments @('outdated', '--limit-output', '--no-color')
        foreach ($line in $outdated.Lines) {
            $p = $line.Split('|')
            if ($p.Count -ge 3 -and $p[0]) { $available[$p[0].ToLowerInvariant()] = $p[2] }
        }
    } catch {
        Write-CollectorWarning "Could not read available versions: $($_.Exception.Message)"
    }

    $items = foreach ($line in $list.Lines) {
        $p = $line.Split('|')
        if ($p.Count -lt 2 -or -not $p[0]) { continue }
        $name = $p[0]
        ConvertTo-MigrationItem -Kind 'package' -Category 'Packages' -Name $name -Source 'chocolatey' -Key $name.ToLowerInvariant() `
            -InstalledVersion $p[1] -AvailableVersion $available[$name.ToLowerInvariant()] `
            -Details ([ordered]@{ packageId = $name })
    }
    Write-MigrationJson @($items)
    exit 0
} catch {
    Stop-Collector "Chocolatey collector failed: $($_.Exception.Message)"
}
