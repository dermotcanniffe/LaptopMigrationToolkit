#Requires -Modules @{ ModuleName = 'Pester'; ModuleVersion = '5.0.0' }
# Pester tests for bootstrap/Bootstrap.ps1. Validates: Requirements 12.2, 12.4, 12.5
# All installs and command probes are mocked; nothing real is installed.

BeforeAll {
    . (Join-Path $PSScriptRoot '..\..\bootstrap\Bootstrap.ps1')

    # State of the fake machine: which commands "exist".
    $script:Present = @{}
}

Describe 'Bootstrap' {
    BeforeEach {
        $script:Present = @{ choco = $false; git = $false; node = $false }
        Mock Test-CommandAvailable { [bool]$script:Present[$Command] }
        Mock Update-SessionPath { }
        Mock Write-Host { }
        Mock Install-Chocolatey { $script:Present['choco'] = $true }
        Mock Install-Git { $script:Present['git'] = $true }
        Mock Install-NodeJs { $script:Present['node'] = $true }
    }

    It 'skips a prerequisite that is already present (12.2)' {
        $script:Present['git'] = $true
        $p = Get-Prerequisite | Where-Object Name -eq 'Git'
        Install-PrerequisiteIfMissing -Prerequisite $p | Should -Be 'Skipped'
        Should -Invoke Install-Git -Times 0 -Exactly
    }

    It 'installs only the missing prerequisites (12.2)' {
        $script:Present['choco'] = $true
        Invoke-Bootstrap | Should -BeTrue
        Should -Invoke Install-Chocolatey -Times 0 -Exactly
        Should -Invoke Install-Git -Times 1 -Exactly
        Should -Invoke Install-NodeJs -Times 1 -Exactly
    }

    It 'installs a missing prerequisite and reports Installed' {
        $p = Get-Prerequisite | Where-Object Name -eq 'Node.js'
        Install-PrerequisiteIfMissing -Prerequisite $p | Should -Be 'Installed'
        Should -Invoke Install-NodeJs -Times 1 -Exactly
    }

    It 'stops at the first failure and prints the failed step (12.4)' {
        Mock Install-Git { throw 'boom' }
        $script:Present['choco'] = $true
        Invoke-Bootstrap | Should -BeFalse
        Should -Invoke Install-NodeJs -Times 0 -Exactly
        Should -Invoke Write-Host -ParameterFilter { "$Object" -like '*Step failed: Install Git*' }
        Should -Invoke Write-Host -Times 0 -Exactly -ParameterFilter { "$Object" -like '*Bootstrap complete*' }
    }

    It 'treats a tool still missing after install as a failed step (12.4)' {
        Mock Install-Chocolatey { }
        Invoke-Bootstrap | Should -BeFalse
        Should -Invoke Write-Host -ParameterFilter { "$Object" -like '*Step failed: Install Chocolatey*' }
        Should -Invoke Install-Git -Times 0 -Exactly
    }

    It 'installs nothing on a repeat run (12.5)' {
        Invoke-Bootstrap | Should -BeTrue
        Should -Invoke Install-Chocolatey -Times 1 -Exactly
        Invoke-Bootstrap | Should -BeTrue
        Should -Invoke Install-Chocolatey -Times 1 -Exactly
        Should -Invoke Install-Git -Times 1 -Exactly
        Should -Invoke Install-NodeJs -Times 1 -Exactly
    }

    It 'prints the start command when all prerequisites are present (12.3)' {
        $script:Present = @{ choco = $true; git = $true; node = $true }
        Invoke-Bootstrap | Should -BeTrue
        Should -Invoke Write-Host -ParameterFilter { "$Object" -like "*$script:StartCommand*" }
    }
}
