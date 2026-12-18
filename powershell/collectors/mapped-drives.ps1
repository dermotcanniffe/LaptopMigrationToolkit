<#
.SYNOPSIS
    Read-only Collector: persistent mapped network drives (HKCU:\Network). Prints one JSON array of MigrationItem objects.
.NOTES
    Credentials are not stored in this key and are not read. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    $items = @()
    $root = 'HKCU:\Network'
    if (Test-Path -LiteralPath $root) {
        foreach ($k in (Get-ChildItem -LiteralPath $root | Sort-Object PSChildName)) {
            $p = Get-ItemProperty -LiteralPath $k.PSPath
            $letter = $k.PSChildName.ToUpperInvariant()
            $remote = if ($p.PSObject.Properties['RemotePath']) { "$($p.RemotePath)" } else { '' }
            $user = if ($p.PSObject.Properties['UserName'] -and "$($p.UserName)" -ne '0') { "$($p.UserName)" } else { '' }
            $items += ConvertTo-MigrationItem -Kind 'mapped-drive' -Category 'WindowsSettings' -Name "${letter}:" -Source 'registry' -Key $letter `
                -Details ([ordered]@{ driveLetter = $letter; remotePath = $remote; userName = $user })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Mapped drives collector failed: $($_.Exception.Message)"
}
