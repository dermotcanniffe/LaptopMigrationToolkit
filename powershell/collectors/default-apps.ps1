<#
.SYNOPSIS
    Read-only Collector: default application associations chosen by the user (file extensions and URL protocols).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Reads the ProgId only; the protective hash is not emitted. Windows 11 blocks scripted restore of these
    values, so the Classifier is expected to propose Manual. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
function Get-UserChoiceItems {
    param([string]$Root, [string]$Association, [string]$Source)
    if (-not (Test-Path -LiteralPath $Root)) { return }
    foreach ($k in (Get-ChildItem -LiteralPath $Root | Sort-Object PSChildName)) {
        $uc = Join-Path $k.PSPath 'UserChoice'
        if (-not (Test-Path -LiteralPath $uc)) { continue }
        $p = Get-ItemProperty -LiteralPath $uc
        if (-not $p.PSObject.Properties['ProgId'] -or -not $p.ProgId) { continue }
        ConvertTo-MigrationItem -Kind 'default-app' -Category 'WindowsSettings' -Name $k.PSChildName.ToLowerInvariant() -Source $Source -Key $k.PSChildName `
            -Details ([ordered]@{ association = $Association; progId = "$($p.ProgId)" })
    }
}
try {
    $items = @()
    $items += Get-UserChoiceItems -Root 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\FileExts' -Association 'extension' -Source 'file-association'
    $items += Get-UserChoiceItems -Root 'HKCU:\SOFTWARE\Microsoft\Windows\Shell\Associations\UrlAssociations' -Association 'protocol' -Source 'url-association'
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Default apps collector failed: $($_.Exception.Message)"
}
