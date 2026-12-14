#Requires -Version 5.1
<#
.SYNOPSIS
    RusNet's run menu: 1) Release  2) Run  3) Quit  (the MindAttic standard, MAT-T279, MAT-T564).

.DESCRIPTION
    Copied from MindAttic.Agency\shared\templates\run.ps1 (Write-RunPs1 in deploy-lib.ps1). run.bat beside it
    (Write-RunBat) opens the same menu on a double-click. Everything else lives in deploy-lib.ps1's Invoke-AppRun:
      1) Release  build Release and deploy it to <Release folder>\<repo> (what /release does)
      2) Run      the deployed copy, started the way a double-click would start it
      3) Quit
    12 is Release, then Run. -RunDebug (not on the menu) runs the repo's own Debug build: .NET from bin in this
    console (extra arguments pass through), Unity/Unreal in the editor. Debug is never deployed.

    Finding deploy-lib.ps1, first match wins:
      1. $env:MINDATTIC_DEPLOY_LIB, the full path of a deploy-lib.ps1 (a dev copy, or a workspace elsewhere)
      2. walking up from this folder, at each ancestor <dir>:
           <dir>\MindAttic.Agency\shared\deploy-lib.ps1           (the canonical copy, current with main)
           <dir>\mindattic-agent-standard\shared\deploy-lib.ps1   (the workspace-root mirror; lags until
                                                                    sync-workspace-copy.ps1 runs)
      3. the same two under the workspace root: $env:MINDATTIC_WORKSPACE, else Workspace in
         %LOCALAPPDATA%\MindAttic\Setup\setup.json, else D:\Projects\MindAttic (repos in another workspace root,
         e.g. D:\Projects\GunGreenEyes)

    The repo's own differences go in the override block below (or in .agent\run.json; this block's keys win).

.EXAMPLE
    .\run.ps1                    the menu
    .\run.ps1 -Redeploy -RunDebug --level 3     (a pass-through spelled like a common parameter, e.g. --verbose,
                                                 is taken by PowerShell itself; put it in DebugArgs instead)
    .\run.ps1 -RunRelease                       Run: the installed copy, no build
    .\run.ps1 -Redeploy -RunRelease             Deploy & Run
    .\run.ps1 -Redeploy -DryRun  print what would be built and launched, do nothing
#>
param(
    [switch]$Redeploy,
    [switch]$RunDebug,
    [switch]$RunRelease,
    [switch]$DryRun,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$AppArgs = @()
)
$ErrorActionPreference = 'Stop'

