<#
.SYNOPSIS
    Installs the minimum prerequisites for the Laptop Migration Toolkit on a new laptop.

.DESCRIPTION
    Checks Chocolatey, Git, and Node.js in that order and installs only the ones that are
    missing. Stops at the first failure and prints the name of the failed step. When all
    prerequisites are present it prints the command that starts the Toolkit.

    Safe to run more than once: a prerequisite that is already installed is never touched.

    Dot-source this file to load the functions without running the bootstrap (used by Pester).

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\bootstrap\Bootstrap.ps1
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Printed when the bootstrap completes (Requirement 12.3).
$script:StartCommand = 'npm install; npm start'

# Each prerequisite: display name, command that proves it is installed, install action.
function Get-Prerequisite {
    @(
        [pscustomobject]@{ Name = 'Chocolatey'; Command = 'choco'; Install = 'Install-Chocolatey' }
        [pscustomobject]@{ Name = 'Git';        Command = 'git';   Install = 'Install-Git' }
        [pscustomobject]@{ Name = 'Node.js';    Command = 'node';  Install = 'Install-NodeJs' }
    )
}

function Test-CommandAvailable {
    param([Parameter(Mandatory)][string]$Command)
    $null -ne (Get-Command -Name $Command -ErrorAction SilentlyContinue)
}

# Reloads PATH from the registry so a tool installed in this session can be found.
function Update-SessionPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = (@($machine, $user) | Where-Object { $_ }) -join ';'
}

function Install-Chocolatey {
    Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072
    Invoke-Expression ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))
}

function Invoke-ChocoInstall {
    param([Parameter(Mandatory)][string]$Package)
    & choco install $Package -y --no-progress
    if ($LASTEXITCODE -ne 0) {
        throw "choco install $Package exited with code $LASTEXITCODE"
    }
}

function Install-Git { Invoke-ChocoInstall -Package 'git' }

function Install-NodeJs { Invoke-ChocoInstall -Package 'nodejs-lts' }

# Installs one prerequisite if missing. Returns 'Skipped' or 'Installed'.
# Throws with the step name in the message when the install fails or the tool is still missing after it.
function Install-PrerequisiteIfMissing {
    param([Parameter(Mandatory)][pscustomobject]$Prerequisite)

    if (Test-CommandAvailable -Command $Prerequisite.Command) {
        Write-Host "[skip] $($Prerequisite.Name) is already installed."
        return 'Skipped'
    }

    Write-Host "[install] $($Prerequisite.Name) ..."
    try {
        & $Prerequisite.Install
        Update-SessionPath
    }
    catch {
        throw "Step failed: Install $($Prerequisite.Name). $($_.Exception.Message)"
    }

    if (-not (Test-CommandAvailable -Command $Prerequisite.Command)) {
        throw "Step failed: Install $($Prerequisite.Name). '$($Prerequisite.Command)' was not found after installation."
    }

    Write-Host "[done] $($Prerequisite.Name) installed."
    return 'Installed'
}

function Write-StartCommand {
    Write-Host ''
    Write-Host 'Bootstrap complete. Start the Toolkit from the repository folder with:'
    Write-Host "    $script:StartCommand"
}

# Runs every step in order and stops at the first failure. Returns $true on success, $false on failure.
function Invoke-Bootstrap {
    foreach ($prerequisite in Get-Prerequisite) {
        try {
            $null = Install-PrerequisiteIfMissing -Prerequisite $prerequisite
        }
        catch {
            Write-Host $_.Exception.Message -ForegroundColor Red
            Write-Host 'Bootstrap stopped. Fix the problem above and run this script again.' -ForegroundColor Red
            return $false
        }
    }
    Write-StartCommand
    return $true
}

# Run only when executed, not when dot-sourced.
if ($MyInvocation.InvocationName -ne '.') {
    if (-not (Invoke-Bootstrap)) { exit 1 }
}
