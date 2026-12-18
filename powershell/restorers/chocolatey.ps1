# Restorer: Chocolatey packages. Plan command form: choco install <id> -y [--version <v>]
function Install-ChocoPackage {
    param([Parameter(Mandatory)][string]$Id, [string]$Version)
    if (-not (Test-CommandAvailable 'choco')) { throw 'Chocolatey is not installed. Run bootstrap/Bootstrap.ps1 first.' }
    $listed = & choco list --local-only --exact --limit-output $Id 2>$null
    if ($listed -and (-not $Version -or $listed -match [regex]::Escape("|$Version"))) {
        Write-Output "Already installed: $Id"
        return
    }
    $cmdArgs = @('install', $Id, '-y')
    if ($Version) { $cmdArgs += @('--version', $Version) }
    Invoke-Native -FilePath 'choco' -Arguments $cmdArgs
}
