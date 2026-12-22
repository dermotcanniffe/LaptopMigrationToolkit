<#
.SYNOPSIS
    Read-only Collector: local Git repositories. Prints one JSON array of MigrationItem objects.
.PARAMETER Roots
    Folders to scan. Defaults to the root of every local fixed drive.
.PARAMETER MaxDepth
    Maximum folder depth below each root to search for repositories.
.NOTES
    Reports path, remote, branch, dirty, unpushedCommits and stashes in details (RepoInfo shape).
    Credentials embedded in remote URLs are removed. Exit 0 with [] when git is not installed.
    Exit 1 when the scan fails.
#>
param(
    [string[]]$Roots,
    [int]$MaxDepth = 8
)
. (Join-Path $PSScriptRoot '_common.ps1')

$SkipNames = @(
    'node_modules', 'windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin',
    'system volume information', 'recovery', 'appdata', '.git', '.cache', '.npm', '.nuget', '.gradle',
    '.m2', '.vscode', '.vscode-server', 'onedrivetemp', 'perflogs', 'msocache', 'config.msi', '$windows.~bt', '$windows.~ws'
)

function Get-ScanRoots {
    if ($Roots -and $Roots.Count -gt 0) {
        return @($Roots | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) })
    }
    # Google Drive for desktop mounts a virtual drive that Windows reports as a fixed disk. Listing it is slow and holds no local repositories.
    $drives = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter 'DriveType=3' | Where-Object { $_.VolumeName -notmatch 'Google Drive' } | ForEach-Object { $_.DeviceID + '\' })
    return $drives
}

function Find-GitRepos {
    # Iterative walk. Does not descend into a repository, node_modules, system folders or reparse points.
    param([string[]]$Start)
    $found = New-Object System.Collections.Generic.List[string]
    $stack = New-Object System.Collections.Generic.Stack[object]
    foreach ($r in $Start) { $stack.Push(@($r, 0)) }
    while ($stack.Count -gt 0) {
        $entry = $stack.Pop()
        $dir = $entry[0]; $depth = $entry[1]
        if (Test-Path -LiteralPath (Join-Path $dir '.git')) {
            $found.Add($dir.TrimEnd('\'))
            continue
        }
        if ($depth -ge $MaxDepth) { continue }
        try {
            $children = [System.IO.Directory]::GetDirectories($dir)
        } catch {
            continue   # access denied or vanished
        }
        foreach ($child in $children) {
            $leaf = [System.IO.Path]::GetFileName($child)
            if ($SkipNames -contains $leaf.ToLowerInvariant()) { continue }
            try {
                $attrs = [System.IO.File]::GetAttributes($child)
                if (($attrs -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
            } catch { continue }
            $stack.Push(@($child, ($depth + 1)))
        }
    }
    return $found
}

function Invoke-Git {
    param([string]$Repo, [string[]]$GitArgs)
    $all = @('--no-optional-locks', '-c', 'core.quotepath=off', '-C', $Repo) + $GitArgs
    return Invoke-NativeCapture -FilePath 'git' -Arguments $all
}

function Remove-UrlCredentials {
    param([string]$Url)
    return ($Url -replace '(?<=://)[^/@\s]+@', '')
}

function Get-RepoInfo {
    param([string]$Repo)
    $branchR = Invoke-Git $Repo @('symbolic-ref', '--short', '-q', 'HEAD')
    $branch = if ($branchR.ExitCode -eq 0 -and $branchR.Lines.Count -gt 0) { $branchR.Lines[0].Trim() } else { 'HEAD (detached)' }

    $remote = $null
    $remR = Invoke-Git $Repo @('remote')
    if ($remR.ExitCode -eq 0 -and $remR.Lines.Count -gt 0) {
        $names = @($remR.Lines | ForEach-Object { $_.Trim() } | Where-Object { $_ })
        if ($names.Count -gt 0) {
            $pick = if ($names -contains 'origin') { 'origin' } else { $names[0] }
            $urlR = Invoke-Git $Repo @('remote', 'get-url', $pick)
            if ($urlR.ExitCode -eq 0 -and $urlR.Lines.Count -gt 0) { $remote = Remove-UrlCredentials $urlR.Lines[0].Trim() }
        }
    }

    $statusR = Invoke-Git $Repo @('status', '--porcelain')
    $dirty = ($statusR.ExitCode -eq 0 -and @($statusR.Lines | Where-Object { $_.Trim() }).Count -gt 0)

    # Commits on HEAD that the upstream lacks; without an upstream, commits not on any remote branch.
    $unpushed = 0
    $upR = Invoke-Git $Repo @('rev-list', '--count', '@{u}..HEAD')
    if ($upR.ExitCode -eq 0 -and $upR.Lines.Count -gt 0) {
        $unpushed = [int]$upR.Lines[0].Trim()
    } else {
        $anyR = Invoke-Git $Repo @('rev-list', '--count', 'HEAD', '--not', '--remotes')
        if ($anyR.ExitCode -eq 0 -and $anyR.Lines.Count -gt 0) { $unpushed = [int]$anyR.Lines[0].Trim() }
    }

    $stashR = Invoke-Git $Repo @('stash', 'list')
    $stashes = if ($stashR.ExitCode -eq 0) { @($stashR.Lines | Where-Object { $_.Trim() }).Count } else { 0 }

    return [ordered]@{
        path            = $Repo
        remote          = $remote
        branch          = $branch
        dirty           = $dirty
        unpushedCommits = $unpushed
        stashes         = $stashes
    }
}

try {
    if (-not (Test-CommandAvailable 'git')) {
        Write-CollectorWarning 'git not found; no repositories to report.'
        Write-MigrationJson @()
        exit 0
    }
    $items = @()
    $repos = Find-GitRepos -Start @(Get-ScanRoots)
    foreach ($repo in ($repos | Sort-Object -Unique)) {
        try {
            $info = Get-RepoInfo -Repo $repo
        } catch {
            Write-CollectorWarning "Skipped $repo : $($_.Exception.Message)"
            continue
        }
        $name = [System.IO.Path]::GetFileName($repo)
        if (-not $name) { $name = $repo }
        $details = [ordered]@{
            path            = $info.path
            branch          = $info.branch
            dirty           = $info.dirty
            unpushedCommits = $info.unpushedCommits
            stashes         = $info.stashes
        }
        if ($info.remote) { $details['remote'] = $info.remote }
        $item = ConvertTo-MigrationItem -Kind 'repo' -Category 'DataLocations' -Name $name -Source 'git' -Key $repo.ToLowerInvariant() -Details $details
        # Booleans and zero are valid values; ConvertTo-MigrationItem drops only null and empty strings.
        $items += $item
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Git collector failed: $($_.Exception.Message)"
}
