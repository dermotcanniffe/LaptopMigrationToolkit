#Requires -Modules @{ ModuleName = 'Pester'; ModuleVersion = '5.0.0' }
# Pester tests for powershell/collectors/*.ps1.
# Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 8.1
#
# Three groups:
#   - Contract: every Collector (except _common.ps1) runs under Windows PowerShell 5.1 (powershell.exe),
#     exits 0 and prints one JSON array of MigrationItem-shaped objects.
#   - Read-only: static AST/token scan of every Collector script, including _common.ps1.
#   - Secrets: secret-bearing Collectors (wifi, environment variables, secrets) never emit secret values.
#
# git-repos.ps1 would scan every fixed drive by default. It is run with -Roots set to this repository and a
# small -MaxDepth so the test is fast and does not depend on the machine.
#
# Read-only scan allowlist (cmdlets whose verb looks mutating but only touch in-memory objects or the
# session, so they cannot change system state):
#   New-Object        creates .NET objects in memory.
#   Set-StrictMode    changes parser strictness of the current scope.
#   Add-Member        adds a member to an in-memory object.
#   New-Variable / Set-Variable / Remove-Variable   session variables only.
# In addition, any function defined inside the scanned scripts (for example New-SecretItem, Add-Secret,
# Stop-Collector, Remove-UrlCredentials) is allowed to be CALLED, because its body is scanned too.

BeforeDiscovery {
    $collectorDir = Join-Path $PSScriptRoot '..\..\powershell\collectors' | Resolve-Path | Select-Object -ExpandProperty Path
    $script:AllScripts = @(Get-ChildItem -LiteralPath $collectorDir -Filter '*.ps1' -File | Sort-Object Name)
    $script:CollectorCases = @($script:AllScripts | Where-Object Name -ne '_common.ps1' | ForEach-Object { @{ Name = $_.Name } })
    $script:ScanCases = @($script:AllScripts | ForEach-Object { @{ Name = $_.Name } })
}

