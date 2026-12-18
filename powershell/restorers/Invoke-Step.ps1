<#
.SYNOPSIS
    Runs one Restore Step command from the Plan Builder. Started by the Node Restore Engine only.
.DESCRIPTION
    Dot-sources the restorers, rewrites known command shapes to the matching restorer function
    (which checks current state and backs up before overwriting), and runs any other command text as is.
    The command text comes from the Manifest-derived plan the user reviewed and confirmed.
    Exit 0 on success, 1 on failure (message on stderr).
.PARAMETER Command        Command text of the step. The placeholder <bundle> is already replaced by Node.
.PARAMETER SecretPayloadPath  Decrypted Secret Bundle entries (JSON) written by Node. Node deletes it afterwards.
.PARAMETER BackupDir      Folder for copies of content about to be overwritten.
#>
param(
    [Parameter(Mandatory)][string]$Command,
    [string]$SecretPayloadPath,
    [string]$BackupDir
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '_common.ps1')
foreach ($f in Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ps1' -File) {
    if ($f.Name -in @('_common.ps1', 'Invoke-Step.ps1')) { continue }
    . $f.FullName
}
if ($SecretPayloadPath) { $env:LMT_SECRET_PAYLOAD = $SecretPayloadPath }
if ($BackupDir) { $env:LMT_BACKUP_DIR = $BackupDir }

$Q = "'((?:[^']|'')*)'"
function Unquote { param([string]$s) return $s.Replace("''", "'") }

function Invoke-PlanCommand {
    param([string]$Text)
    $t = $Text.Trim()
    $m = $null
    if ($t -match '^choco install (\S+) -y(?: --version (\S+))?$') {
        return Install-ChocoPackage -Id $Matches[1] -Version $Matches[2]
    }
    if ($t -match '^winget install --id (\S+) --source msstore --accept-package-agreements(?: --version (\S+))?$') {
        return Install-WingetPackage -Id $Matches[1] -Source 'msstore' -Version $Matches[2]
    }
    if ($t -match '^winget install --id (\S+) --exact(?: --version (\S+))?$') {
        return Install-WingetPackage -Id $Matches[1] -Exact -Version $Matches[2]
    }
    if ($t -match "^winget install --name $Q(?: --version (\S+))?$") {
        return Install-WingetPackage -Name (Unquote $Matches[1]) -Exact -Version $Matches[2]
    }
    if ($t -match '^npm i -g (\S+)$') { return Install-NpmGlobal -Spec $Matches[1] }
    if ($t -match '^pip install (\S+)$') { return Install-PipGlobal -Spec $Matches[1] }
    if ($t -match '^code --install-extension (\S+)$') { return Install-VSCodeExtension -Spec $Matches[1] }
    if ($t -match "^netsh wlan add profile filename=$Q user=all$") {
        return Import-WifiProfile -Path (Unquote $Matches[1])
    }
    if ($t -match "^\[Environment\]::SetEnvironmentVariable\($Q, $Q, 'User'\)$") {
        return Set-RestoredEnvironmentVariable -Name (Unquote $Matches[1]) -Value (Unquote $Matches[2]) -Scope 'User'
    }
    if ($t -match "^Copy-Item -LiteralPath $Q -Destination $Q -Recurse -Force$") {
        return Copy-SettingsWithBackup -Source (Unquote $Matches[1]) -Destination (Unquote $Matches[2]) -BackupDir $env:LMT_BACKUP_DIR
    }
    if ($t -match "^Add-Content -Path $Q -Value \(Get-Content $Q\)$") {
        $dest = Unquote $Matches[1]
        $src = Unquote $Matches[2]
        $backup = Backup-ExistingPath -Path $dest -BackupDir $env:LMT_BACKUP_DIR
        if ($backup) { Write-Output "Backed up existing file to $backup" }
        Add-Content -LiteralPath $dest -Value (Get-Content -LiteralPath $src)
        return
    }
    if ($t -match "^Restore-Secret -Name $Q -Type $Q -Destination $Q") {
        return Restore-Secret -Name (Unquote $Matches[1]) -Type (Unquote $Matches[2]) -Destination (Unquote $Matches[3]) -BackupDir $env:LMT_BACKUP_DIR
    }
    # Everything else (git clone, reg import, Restore-ToolkitItem, folder copies) runs as written.
    Invoke-Expression $t
    if ($LASTEXITCODE -is [int] -and $LASTEXITCODE -ne 0) { throw "Command failed with exit code $LASTEXITCODE" }
}

try {
    Invoke-PlanCommand -Text $Command
    exit 0
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
