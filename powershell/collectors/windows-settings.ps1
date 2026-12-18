<#
.SYNOPSIS
    Read-only Collector: a curated set of Windows settings (theme, Explorer, regional, mouse, keyboard, time zone, power plan).
    Prints one JSON array of MigrationItem objects.
.NOTES
    One item per setting that exists on this machine. Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    $reg = @(
        @{ Group = 'Personalization'; Path = 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Themes\Personalize'; Names = @('AppsUseLightTheme', 'SystemUsesLightTheme', 'EnableTransparency') },
        @{ Group = 'Explorer'; Path = 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced'; Names = @('HideFileExt', 'Hidden', 'ShowSuperHidden', 'TaskbarAl', 'ShowTaskViewButton', 'LaunchTo', 'TaskbarDa') },
        @{ Group = 'Regional'; Path = 'HKCU:\Control Panel\International'; Names = @('LocaleName', 'sShortDate', 'sLongDate', 'sTimeFormat', 'sShortTime', 'iFirstDayOfWeek', 'iMeasure', 'sDecimal', 'sList') },
        @{ Group = 'Mouse'; Path = 'HKCU:\Control Panel\Mouse'; Names = @('MouseSpeed', 'SwapMouseButtons', 'DoubleClickSpeed') },
        @{ Group = 'Desktop'; Path = 'HKCU:\Control Panel\Desktop'; Names = @('Wallpaper') },
        @{ Group = 'FileSystem'; Path = 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem'; Names = @('LongPathsEnabled') }
    )
    $items = @()
    foreach ($r in $reg) {
        if (-not (Test-Path -LiteralPath $r.Path)) { continue }
        $props = Get-ItemProperty -LiteralPath $r.Path -ErrorAction SilentlyContinue
        foreach ($n in $r.Names) {
            if ($null -eq $props -or -not $props.PSObject.Properties[$n]) { continue }
            $v = $props.$n
            $items += ConvertTo-MigrationItem -Kind 'windows-setting' -Category 'WindowsSettings' -Name "$($r.Group): $n" -Source 'registry' -Key "$($r.Path)\$n" `
                -Details ([ordered]@{ group = $r.Group; registryPath = $r.Path; valueName = $n; value = "$v"; valueType = $v.GetType().Name })
        }
    }
    # Keyboard layouts (ordered preload list).
    $kb = 'HKCU:\Keyboard Layout\Preload'
    if (Test-Path -LiteralPath $kb) {
        $p = Get-ItemProperty -LiteralPath $kb
        $layouts = @($p.PSObject.Properties | Where-Object { $_.Name -match '^\d+$' } | Sort-Object { [int]$_.Name } | ForEach-Object { "$($_.Value)" })
        if ($layouts.Count -gt 0) {
            $items += ConvertTo-MigrationItem -Kind 'windows-setting' -Category 'WindowsSettings' -Name 'Keyboard layouts' -Source 'registry' -Key $kb `
                -Details ([ordered]@{ group = 'Keyboard'; registryPath = $kb; value = ($layouts -join ',') })
        }
    }
    # Time zone.
    $tz = Get-TimeZone
    $items += ConvertTo-MigrationItem -Kind 'windows-setting' -Category 'WindowsSettings' -Name 'Time zone' -Source 'timezone' -Key 'timezone' `
        -Details ([ordered]@{ group = 'DateTime'; value = $tz.Id; displayName = $tz.DisplayName })
    # Active power plan (powercfg output is localized, so take the GUID and bracketed name only).
    if (Test-CommandAvailable 'powercfg') {
        $pc = Invoke-NativeCapture -FilePath 'powercfg' -Arguments @('/getactivescheme')
        $text = $pc.Lines -join ' '
        if ($pc.ExitCode -eq 0 -and $text -match '([0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\s*(\((.*)\))?') {
            $items += ConvertTo-MigrationItem -Kind 'windows-setting' -Category 'WindowsSettings' -Name 'Active power plan' -Source 'powercfg' -Key 'activescheme' `
                -Details ([ordered]@{ group = 'Power'; value = $Matches[1]; planName = $Matches[4] })
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Windows settings collector failed: $($_.Exception.Message)"
}
