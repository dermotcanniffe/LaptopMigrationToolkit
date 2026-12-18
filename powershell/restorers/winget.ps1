# Restorer: winget packages.
# Plan command forms: winget install --id <id> --exact [--version <v>]
#                     winget install --id <id> --source msstore --accept-package-agreements [--version <v>]
#                     winget install --name '<name>' [--version <v>]
function Install-WingetPackage {
    param([string]$Id, [string]$Name, [string]$Source, [string]$Version, [switch]$Exact)
    if (-not (Test-CommandAvailable 'winget')) { throw 'winget is not available on this device.' }
    if (-not $Id -and -not $Name) { throw 'Install-WingetPackage needs -Id or -Name.' }
    $query = @('list', '--accept-source-agreements')
    if ($Id) { $query += @('--id', $Id, '--exact') } else { $query += @('--name', $Name, '--exact') }
    & winget @query *> $null
    if ($LASTEXITCODE -eq 0) {
        Write-Output "Already installed: $(if ($Id) { $Id } else { $Name })"
        return
    }
    $cmdArgs = @('install')
    if ($Id) { $cmdArgs += @('--id', $Id) } else { $cmdArgs += @('--name', $Name) }
    if ($Exact -or $Id) { $cmdArgs += '--exact' }
    if ($Source) { $cmdArgs += @('--source', $Source) }
    if ($Version) { $cmdArgs += @('--version', $Version) }
    $cmdArgs += @('--accept-package-agreements', '--accept-source-agreements')
    Invoke-Native -FilePath 'winget' -Arguments $cmdArgs
}
