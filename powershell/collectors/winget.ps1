<#
.SYNOPSIS
    Read-only Collector: packages managed by winget (sources winget and msstore).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Parses the table printed by 'winget list' using column offsets from the header row.
    Assumes English column headers. Exit 0 with [] when winget is not installed.
    Exit 1 when winget fails or its output cannot be parsed.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

function Get-ColumnValue {
    param([string]$Row, [int]$Start, [int]$End)
    if ($Start -lt 0 -or $Start -ge $Row.Length) { return '' }
    if ($End -lt 0 -or $End -gt $Row.Length) { $End = $Row.Length }
    return $Row.Substring($Start, $End - $Start).Trim()
}

try {
    if (-not (Test-CommandAvailable 'winget')) {
        Write-CollectorWarning 'winget not found; no winget packages to report.'
        Write-MigrationJson @()
        exit 0
    }

    $res = Invoke-NativeCapture -FilePath 'winget' -Arguments @('list', '--accept-source-agreements', '--disable-interactivity')

    # Drop spinner and progress text: keep the last carriage-return segment of each line.
    $lines = @($res.Lines | ForEach-Object {
        $seg = ($_ -split "`r") | Where-Object { $_.Trim() -ne '' } | Select-Object -Last 1
        if ($null -eq $seg) { '' } else { $seg.TrimEnd() }
    })

    $headerIdx = -1
    for ($i = 0; $i -lt $lines.Count - 1; $i++) {
        if ($lines[$i] -match '^Name\s+Id\s+Version' -and $lines[$i + 1] -match '^-{5,}') { $headerIdx = $i; break }
    }

    if ($headerIdx -lt 0) {
        if (($lines -join "`n") -match 'No installed package found') {
            Write-MigrationJson @()
            exit 0
        }
        Stop-Collector "winget list failed or produced unrecognised output (exit code $($res.ExitCode))."
    }

    $header = $lines[$headerIdx]
    $idCol = [regex]::Match($header, '\bId\b').Index
    $verCol = [regex]::Match($header, '\bVersion\b').Index
    $availMatch = [regex]::Match($header, '\bAvailable\b')
    $srcMatch = [regex]::Match($header, '\bSource\b')
    $availCol = if ($availMatch.Success) { $availMatch.Index } else { -1 }
    $srcCol = if ($srcMatch.Success) { $srcMatch.Index } else { -1 }

    # Column ends: the next column to the right, or end of line.
    $verEnd = if ($availCol -ge 0) { $availCol } elseif ($srcCol -ge 0) { $srcCol } else { -1 }
    $availEnd = $srcCol

    $items = @()
    $seenIds = @{}
    for ($i = $headerIdx + 2; $i -lt $lines.Count; $i++) {
        $row = $lines[$i]
        if ($row.Trim() -eq '') { break }   # first blank line ends the main table
        if ($srcCol -lt 0) { continue }     # without a Source column nothing is winget-managed

        $name = Get-ColumnValue $row 0 $idCol
        $id = Get-ColumnValue $row $idCol $verCol
        $ver = (Get-ColumnValue $row $verCol $verEnd) -replace '^[<>~]\s*', ''
        $avail = if ($availCol -ge 0) { Get-ColumnValue $row $availCol $availEnd } else { '' }
        $src = Get-ColumnValue $row $srcCol -1

        if ($id -notmatch '^\S+$' -or $src -notin @('winget', 'msstore')) { continue }

        # winget can list one package id twice (for example two side-by-side installs). Keep the first.
        if ($seenIds.ContainsKey($id.ToLowerInvariant())) {
            Write-CollectorWarning "Duplicate winget id '$id' ($name) skipped."
            continue
        }
        $seenIds[$id.ToLowerInvariant()] = $true
        $items += ConvertTo-MigrationItem -Kind 'package' -Category 'Packages' -Name $name -Source 'winget' -Key $id.ToLowerInvariant() `
            -InstalledVersion $ver -AvailableVersion $avail `
            -Details ([ordered]@{ packageId = $id; wingetSource = $src })
    }

    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "winget collector failed: $($_.Exception.Message)"
}
