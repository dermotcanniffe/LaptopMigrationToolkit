# Restorer: VS Code extensions. Plan command form: code --install-extension <id>[@<version>]
function Install-VSCodeExtension {
    param([Parameter(Mandatory)][string]$Spec)
    if (-not (Test-CommandAvailable 'code')) { throw 'The "code" command is not on PATH. Install VS Code first.' }
    $id = ($Spec -split '@')[0]
    if ($id -eq $Spec) {
        $installed = & code --list-extensions 2>$null
        if ($installed -contains $id) { Write-Output "Already installed: $id"; return }
    }
    Invoke-Native -FilePath 'code' -Arguments @('--install-extension', $Spec)
}
