<#
.SYNOPSIS
    Read-only Collector: user and machine environment variables. Prints one JSON array of MigrationItem objects.
.NOTES
    Variables whose names match token, key, secret or password are Secrets: only the name is emitted
    (no value), together with a secretRef. Process-scope variables are not reported. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    $secretPattern = '(?i)token|key|secret|password'
    $items = @()
    foreach ($scope in @('User', 'Machine')) {
        $target = [System.EnvironmentVariableTarget]$scope
        $vars = [System.Environment]::GetEnvironmentVariables($target)
        $regPath = if ($scope -eq 'User') { 'HKCU:\Environment' } else { 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment' }
        foreach ($name in ($vars.Keys | Sort-Object)) {
            $name = "$name"
            $details = [ordered]@{ scope = $scope.ToLowerInvariant() }
            $isSecret = $name -match $secretPattern
            if ($isSecret) {
                $details['secretLike'] = $true
            } else {
                $details['value'] = "$($vars[$name])"
            }
            $item = ConvertTo-MigrationItem -Kind 'env-var' -Category 'WindowsSettings' -Name $name -Source "env-$($scope.ToLowerInvariant())" -Key $name -Details $details
            if ($isSecret) {
                $item['secretRef'] = [ordered]@{ name = $name; type = 'env-var'; sourcePath = "$regPath\$name" }
            }
            $items += $item
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Environment variables collector failed: $($_.Exception.Message)"
}
