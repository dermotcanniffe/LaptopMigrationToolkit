# Shared helpers for Collectors. Dot-sourced by each Collector; not a Collector itself.
# Read-only: nothing here changes system state. PowerShell 5.1 compatible.

$ErrorActionPreference = 'Stop'

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {
    # No console attached; keep the default encoding.
}

function Get-ItemId {
    # Stable id: SHA-256 of "kind|source|key", first 16 hex characters.
    param([string]$Kind, [string]$Source, [string]$Key)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes(("{0}|{1}|{2}" -f $Kind, $Source, $Key).ToLowerInvariant())
        $hash = $sha.ComputeHash($bytes)
    } finally {
        $sha.Dispose()
    }
    return (($hash | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 16)
}

function ConvertTo-MigrationItem {
    # Builds a MigrationItem-shaped ordered hashtable. Optional fields are omitted when empty.
    param(
        [Parameter(Mandatory)][string]$Kind,
        [Parameter(Mandatory)][string]$Category,
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string]$Source,
        [Parameter(Mandatory)][string]$Key,
        [string]$InstalledVersion,
        [string]$AvailableVersion,
        [System.Collections.IDictionary]$Details
    )
    $item = [ordered]@{
        id       = Get-ItemId -Kind $Kind -Source $Source -Key $Key
        kind     = $Kind
        category = $Category
        name     = $Name
        source   = @($Source)
    }
    if (-not [string]::IsNullOrWhiteSpace($InstalledVersion)) { $item['installedVersion'] = $InstalledVersion.Trim() }
    if (-not [string]::IsNullOrWhiteSpace($AvailableVersion)) { $item['availableVersion'] = $AvailableVersion.Trim() }
    $d = [ordered]@{}
    if ($Details) {
        foreach ($k in $Details.Keys) {
            if ($null -ne $Details[$k] -and "$($Details[$k])" -ne '') { $d[$k] = $Details[$k] }
        }
    }
    $item['details'] = $d
    return $item
}

function Write-MigrationJson {
    # Prints exactly one JSON array to stdout, including for zero or one item.
    param([object[]]$Items)
    $arr = @($Items | Where-Object { $null -ne $_ })
    if ($arr.Count -eq 0) {
        [Console]::Out.WriteLine('[]')
    } else {
        [Console]::Out.WriteLine((ConvertTo-Json -InputObject $arr -Depth 6 -Compress))
    }
}

function Stop-Collector {
    # Reports the failure on stderr and exits non-zero.
    param([string]$Message, [int]$Code = 1)
    [Console]::Error.WriteLine($Message)
    exit $Code
}

function Write-CollectorWarning {
    param([string]$Message)
    [Console]::Error.WriteLine("warning: $Message")
}

function Test-CommandAvailable {
    param([string]$Name)
    return [bool](Get-Command -Name $Name -ErrorAction SilentlyContinue)
}

function Invoke-NativeCapture {
    # Runs an external program, discards stderr, returns @{ ExitCode; Lines }.
    param([string]$FilePath, [string[]]$Arguments)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = & $FilePath @Arguments 2>$null
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    $lines = @($out | ForEach-Object { "$_" })
    return @{ ExitCode = $code; Lines = $lines }
}
