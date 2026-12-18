<#
.SYNOPSIS
    Read-only Collector: installed VS Code extensions. Prints one JSON array of MigrationItem objects.
.NOTES
    Uses 'code --list-extensions --show-versions'. The Marketplace is not queried, so
    availableVersion is omitted. Exit 0 with [] when the 'code' command is not on PATH.
    Exit 1 when the command fails.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

try {
    if (-not (Test-CommandAvailable 'code')) {
        Write-CollectorWarning "'code' not found on PATH; no VS Code extensions to report."
        Write-MigrationJson @()
        exit 0
    }

    $res = Invoke-NativeCapture -FilePath 'code' -Arguments @('--list-extensions', '--show-versions')
    if ($res.ExitCode -ne 0) { Stop-Collector "code --list-extensions failed with exit code $($res.ExitCode)." }

    $items = foreach ($line in $res.Lines) {
        $text = $line.Trim()
        if ($text -notmatch '^(?<id>[^@\s]+)@(?<ver>\S+)$') { continue }
        $id = $Matches['id']
        ConvertTo-MigrationItem -Kind 'package' -Category 'DeveloperEnvironment' -Name $id -Source 'vscode-extension' -Key $id.ToLowerInvariant() `
            -InstalledVersion $Matches['ver'] `
            -Details ([ordered]@{ extensionId = $id; publisher = $id.Split('.')[0]; requires = 'vscode' })
    }
    Write-MigrationJson @($items)
    exit 0
} catch {
    Stop-Collector "VS Code extensions collector failed: $($_.Exception.Message)"
}
