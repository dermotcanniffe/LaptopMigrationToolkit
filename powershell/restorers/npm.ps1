# Restorer: npm global packages. Plan command form: npm i -g <id>[@<version>]
function Install-NpmGlobal {
    param([Parameter(Mandatory)][string]$Spec)
    if (-not (Test-CommandAvailable 'npm')) { throw 'npm is not installed. Install Node.js first.' }
    $name = if ($Spec.Length -gt 1 -and $Spec.IndexOf('@', 1) -gt 0) { $Spec.Substring(0, $Spec.IndexOf('@', 1)) } else { $Spec }
    $hasVersion = $name -ne $Spec
    if (-not $hasVersion) {
        & npm ls -g --depth=0 $name *> $null
        if ($LASTEXITCODE -eq 0) { Write-Output "Already installed: $name"; return }
    }
    Invoke-Native -FilePath 'npm' -Arguments @('i', '-g', $Spec)
}
