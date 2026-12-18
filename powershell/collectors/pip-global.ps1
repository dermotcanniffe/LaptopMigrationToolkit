<#
.SYNOPSIS
    Read-only Collector: globally installed pip packages. Prints one JSON array of MigrationItem objects.
.NOTES
    Uses 'python -m pip' (falling back to 'py -m pip'). Available versions come from
    'pip list --outdated' and are best effort. Exit 0 with [] when no Python is installed.
    Exit 1 when pip fails.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

try {
    $launcher = $null
    foreach ($candidate in @('python', 'py')) {
        if (Test-CommandAvailable $candidate) {
            # Skip the Microsoft Store stub, which exits non-zero when Python is absent.
            $probe = Invoke-NativeCapture -FilePath $candidate -Arguments @('-m', 'pip', '--version')
            if ($probe.ExitCode -eq 0) { $launcher = $candidate; break }
        }
    }
    if (-not $launcher) {
        Write-CollectorWarning 'No working python with pip found; no pip packages to report.'
        Write-MigrationJson @()
        exit 0
    }

    $base = @('-m', 'pip', 'list', '--format=json', '--disable-pip-version-check')
    $res = Invoke-NativeCapture -FilePath $launcher -Arguments $base
    if ($res.ExitCode -ne 0) { Stop-Collector "pip list failed with exit code $($res.ExitCode)." }
    try { $pkgs = @(($res.Lines -join "`n") | ConvertFrom-Json | ForEach-Object { $_ }) } catch { Stop-Collector 'pip list output is not valid JSON.' }

    $latest = @{}
    try {
        $out = Invoke-NativeCapture -FilePath $launcher -Arguments ($base + '--outdated')
        if ($out.ExitCode -ne 0) { Write-CollectorWarning "pip list --outdated exited with code $($out.ExitCode); available versions omitted." }
        elseif ($out.Lines.Count -gt 0) {
            foreach ($o in @(($out.Lines -join "`n") | ConvertFrom-Json | ForEach-Object { $_ })) { $latest[$o.name.ToLowerInvariant()] = "$($o.latest_version)" }
        }
    } catch {
        Write-CollectorWarning "Could not read available versions: $($_.Exception.Message)"
    }

    $items = foreach ($p in $pkgs) {
        if (-not $p.name) { continue }
        ConvertTo-MigrationItem -Kind 'package' -Category 'Packages' -Name $p.name -Source 'pip-global' -Key $p.name.ToLowerInvariant() `
            -InstalledVersion "$($p.version)" -AvailableVersion $latest[$p.name.ToLowerInvariant()] `
            -Details ([ordered]@{ packageId = $p.name; requires = 'python' })
    }
    Write-MigrationJson @($items)
    exit 0
} catch {
    Stop-Collector "pip global collector failed: $($_.Exception.Message)"
}
