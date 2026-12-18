# Restorer: copy settings, fonts, or folders from the payload. Existing content is backed up first.
# Plan command form: Copy-Item -LiteralPath '<src>' -Destination '<dst>' -Recurse -Force
function Copy-SettingsWithBackup {
    param(
        [Parameter(Mandatory)][string]$Source,
        [Parameter(Mandatory)][string]$Destination,
        [string]$BackupDir
    )
    if (-not (Test-Path -LiteralPath $Source)) { throw "Payload not found: $Source" }
    $backup = Backup-ExistingPath -Path $Destination -BackupDir $BackupDir
    if ($backup) { Write-Output "Backed up existing content to $backup" }
    $parent = Split-Path -Parent $Destination
    if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    Copy-Item -LiteralPath $Source -Destination $Destination -Recurse -Force
}
