<#
.SYNOPSIS
    Read-only Collector: globally installed npm packages. Prints one JSON array of MigrationItem objects.
.NOTES
    Available versions come from 'npm outdated -g' (latest) and are best effort.
    Exit 0 with [] when npm is not installed. Exit 1 when npm output cannot be read.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

try {
    if (-not (Test-CommandAvailable 'npm')) {
        Write-CollectorWarning 'npm not found; no global npm packages to report.'
        Write-MigrationJson @()
        exit 0
    }

    # 'npm ls' exits non-zero for problems such as extraneous packages, so judge by the JSON.
    $ls = Invoke-NativeCapture -FilePath 'npm' -Arguments @('ls', '-g', '--depth=0', '--json')
    $lsJson = ($ls.Lines -join "`n").Trim()
    if (-not $lsJson) { Stop-Collector "npm ls -g produced no output (exit code $($ls.ExitCode))." }
    try { $tree = $lsJson | ConvertFrom-Json } catch { Stop-Collector "npm ls -g output is not valid JSON." }

    $latest = @{}
    try {
        $od = Invoke-NativeCapture -FilePath 'npm' -Arguments @('outdated', '-g', '--json')   # exits 1 when anything is outdated
        $odJson = ($od.Lines -join "`n").Trim()
        if ($odJson) {
            $odObj = $odJson | ConvertFrom-Json
            foreach ($prop in $odObj.PSObject.Properties) { $latest[$prop.Name] = "$($prop.Value.latest)" }
        }
    } catch {
        Write-CollectorWarning "Could not read available versions: $($_.Exception.Message)"
    }

    $items = @()
    if ($tree.PSObject.Properties['dependencies'] -and $tree.dependencies) {
        foreach ($prop in $tree.dependencies.PSObject.Properties) {
            $name = $prop.Name
            $items += ConvertTo-MigrationItem -Kind 'package' -Category 'Packages' -Name $name -Source 'npm-global' -Key $name.ToLowerInvariant() `
                -InstalledVersion "$($prop.Value.version)" -AvailableVersion $latest[$name] `
                -Details ([ordered]@{ packageId = $name; requires = 'node' })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "npm global collector failed: $($_.Exception.Message)"
}
