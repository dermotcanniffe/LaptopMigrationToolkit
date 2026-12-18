<#
.SYNOPSIS
    Read-only Collector: programs that start with Windows (Run keys and Startup folders).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    $items = @()
    $runKeys = @(
        @{ Path = 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'; Scope = 'user' },
        @{ Path = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'; Scope = 'machine' },
        @{ Path = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run'; Scope = 'machine-32bit' }
    )
    foreach ($k in $runKeys) {
        if (-not (Test-Path -LiteralPath $k.Path)) { continue }
        $props = Get-ItemProperty -LiteralPath $k.Path
        foreach ($p in $props.PSObject.Properties) {
            if ($p.Name -like 'PS*') { continue }
            $items += ConvertTo-MigrationItem -Kind 'startup-item' -Category 'WindowsSettings' -Name $p.Name -Source 'startup-registry' -Key "$($k.Path)\$($p.Name)" `
                -Details ([ordered]@{ location = 'registry'; scope = $k.Scope; registryPath = $k.Path; command = "$($p.Value)" })
        }
    }
    $folders = @(
        @{ Path = [Environment]::GetFolderPath('Startup'); Scope = 'user' },
        @{ Path = [Environment]::GetFolderPath('CommonStartup'); Scope = 'machine' }
    )
    foreach ($f in $folders) {
        if (-not $f.Path -or -not (Test-Path -LiteralPath $f.Path)) { continue }
        foreach ($file in (Get-ChildItem -LiteralPath $f.Path -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' })) {
            $target = $null
            if ($file.Extension -eq '.lnk') {
                try {
                    $sh = New-Object -ComObject WScript.Shell
                    $target = $sh.CreateShortcut($file.FullName).TargetPath
                } catch {
                    # Shortcut target unreadable; report the file alone.
                }
            }
            $items += ConvertTo-MigrationItem -Kind 'startup-item' -Category 'WindowsSettings' -Name $file.Name -Source 'startup-folder' -Key $file.FullName `
                -Details ([ordered]@{ location = 'folder'; scope = $f.Scope; path = $file.FullName; target = $target })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Startup items collector failed: $($_.Exception.Message)"
}
