<#
.SYNOPSIS
    Read-only Collector: user-installed fonts (per-user fonts, plus machine fonts not published by Microsoft).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    $items = @()
    $winFonts = Join-Path $env:windir 'Fonts'
    $roots = @(
        @{ Path = 'HKCU:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts'; Scope = 'user' },
        @{ Path = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts'; Scope = 'machine' }
    )
    $seen = @{}
    foreach ($r in $roots) {
        if (-not (Test-Path -LiteralPath $r.Path)) { continue }
        $props = Get-ItemProperty -LiteralPath $r.Path
        foreach ($p in $props.PSObject.Properties) {
            if ($p.Name -like 'PS*') { continue }
            $file = "$($p.Value)"
            if (-not [System.IO.Path]::IsPathRooted($file)) { $file = Join-Path $winFonts $file }
            if (-not (Test-Path -LiteralPath $file)) { continue }
            $fi = Get-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
            if (-not $fi) { continue }
            if ($r.Scope -eq 'machine') {
                if ("$($fi.VersionInfo.CompanyName)" -like 'Microsoft*') { continue }
            }
            $key = "$($r.Scope)|$($p.Name)"
            if ($seen.ContainsKey($key)) { continue }
            $seen[$key] = $true
            $items += ConvertTo-MigrationItem -Kind 'font' -Category 'WindowsSettings' -Name $p.Name -Source "fonts-$($r.Scope)" -Key $p.Name `
                -Details ([ordered]@{ scope = $r.Scope; file = $file; fileName = $fi.Name; sizeBytes = $fi.Length; vendor = "$($fi.VersionInfo.CompanyName)" })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Fonts collector failed: $($_.Exception.Message)"
}
