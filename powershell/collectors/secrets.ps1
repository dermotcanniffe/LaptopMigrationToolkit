<#
.SYNOPSIS
    Read-only Collector: locations of Secrets (SSH keys, token and credential files).
    Prints one JSON array of MigrationItem objects.
.NOTES
    Emits secretRef (name, type, sourcePath) only. File contents are never output. Files are opened
    only to check for a private-key header (first bytes) or a token-bearing setting (boolean result).
    Exit 0 with [] when nothing is found. Exit 1 when the scan fails.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

$UserHome = [Environment]::GetFolderPath('UserProfile')
$AppData = [Environment]::GetFolderPath('ApplicationData')

function Test-PrivateKeyHeader {
    param([string]$Path)
    try {
        $fs = [System.IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite')
        try {
            $buf = New-Object byte[] 64
            $n = $fs.Read($buf, 0, 64)
        } finally { $fs.Dispose() }
        $head = [System.Text.Encoding]::ASCII.GetString($buf, 0, $n)
        return ($head -match '^-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----' -or $head -match '^PuTTY-User-Key-File')
    } catch { return $false }
}

function Test-FileMatches {
    # Returns only a boolean; matched text is discarded.
    param([string]$Path, [string]$Pattern)
    try { return [bool](Select-String -LiteralPath $Path -Pattern $Pattern -Quiet -ErrorAction Stop) } catch { return $false }
}

function New-SecretItem {
    param([string]$Name, [string]$Type, [string]$Path)
    $item = ConvertTo-MigrationItem -Kind 'secret' -Category 'Secrets' -Name $Name -Source 'secrets' -Key $Path `
        -Details ([ordered]@{ type = $Type; sourcePath = $Path })
    $item['secretRef'] = [ordered]@{ name = $Name; type = $Type; sourcePath = $Path }
    return $item
}

try {
    $items = @()
    $seen = @{}
    function Add-Secret {
        param([string]$Name, [string]$Type, [string]$Path)
        $k = $Path.ToLowerInvariant()
        if ($script:seen.ContainsKey($k)) { return }
        $script:seen[$k] = $true
        $script:items += New-SecretItem -Name $Name -Type $Type -Path $Path
    }

    # SSH private keys (any file in .ssh with a private key header, plus PuTTY .ppk files).
    $sshDir = Join-Path $UserHome '.ssh'
    if (Test-Path -LiteralPath $sshDir -PathType Container) {
        foreach ($f in Get-ChildItem -LiteralPath $sshDir -File -ErrorAction SilentlyContinue) {
            if ($f.Extension -eq '.pub' -or $f.Name -in @('known_hosts', 'known_hosts.old', 'authorized_keys', 'config')) { continue }
            if (Test-PrivateKeyHeader $f.FullName) { Add-Secret $f.Name 'ssh-private-key' $f.FullName }
        }
    }
    foreach ($dir in @((Join-Path $UserHome 'Documents'), (Join-Path $UserHome '.putty'), (Join-Path $UserHome 'Desktop'))) {
        if (Test-Path -LiteralPath $dir -PathType Container) {
            foreach ($f in Get-ChildItem -LiteralPath $dir -Filter '*.ppk' -File -ErrorAction SilentlyContinue) {
                Add-Secret $f.Name 'putty-private-key' $f.FullName
            }
        }
    }

    # Token and credential files: path, type, optional pattern the file must match to count as token-bearing.
    $files = @(
        @{ P = (Join-Path $UserHome '.npmrc');          T = 'npm-token';         Re = '_authToken|_auth\s*=|_password' },
        @{ P = (Join-Path $UserHome '.pypirc');         T = 'pypi-credentials';  Re = 'password|token' },
        @{ P = (Join-Path $UserHome '.git-credentials'); T = 'git-credentials';  Re = $null },
        @{ P = (Join-Path $UserHome '.netrc');          T = 'netrc-credentials'; Re = $null },
        @{ P = (Join-Path $UserHome '_netrc');          T = 'netrc-credentials'; Re = $null },
        @{ P = (Join-Path $UserHome '.aws\credentials'); T = 'aws-credentials';  Re = $null },
        @{ P = (Join-Path $UserHome '.docker\config.json'); T = 'docker-auth';   Re = '"auth"\s*:' },
        @{ P = (Join-Path $UserHome '.kube\config');    T = 'kube-config';       Re = 'token|client-key-data|password' },
        @{ P = (Join-Path $UserHome '.config\gh\hosts.yml'); T = 'github-cli-token'; Re = 'oauth_token' },
        @{ P = (Join-Path $AppData 'GitHub CLI\hosts.yml'); T = 'github-cli-token';  Re = 'oauth_token' },
        @{ P = (Join-Path $UserHome '.azure\accessTokens.json'); T = 'azure-token'; Re = $null },
        @{ P = (Join-Path $UserHome '.config\gcloud\application_default_credentials.json'); T = 'gcloud-credentials'; Re = $null },
        @{ P = (Join-Path $AppData 'gcloud\application_default_credentials.json'); T = 'gcloud-credentials'; Re = $null },
        @{ P = (Join-Path $UserHome '.cargo\credentials.toml'); T = 'cargo-token'; Re = $null },
        @{ P = (Join-Path $UserHome '.cargo\credentials'); T = 'cargo-token'; Re = $null },
        @{ P = (Join-Path $UserHome '.nuget\NuGet\NuGet.Config'); T = 'nuget-credentials'; Re = 'ClearTextPassword|"Password"|<Password' },
        @{ P = (Join-Path $AppData 'NuGet\NuGet.Config'); T = 'nuget-credentials'; Re = 'ClearTextPassword|"Password"|<Password' }
    )
    foreach ($e in $files) {
        if (-not (Test-Path -LiteralPath $e.P -PathType Leaf)) { continue }
        if ($e.Re -and -not (Test-FileMatches $e.P $e.Re)) { continue }
        Add-Secret ([System.IO.Path]::GetFileName($e.P)) $e.T $e.P
    }

    # GnuPG private keys.
    $gpg = Join-Path $AppData 'gnupg\private-keys-v1.d'
    if (Test-Path -LiteralPath $gpg -PathType Container) { Add-Secret 'gnupg-private-keys' 'gpg-private-keys' $gpg }

    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Secrets collector failed: $($_.Exception.Message)"
}
