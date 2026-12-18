# Restorer: environment variables.
# Plan command form: [Environment]::SetEnvironmentVariable('<name>', '<value>', 'User')
function Set-RestoredEnvironmentVariable {
    param(
        [Parameter(Mandatory)][string]$Name,
        [string]$Value = '',
        [ValidateSet('User', 'Machine')][string]$Scope = 'User'
    )
    $current = [Environment]::GetEnvironmentVariable($Name, $Scope)
    if ($current -ceq $Value) { Write-Output "Already set: $Name"; return }
    [Environment]::SetEnvironmentVariable($Name, $Value, $Scope)
    Write-Output "Set $Scope variable $Name"
}
