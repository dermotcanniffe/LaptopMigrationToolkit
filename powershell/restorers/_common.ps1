# Shared helpers for Restorers. Dot-sourced; not a restorer itself. PowerShell 5.1 compatible.
# Restorers change the machine. They are started only by the Node Restore Engine, never during audit.
$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {
    # No console attached; keep the default encoding.
}

function Test-CommandAvailable {
    param([string]$Name)
    return [bool](Get-Command -Name $Name -ErrorAction SilentlyContinue)
}

function Invoke-Native {
    # Runs an external program, streams its output, and throws on a non-zero exit code.
    param([Parameter(Mandatory)][string]$FilePath, [string[]]$Arguments = @())
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$FilePath $($Arguments -join ' ') failed with exit code $LASTEXITCODE"
    }
}

function Get-BackupTarget {
    # Returns a unique path under $BackupDir for a file or folder about to be overwritten.
    param([Parameter(Mandatory)][string]$Path, [string]$BackupDir)
    if ([string]::IsNullOrWhiteSpace($BackupDir)) {
        $BackupDir = Join-Path ([System.IO.Path]::GetTempPath()) ("lmt-backup-" + (Get-Date -Format 'yyyyMMddTHHmmss'))
    }
    $rel = ($Path -replace '^[A-Za-z]:', '' -replace '^\\+', '' -replace '[:*?"<>|]', '_')
    return (Join-Path $BackupDir $rel)
}

function Backup-ExistingPath {
    # Copies existing content to the backup folder. Returns the backup path, or $null when nothing existed.
    param([Parameter(Mandatory)][string]$Path, [string]$BackupDir)
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $target = Get-BackupTarget -Path $Path -BackupDir $BackupDir
    $parent = Split-Path -Parent $target
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    Copy-Item -LiteralPath $Path -Destination $target -Recurse -Force
    return $target
}

function Restore-ToolkitItem {
    # Fallback command from the Plan Builder for kinds with no automated restorer.
    param([string]$Id, [string]$Kind, [string]$Name)
    throw "No automated restorer for $Kind '$Name' (item $Id). Restore it by hand."
}
