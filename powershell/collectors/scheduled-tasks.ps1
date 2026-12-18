<#
.SYNOPSIS
    Read-only Collector: user-defined scheduled tasks (tasks under \Microsoft\ are skipped).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Exit 1 on failure.
#>
. (Join-Path $PSScriptRoot '_common.ps1')
try {
    if (-not (Test-CommandAvailable 'Get-ScheduledTask')) { Stop-Collector 'Get-ScheduledTask is not available.' }
    $items = @()
    $tasks = Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' }
    foreach ($t in $tasks) {
        $actions = @($t.Actions | ForEach-Object { ("$($_.Execute) $($_.Arguments)").Trim() })
        $triggers = @($t.Triggers | ForEach-Object { ($_.CimClass.CimClassName -replace '^MSFT_Task', '' -replace 'Trigger$', '') })
        $full = "$($t.TaskPath)$($t.TaskName)"
        $items += ConvertTo-MigrationItem -Kind 'scheduled-task' -Category 'WindowsSettings' -Name $t.TaskName -Source 'task-scheduler' -Key $full `
            -Details ([ordered]@{
                taskPath = $t.TaskPath
                state    = "$($t.State)"
                author   = "$($t.Author)"
                runAs    = "$($t.Principal.UserId)"
                runLevel = "$($t.Principal.RunLevel)"
                actions  = $actions
                triggers = $triggers
            })
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Scheduled tasks collector failed: $($_.Exception.Message)"
}