BeforeAll {
    $script:CollectorDir = Join-Path $PSScriptRoot '..\..\powershell\collectors' | Resolve-Path | Select-Object -ExpandProperty Path
    $script:RepoRoot = Join-Path $PSScriptRoot '..\..' | Resolve-Path | Select-Object -ExpandProperty Path
    $script:WinPS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $script:TimeoutMs = 240000
    $script:AllowedCategories = @(
        'Packages', 'Applications', 'ApplicationSettings', 'WindowsSettings', 'Network',
        'Peripherals', 'DeveloperEnvironment', 'DataLocations', 'Secrets'
    )
    $script:TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("collector-tests-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $script:TempDir | Out-Null

    # ---- Run every Collector once, in parallel, under Windows PowerShell 5.1 -------------------------------
    $script:Runs = @{}
    $started = @()
    foreach ($f in (Get-ChildItem -LiteralPath $script:CollectorDir -Filter '*.ps1' -File | Where-Object Name -ne '_common.ps1')) {
        $outFile = Join-Path $script:TempDir ($f.BaseName + '.out')
        $errFile = Join-Path $script:TempDir ($f.BaseName + '.err')
        $argList = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $f.FullName))
        if ($f.Name -eq 'git-repos.ps1') {
            $argList += @('-Roots', ('"{0}"' -f $script:RepoRoot), '-MaxDepth', '1')
        }
        $p = Start-Process -FilePath $script:WinPS -ArgumentList $argList -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput $outFile -RedirectStandardError $errFile
        $null = $p.Handle   # cache the handle so ExitCode is readable after exit
        $started += [pscustomobject]@{ Name = $f.Name; Process = $p; Out = $outFile; Err = $errFile; Start = Get-Date }
    }
    foreach ($s in $started) {
        $remaining = [int]($script:TimeoutMs - ((Get-Date) - $s.Start).TotalMilliseconds)
        if ($remaining -lt 1000) { $remaining = 1000 }
        $done = $s.Process.WaitForExit($remaining)
        if (-not $done) { try { $s.Process.Kill() } catch { } }
        else { $s.Process.WaitForExit() }
        $stdout = if (Test-Path -LiteralPath $s.Out) { [System.IO.File]::ReadAllText($s.Out).TrimStart([char]0xFEFF) } else { '' }
        $stderr = if (Test-Path -LiteralPath $s.Err) { [System.IO.File]::ReadAllText($s.Err) } else { '' }
        $script:Runs[$s.Name] = [pscustomobject]@{
            TimedOut = -not $done
            ExitCode = if ($done) { $s.Process.ExitCode } else { $null }
            Stdout   = $stdout
            Stderr   = $stderr
            Items    = $null
            ParseError = $null
        }
        if ($done -and $stdout.Trim()) {
            try { $parsed = ConvertFrom-Json -InputObject $stdout; $script:Runs[$s.Name].Items = @($parsed | ForEach-Object { $_ }) } catch { $script:Runs[$s.Name].ParseError = $_.Exception.Message }
        }
    }

    # ---- Static scan helpers -------------------------------------------------------------------------------
    $script:MutatingVerbs = 'Set|New|Remove|Add|Install|Uninstall|Update|Clear|Move|Copy|Rename|Start|Stop|Restart|' +
        'Enable|Disable|Register|Unregister|Save|Publish|Grant|Revoke|Reset|Send|Suspend|Resume|Mount|Dismount|' +
        'Export|Unblock|Block|Protect|Unprotect|Lock|Unlock|Invoke'
    $script:AlwaysMutating = @('Out-File', 'Tee-Object', 'Invoke-Expression', 'Invoke-WebRequest', 'Invoke-RestMethod',
        'Invoke-Command', 'Add-Type', 'Start-Process', 'Start-Job', 'Start-Service', 'Stop-Service', 'Stop-Process')
    $script:AllowedCmdlets = @('New-Object', 'Set-StrictMode', 'Add-Member', 'New-Variable', 'Set-Variable', 'Remove-Variable')
    $script:MutatingStaticCalls = '::(Delete|WriteAll\w*|AppendAll\w*|Move|Copy|Replace|SetValue|DeleteValue|DeleteSubKey\w*|CreateSubKey|SetEnvironmentVariable|SetAttributes|CreateDirectory)\b'
    $script:MutatingLiterals = @('install', 'uninstall', 'upgrade', 'push', 'pull', 'clone', 'checkout', 'commit', 'reset', 'clean', 'fetch')

    # Functions defined by any collector script (mainly _common.ps1, which every collector dot-sources). Their\n    # bodies are scanned as part of their own file, so calling them is allowed.\n    $script:SharedFunctions = @()\n    foreach ($f in (Get-ChildItem -LiteralPath $script:CollectorDir -Filter '*.ps1' -File)) {\n        $tk = $null; $er = $null\n        $ast0 = [System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$tk, [ref]$er)\n        $script:SharedFunctions += @($ast0.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true) | ForEach-Object { $_.Name })\n    }\n\n    function Get-ScriptAnalysis {
        param([string]$Text)
        $tokens = $null; $errs = $null
        $ast = [System.Management.Automation.Language.Parser]::ParseInput($Text, [ref]$tokens, [ref]$errs)
        [pscustomobject]@{ Ast = $ast; Tokens = $tokens; Errors = $errs }
    }

    function Get-MutationFinding {
        # Returns a list of strings describing read-only violations in the given script text.
        param([string]$Text, [string[]]$ExtraAllowedFunctions = @())
        $a = Get-ScriptAnalysis -Text $Text
        $findings = New-Object System.Collections.Generic.List[string]
        $defined = @($a.Ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true) |
            ForEach-Object { $_.Name }) + $ExtraAllowedFunctions + $script:SharedFunctions

        foreach ($c in $a.Ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {
            $name = $c.GetCommandName()
            if (-not $name) { continue }
            if ($defined -contains $name -or $script:AllowedCmdlets -contains $name) { continue }
            if ($script:AlwaysMutating -contains $name -or $name -match "^($script:MutatingVerbs)-") {
                $findings.Add("mutating command '$name' at line $($c.Extent.StartLineNumber)")
            }
        }
        foreach ($r in $a.Ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FileRedirectionAst] }, $true)) {
            $target = $r.Location.Extent.Text
            if ($target -ne '$null') { $findings.Add("redirection to '$target' at line $($r.Extent.StartLineNumber)") }
        }
        foreach ($m in $a.Ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] -and $n.Static }, $true)) {
            if ("::$($m.Member.Extent.Text)" -match $script:MutatingStaticCalls) {
                $findings.Add("mutating .NET call '$($m.Extent.Text)' at line $($m.Extent.StartLineNumber)")
            }
        }
        foreach ($s in $a.Ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.StringConstantExpressionAst] }, $true)) {
            if ($script:MutatingLiterals -ccontains $s.Value) {
                $findings.Add("mutating argument literal '$($s.Value)' at line $($s.Extent.StartLineNumber)")
            }
        }
        $findings
    }

    function Get-WifiKeyFinding {
        # Looks at non-comment tokens only, so documentation may mention the forbidden switches.
        param([string]$Text)
        $a = Get-ScriptAnalysis -Text $Text
        $code = ($a.Tokens | Where-Object { $_.Kind -ne 'Comment' } | ForEach-Object { $_.Text }) -join ' '
        $findings = New-Object System.Collections.Generic.List[string]
        if ($code -match '(?i)key\s*=\s*clear') { $findings.Add('netsh key=clear') }
        if ($code -match '(?i)\bexport\s+profile\b') { $findings.Add('netsh wlan export profile') }
        if ($code -match '(?i)keyMaterial') { $findings.Add('keyMaterial') }
        if ($code -match '(?i)Key\s+Content') { $findings.Add('"Key Content" output line') }
        $findings
    }

    function Get-PropertyNameAndValue {
        # Walks a parsed JSON value and yields (path, name, value) for every property.
        param($Node, [string]$Path = '')
        if ($null -eq $Node) { return }
        if ($Node -is [System.Collections.IEnumerable] -and $Node -isnot [string]) {
            $i = 0
            foreach ($e in $Node) { Get-PropertyNameAndValue -Node $e -Path "$Path[$i]"; $i++ }
        } elseif ($Node -is [pscustomobject]) {
            foreach ($p in $Node.PSObject.Properties) {
                [pscustomobject]@{ Path = "$Path.$($p.Name)"; Name = $p.Name; Value = $p.Value }
                Get-PropertyNameAndValue -Node $p.Value -Path "$Path.$($p.Name)"
            }
        }
    }
}

