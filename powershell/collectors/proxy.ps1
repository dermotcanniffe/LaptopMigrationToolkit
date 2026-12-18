<#
.SYNOPSIS
    Read-only Collector: WinINET (user) proxy settings and the WinHTTP proxy. Prints one JSON array of MigrationItem objects.
.NOTES
    Credentials embedded in proxy URLs (user:pass@host) are stripped from the output. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
function Remove-UrlCredential {
    param([string]$Text)
    if ([string]::IsNullOrEmpty($Text)) { return $Text }
    return ($Text -replace '(?i)([a-z][a-z0-9+.\-]*://)[^/@\s;]+@', '$1')
}
try {
    $items = @()
    $path = 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Internet Settings'
    if (Test-Path -LiteralPath $path) {
        $p = Get-ItemProperty -LiteralPath $path
        $get = { param($n) if ($p.PSObject.Properties[$n]) { "$($p.$n)" } else { $null } }
        $items += ConvertTo-MigrationItem -Kind 'proxy' -Category 'Network' -Name 'User proxy (WinINET)' -Source 'wininet' -Key 'wininet' `
            -Details ([ordered]@{
                proxyEnabled  = (& $get 'ProxyEnable')
                proxyServer   = Remove-UrlCredential (& $get 'ProxyServer')
                proxyOverride = (& $get 'ProxyOverride')
                autoConfigUrl = Remove-UrlCredential (& $get 'AutoConfigURL')
                autoDetect    = (& $get 'AutoDetect')
            })
    }
    if (Test-CommandAvailable 'netsh') {
        $r = Invoke-NativeCapture -FilePath 'netsh' -Arguments @('winhttp', 'show', 'proxy')
        if ($r.ExitCode -eq 0) {
            $text = Remove-UrlCredential (($r.Lines | Where-Object { $_.Trim() } | ForEach-Object { $_.Trim() }) -join ' | ')
            $items += ConvertTo-MigrationItem -Kind 'proxy' -Category 'Network' -Name 'Machine proxy (WinHTTP)' -Source 'winhttp' -Key 'winhttp' `
                -Details ([ordered]@{ summary = $text })
        } else {
            Write-CollectorWarning 'Could not read the WinHTTP proxy.'
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Proxy collector failed: $($_.Exception.Message)"
}
