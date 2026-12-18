# Runs the Pester 5 suites in this folder. Used by `npm run test:pester`.
# Optional: -Path to run one file, -ExcludeTag Integration to skip tests that execute the Collectors.
param(
    [string]$Path = $PSScriptRoot,
    [string[]]$ExcludeTag
)
Import-Module Pester -MinimumVersion 5.0.0 -MaximumVersion 5.99.99 -ErrorAction Stop
$config = New-PesterConfiguration
$config.Run.Path = $Path
$config.Run.Exit = $true
$config.Output.Verbosity = 'Normal'
if ($ExcludeTag) { $config.Filter.ExcludeTag = $ExcludeTag }
Invoke-Pester -Configuration $config