AfterAll {
    if ($script:TempDir -and (Test-Path -LiteralPath $script:TempDir)) {
        Remove-Item -LiteralPath $script:TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Describe 'Collector contract (Windows PowerShell 5.1)' -Tag 'Integration' {
    It 'powershell.exe is Windows PowerShell 5.1' {
        $v = & $script:WinPS -NoProfile -Command '$PSVersionTable.PSVersion.ToString()'
        $v | Should -Match '^5\.1\.'
    }

    Context '<Name>' -ForEach $script:CollectorCases {
        It 'finishes within the timeout and exits 0 (1.2)' {
            $run = $script:Runs[$Name]
            $run.TimedOut | Should -BeFalse -Because "stderr: $($run.Stderr)"
            $run.ExitCode | Should -Be 0 -Because "stderr: $($run.Stderr)"
        }

        It 'prints exactly one JSON array on stdout (1.2)' {
            $run = $script:Runs[$Name]
            $run.ParseError | Should -BeNullOrEmpty
            $text = $run.Stdout.Trim()
            $text | Should -Not -BeNullOrEmpty
            $text[0] | Should -Be '['
            $text[$text.Length - 1] | Should -Be ']'
        }

        It 'emits only MigrationItem-shaped items with unique ids (1.2 - 1.6)' {
            $run = $script:Runs[$Name]
            $ids = @{}
            foreach ($item in @($run.Items)) {
                $item.id | Should -BeOfType [string]
                $item.id | Should -Match '^[0-9a-f]{16}$'
                $item.kind | Should -BeOfType [string]
                $item.kind | Should -Not -BeNullOrEmpty
                $script:AllowedCategories | Should -Contain $item.category
                $item.name | Should -BeOfType [string]
                $item.name | Should -Not -BeNullOrEmpty
                $item.PSObject.Properties.Name | Should -Contain 'source'
                , $item.source | Should -BeOfType [object[]]
                @($item.source).Count | Should -BeGreaterThan 0
                foreach ($s in @($item.source)) { $s | Should -BeOfType [string] }
                $item.PSObject.Properties.Name | Should -Contain 'details'
                $item.details | Should -BeOfType [pscustomobject]
                $ids.ContainsKey($item.id) | Should -BeFalse -Because "duplicate id $($item.id) ($($item.name))"
                $ids[$item.id] = $true
            }
        }
    }

    Context 'git-repos with narrow roots (1.6)' {
        It 'reports this repository with RepoInfo details' {
            $items = @($script:Runs['git-repos.ps1'].Items)
            $items.Count | Should -Be 1
            $items[0].kind | Should -Be 'repo'
            $items[0].category | Should -Be 'DataLocations'
            $items[0].details.path | Should -Be $script:RepoRoot.TrimEnd('\')
            $items[0].details.PSObject.Properties.Name | Should -Contain 'dirty'
            $items[0].details.PSObject.Properties.Name | Should -Contain 'unpushedCommits'
            $items[0].details.PSObject.Properties.Name | Should -Contain 'stashes'
        }
    }
}

Describe 'Collectors are read-only (static scan)' -Tag 'Static' {
    It 'the scanner flags known mutating samples (self-check)' {
        $bad = @'
Set-Content -Path x -Value y
New-Item -ItemType File z
Remove-Item z
Install-Module Foo
[System.IO.File]::WriteAllText('a','b')
'x' | Out-File f.txt
git push
'@
        (Get-MutationFinding -Text $bad).Count | Should -BeGreaterOrEqual 6
        (Get-MutationFinding -Text "`$o = New-Object System.Object`nSet-StrictMode -Version 2").Count | Should -Be 0
        (Get-WifiKeyFinding -Text 'netsh wlan show profile name=x key=clear').Count | Should -BeGreaterThan 0
        (Get-WifiKeyFinding -Text '# netsh key=clear is never used').Count | Should -Be 0
    }

    Context '<Name>' -ForEach $script:ScanCases {
        BeforeAll {
            $script:Text = [System.IO.File]::ReadAllText((Join-Path $script:CollectorDir $Name))
        }

        It 'parses without errors' {
            (Get-ScriptAnalysis -Text $script:Text).Errors | Should -BeNullOrEmpty
        }

        It 'has no mutating cmdlets, .NET calls, redirections or arguments (8.1, 1.2)' {
            $f = @(Get-MutationFinding -Text $script:Text)
            $f | Should -BeNullOrEmpty -Because ($f -join '; ')
        }

        It 'never requests Wi-Fi key material (1.4)' {
            $f = @(Get-WifiKeyFinding -Text $script:Text)
            $f | Should -BeNullOrEmpty -Because ($f -join '; ')
        }
    }
}

Describe 'Secret-bearing Collectors never emit secret values' -Tag 'Integration' {
    BeforeAll {
        $script:ForbiddenName = '(?i)password|passphrase|secret(?!Like|Ref)|token|privatekey|keymaterial|^key$|^psk$'
    }

    Context 'wifi-profiles.ps1 (1.4)' {
        It 'emits profile names only, with a secretRef and no key' {
            $items = @($script:Runs['wifi-profiles.ps1'].Items)
            foreach ($i in $items) {
                $i.kind | Should -Be 'wifi'
                $i.details.keyIncluded | Should -BeFalse
                $i.secretRef.type | Should -Be 'wifi-key'
                ($i.secretRef.PSObject.Properties.Name | Sort-Object) -join ',' | Should -Be 'name,sourcePath,type'
                ($i.details.PSObject.Properties.Name | Sort-Object) -join ',' | Should -Be 'keyIncluded,profileName'
            }
            $script:Runs['wifi-profiles.ps1'].Stdout | Should -Not -Match '(?i)key\s*content|keyMaterial|<protected>'
        }
    }

    Context 'environment-variables.ps1 (1.3)' {
        It 'emits no value for secret-like variables and their values appear nowhere in the output' {
            $run = $script:Runs['environment-variables.ps1']
            $secretNames = @()
            foreach ($i in @($run.Items)) {
                if ($i.name -match '(?i)token|key|secret|password') {
                    $secretNames += $i.name
                    $i.details.PSObject.Properties.Name | Should -Not -Contain 'value' -Because $i.name
                    $i.details.secretLike | Should -BeTrue
                    $i.secretRef.type | Should -Be 'env-var'
                    ($i.secretRef.PSObject.Properties.Name | Sort-Object) -join ',' | Should -Be 'name,sourcePath,type'
                }
            }
            foreach ($n in $secretNames) {
                foreach ($scope in 'User', 'Machine') {
                    $v = [System.Environment]::GetEnvironmentVariable($n, $scope)
                    # Short values (for example "1") would match unrelated text.
                    if ($v -and $v.Length -ge 8) {
                        $run.Stdout.Contains($v) | Should -BeFalse -Because "value of $n ($scope) leaked"
                    }
                }
            }
        }
    }

    Context 'secrets.ps1 (1.5)' {
        It 'emits only secretRef fields and no file content' {
            $run = $script:Runs['secrets.ps1']
            foreach ($i in @($run.Items)) {
                $i.kind | Should -Be 'secret'
                $i.category | Should -Be 'Secrets'
                ($i.secretRef.PSObject.Properties.Name | Sort-Object) -join ',' | Should -Be 'name,sourcePath,type'
                ($i.details.PSObject.Properties.Name | Sort-Object) -join ',' | Should -Be 'sourcePath,type'
                $path = $i.secretRef.sourcePath
                if (Test-Path -LiteralPath $path -PathType Leaf) {
                    $lines = Get-Content -LiteralPath $path -TotalCount 200 -ErrorAction SilentlyContinue |
                        ForEach-Object { "$_".Trim() } |
                        Where-Object { $_.Length -ge 12 -and $_ -notmatch '^-----' }
                    foreach ($l in $lines) {
                        $run.Stdout.Contains($l) | Should -BeFalse -Because "content of $path leaked"
                    }
                }
            }
        }
    }

    Context 'all secret-bearing output' {
        It '<_> has no secret-valued property names' -ForEach @('wifi-profiles.ps1', 'environment-variables.ps1', 'secrets.ps1') {
            $items = @($script:Runs[$_].Items)
            foreach ($i in $items) {
                $bad = @(Get-PropertyNameAndValue -Node $i.details | Where-Object {
                        ($_.Name -match $script:ForbiddenName -or ($_.Name -eq 'value' -and $i.secretRef)) -and $_.Value -isnot [bool]
                    })
                $bad | Should -BeNullOrEmpty -Because (($bad | ForEach-Object { $_.Path }) -join ', ')
            }
        }
    }
}
