# Restorer: unpack one Secret from the decrypted Secret Bundle payload.
# Node decrypts the bundle (openBundle) and writes the entries as a JSON array
# [{ name, type, sourcePath, value }] to a temporary file, then passes its path in -PayloadPath
# or the LMT_SECRET_PAYLOAD environment variable. Node deletes the file after the run.
# Plan command form: Restore-Secret -Name '<n>' -Type '<t>' -Destination '<path>' # from Secret Bundle
# Secret values are never written to output.
function Restore-Secret {
    param(
        [Parameter(Mandatory)][string]$Name,
        [string]$Type = 'unknown',
        [Parameter(Mandatory)][string]$Destination,
        [string]$PayloadPath,
        [string]$BackupDir
    )
    if (-not $PayloadPath) { $PayloadPath = $env:LMT_SECRET_PAYLOAD }
    if (-not $PayloadPath -or -not (Test-Path -LiteralPath $PayloadPath)) {
        throw 'No decrypted Secret Bundle payload was provided.'
    }
    if ([string]::IsNullOrWhiteSpace($Destination)) { throw "No destination for secret '$Name'." }
    $entries = @(Get-Content -LiteralPath $PayloadPath -Raw -Encoding UTF8 | ConvertFrom-Json)
    $entry = $entries | Where-Object { $_.name -eq $Name -and ($_.type -eq $Type -or $Type -eq 'unknown') } | Select-Object -First 1
    if (-not $entry) { throw "Secret '$Name' ($Type) is not in the bundle." }
    $backup = Backup-ExistingPath -Path $Destination -BackupDir $BackupDir
    if ($backup) { Write-Output "Backed up existing file to $backup" }
    $parent = Split-Path -Parent $Destination
    if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    [System.IO.File]::WriteAllText($Destination, [string]$entry.value, [System.Text.UTF8Encoding]::new($false))
    # Restrict to the current user (matters for SSH private keys).
    try {
        $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
        & icacls.exe $Destination /inheritance:r /grant:r "${me}:(F)" *> $null
    } catch {
        Write-Output 'Could not restrict file permissions.'
    }
    Write-Output "Restored secret '$Name' to $Destination"
}
