# Restorer: pip packages. Plan command form: pip install <id>[==<version>]
function Install-PipGlobal {
    param([Parameter(Mandatory)][string]$Spec)
    if (-not (Test-CommandAvailable 'pip')) { throw 'pip is not installed. Install Python first.' }
    $name = ($Spec -split '==')[0]
    if ($name -eq $Spec) {
        & pip show $name *> $null
        if ($LASTEXITCODE -eq 0) { Write-Output "Already installed: $name"; return }
    }
    Invoke-Native -FilePath 'pip' -Arguments @('install', $Spec)
}
