<#
.SYNOPSIS
    Read-only Collector: Microsoft Store (Appx) apps installed for the current user.
    Prints one JSON array of MigrationItem objects.
.NOTES
    Only packages signed by the Store are listed; frameworks, resource packages and
    system apps are excluded. The Store does not expose available versions offline,
    so availableVersion is omitted. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

try {
    $packages = Get-AppxPackage |
        Where-Object { -not $_.IsFramework -and -not $_.IsResourcePackage -and "$($_.SignatureKind)" -eq 'Store' }

    $items = foreach ($p in $packages) {
        ConvertTo-MigrationItem -Kind 'package' -Category 'Applications' -Name $p.Name -Source 'msstore-appx' -Key $p.PackageFamilyName.ToLowerInvariant() `
            -InstalledVersion "$($p.Version)" `
            -Details ([ordered]@{
                packageFamilyName = $p.PackageFamilyName
                publisher         = $p.Publisher
                architecture      = "$($p.Architecture)"
            })
    }
    Write-MigrationJson @($items)
    exit 0
} catch {
    Stop-Collector "Store apps collector failed: $($_.Exception.Message)"
}