# The override block (see deploy-lib.ps1's header for each key). RusNet is one app over a Python scanner. Release puts
# both in <Release folder>\RusNet:
#   RusNet.Electron.exe  the RusNet app (app\, the MindAttic Electron kit) and Electron's runtime files beside it
#   rusnet\              a copy of this repo's Python package; the app runs `python -m rusnet` from the exe's folder
#   Python\              a venv with rusnet installed (interfaces extra), whose python the app prefers, and the
#                        rusnet.bat CLI launcher; built in place, so a redeploy keeps it (Keep) and only reinstalls it
#                        when the Python sources changed
# The app is rebuilt only when app\ changed: npm ci when package.json, the lockfile or kit\ is newer than
# node_modules, then the kit's release when anything in app\ is newer than its output (artifacts\Release).
# Run Debug isn't on the menu for this kind; `npm run dev` in app\ runs the app against this checkout's rusnet\.
$Override = @{
    Plan      = @{
        Kind  = 'outscript'
        Param = 'Out'
        Script = {
            param([string]$Out)
            $ErrorActionPreference = 'Continue'   # npm and vite write progress to stderr; exit codes decide
            $app = "$PSScriptRoot\app"
            $release = "$PSScriptRoot\artifacts\Release\RusNet.Electron"
            $newest = { param($items) ($items | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).LastWriteTimeUtc }
            $deps = @(Get-Item "$app\package.json", "$app\package-lock.json") + @(Get-ChildItem "$app\kit" -File)
            $installed = "$app\node_modules\.package-lock.json"
            Push-Location $app
            try {
                if (-not (Test-Path $installed) -or (Get-Item $installed).LastWriteTimeUtc -lt (& $newest $deps)) {
                    Write-Host '  npm ci (app)' -ForegroundColor Cyan
                    npm ci | Out-Host
                    if ($LASTEXITCODE) { throw "npm ci failed ($LASTEXITCODE)" }
                }
                $sources = @(Get-ChildItem $app -Recurse -File | Where-Object { $_.FullName -notmatch '\\(node_modules|dist|artifacts)\\' })
                $exe = Join-Path $release 'RusNet.Electron.exe'
                if ((Test-Path $exe) -and (Get-Item $exe).LastWriteTimeUtc -ge (& $newest $sources)) {
                    Write-Host "  RusNet app up to date: $release" -ForegroundColor DarkGray
                } else {
                    Write-Host '  npm run release (app)' -ForegroundColor Cyan
                    npm run release | Out-Host
                    if ($LASTEXITCODE) { throw "npm run release failed ($LASTEXITCODE)" }
                }
            } finally { Pop-Location }
            robocopy $release $Out /E /NFL /NDL /NJH /NJS | Out-Null
            if ($LASTEXITCODE -ge 8) { throw "robocopy $release -> $Out failed ($LASTEXITCODE)" }
            $global:LASTEXITCODE = 0
        }
    }
    Exe       = 'RusNet.Electron.exe'
    Keep      = @('Python')
    PreBuild  = {
        param($Config, $Out)
        robocopy "$PSScriptRoot\rusnet" (Join-Path $Out 'rusnet') /MIR /NFL /NDL /NJH /NJS /XD __pycache__ | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "robocopy rusnet -> $Out failed ($LASTEXITCODE)" }
        $global:LASTEXITCODE = 0
    }
    PostBuild = {
        param($Config, $Out)
        $pyDir = Join-Path $Out 'Python'
        $venv = Join-Path $pyDir '.venv'
        $venvPy = Join-Path $venv 'Scripts\python.exe'
        $stamp = Join-Path $pyDir '.installed'
        Remove-Item (Join-Path $pyDir 'rusnet-desktop.bat') -ErrorAction SilentlyContinue
        $sources = @(Get-ChildItem "$PSScriptRoot\rusnet" -Recurse -File | Where-Object { $_.FullName -notmatch '\\__pycache__\\' }) +
            @(Get-Item "$PSScriptRoot\pyproject.toml", "$PSScriptRoot\requirements.txt" -ErrorAction SilentlyContinue)
        $newest = ($sources | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).LastWriteTimeUtc
        if ((Test-Path $venvPy) -and (Test-Path $stamp) -and (Get-Item $stamp).LastWriteTimeUtc -ge $newest) {
            Write-Host "  Python side up to date: $pyDir" -ForegroundColor DarkGray
            return
        }
        $py = if (Get-Command py -ErrorAction SilentlyContinue) { @('py', '-3') } elseif (Get-Command python -ErrorAction SilentlyContinue) { @('python') }
        if (-not $py) { throw 'Python 3.9+ is required for the Python side; install it (winget install Python.Python.3.12) and redeploy.' }
        if (Test-Path $venv) { Remove-Item -Recurse -Force $venv }
        Write-Host "  Python side -> $pyDir" -ForegroundColor Cyan
        & $py[0] @($py | Select-Object -Skip 1) -m venv $venv
        if ($LASTEXITCODE) { throw "python -m venv failed ($LASTEXITCODE)" }
        & $venvPy -m pip install --upgrade pip | Out-Host
        & $venvPy -m pip install --upgrade "$PSScriptRoot[interfaces]" | Out-Host
        if ($LASTEXITCODE) { throw "pip install rusnet failed ($LASTEXITCODE)" }
        Set-Content (Join-Path $pyDir 'rusnet.bat') "@echo off`r`n`"$venvPy`" -m rusnet %*" -Encoding ASCII
        Get-Date -Format o | Set-Content $stamp -Encoding ASCII
    }
}

function Find-DeployLib {
    if ($env:MINDATTIC_DEPLOY_LIB -and (Test-Path -LiteralPath $env:MINDATTIC_DEPLOY_LIB)) { return $env:MINDATTIC_DEPLOY_LIB }
    $roots = @()
    $d = $PSScriptRoot
    while ($d) { $roots += $d; $d = Split-Path -Parent $d }
    $setup = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'MindAttic\Setup\setup.json' }
    $ws = $env:MINDATTIC_WORKSPACE
    if (-not $ws -and $setup -and (Test-Path -LiteralPath $setup)) { try { $ws = (Get-Content -LiteralPath $setup -Raw | ConvertFrom-Json).Workspace } catch { } }
    $roots += if ($ws) { $ws } else { 'D:\Projects\MindAttic' }
    foreach ($r in $roots) {
        foreach ($rel in 'MindAttic.Agency\shared\deploy-lib.ps1', 'mindattic-agent-standard\shared\deploy-lib.ps1') {
            $p = Join-Path $r $rel
            if (Test-Path -LiteralPath $p) { return $p }
        }
    }
    throw 'deploy-lib.ps1 not found: clone MindAttic.Agency beside this repo, or set MINDATTIC_DEPLOY_LIB to its path.'
}

. (Find-DeployLib)
Invoke-AppRun -Repo $PSScriptRoot -Redeploy:$Redeploy -RunDebug:$RunDebug -RunRelease:$RunRelease -DryRun:$DryRun `
    -AppArgs $AppArgs -Override $Override
