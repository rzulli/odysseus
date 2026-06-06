#Requires -Version 5.1
<#
  Jabuti Odysseus launcher.

  One command surface for the common Windows+Docker workflow:
    .\jabuti-odysseus.ps1 start
    .\jabuti-odysseus.ps1 stop
    .\jabuti-odysseus.ps1 status
    .\jabuti-odysseus.ps1 doctor

  Default behavior for this workspace:
    - uses the NVIDIA Compose overlay
    - keeps Odysseus on loopback
    - bypasses auth for local use
    - preserves a fixed admin password in .env if one is already set

  This script does not touch your data volumes.
#>

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet("start", "stop", "status", "doctor")]
    [string]$Command = "start",

    [string]$ProjectRoot
)

$ErrorActionPreference = "Stop"
if ([string]::IsNullOrWhiteSpace($ProjectRoot)) {
    $ProjectRoot = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
}
Set-Location -LiteralPath $ProjectRoot

$ComposeFiles = @("docker-compose.yml", "docker/gpu.nvidia.yml")
$EnvPath = Join-Path $ProjectRoot ".env"
$DataDir = Join-Path $ProjectRoot "data"
$ReportsDir = Join-Path $ProjectRoot "logs"
$AdminPasswordFallback = "change_me_before_first_boot"

function Write-Section([string]$Message) {
    Write-Host ""
    Write-Host ("==> " + $Message) -ForegroundColor Cyan
}

function Fail([string]$Message) {
    Write-Host ""
    Write-Host ("ERROR: " + $Message) -ForegroundColor Red
    exit 1
}

function Get-EnvMap {
    $map = @{}
    if (Test-Path -LiteralPath $EnvPath) {
        foreach ($line in Get-Content -LiteralPath $EnvPath) {
            $trim = $line.Trim()
            if (-not $trim -or $trim.StartsWith("#") -or -not ($trim -match "=")) { continue }
            $idx = $trim.IndexOf("=")
            if ($idx -lt 1) { continue }
            $key = $trim.Substring(0, $idx).Trim()
            $val = $trim.Substring($idx + 1).Trim()
            $map[$key] = $val
        }
    }
    return $map
}

function Set-EnvValue([hashtable]$Map, [string]$Key, [string]$Value) {
    $Map[$Key] = $Value
}

function Save-EnvMap([hashtable]$Map) {
    $ordered = @(
        "AUTH_ENABLED",
        "LOCALHOST_BYPASS",
        "ODYSSEUS_ADMIN_USER",
        "ODYSSEUS_ADMIN_PASSWORD",
        "APP_BIND",
        "APP_PORT",
        "COMPOSE_FILE"
    )

    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($k in $ordered) {
        if ($Map.ContainsKey($k)) {
            $lines.Add("$k=$($Map[$k])")
        }
    }

    foreach ($k in ($Map.Keys | Where-Object { $_ -notin $ordered } | Sort-Object)) {
        $lines.Add("$k=$($Map[$k])")
    }

    Set-Content -LiteralPath $EnvPath -Value $lines -Encoding utf8
}

function Ensure-Jabuti-Env {
    $envMap = Get-EnvMap
    if (-not $envMap.ContainsKey("ODYSSEUS_ADMIN_USER")) {
        Set-EnvValue $envMap "ODYSSEUS_ADMIN_USER" "admin"
    }
    if (-not $envMap.ContainsKey("ODYSSEUS_ADMIN_PASSWORD") -or [string]::IsNullOrWhiteSpace($envMap["ODYSSEUS_ADMIN_PASSWORD"])) {
        Set-EnvValue $envMap "ODYSSEUS_ADMIN_PASSWORD" $AdminPasswordFallback
    }

    # Local, single-user convenience mode.
    Set-EnvValue $envMap "AUTH_ENABLED" "true"
    Set-EnvValue $envMap "LOCALHOST_BYPASS" "true"
    Set-EnvValue $envMap "APP_BIND" "127.0.0.1"
    if (-not $envMap.ContainsKey("APP_PORT") -or [string]::IsNullOrWhiteSpace($envMap["APP_PORT"])) {
        Set-EnvValue $envMap "APP_PORT" "7000"
    }
    Set-EnvValue $envMap "COMPOSE_FILE" "docker-compose.yml;docker/gpu.nvidia.yml"

    Save-EnvMap $envMap
}

function Test-DockerAvailable {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Fail "Docker CLI was not found on PATH."
    }
}

function Get-ComposeArgs {
    return @("-f", $ComposeFiles[0], "-f", $ComposeFiles[1])
}

function Get-ContainerGpuStatus {
    $probe = "docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi"
    try {
        $out = & docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi 2>&1
        [pscustomobject]@{
            Command = $probe
            Success = ($LASTEXITCODE -eq 0)
            Output = $out
        }
    } catch {
        [pscustomobject]@{
            Command = $probe
            Success = $false
            Output = $_.Exception.Message
        }
    }
}

function Start-Odysseus {
    Test-DockerAvailable
    Ensure-Jabuti-Env
    if (-not (Test-Path -LiteralPath $DataDir)) {
        New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
    }

    Write-Section "Starting Odysseus with GPU overlay and local bypass"
    Write-Host "Using compose files:"
    $ComposeFiles | ForEach-Object { Write-Host ("  - " + $_) }
    Write-Host ""
    & docker.exe compose -f docker-compose.yml -f docker/gpu.nvidia.yml up -d --build
    if ($LASTEXITCODE -ne 0) { Fail "docker compose failed." }
    Write-Host ""
    Write-Host "Odysseus is starting at http://127.0.0.1:7000"
}

function Stop-Odysseus {
    Test-DockerAvailable
    Write-Section "Stopping Odysseus stack"
    & docker.exe compose -f docker-compose.yml -f docker/gpu.nvidia.yml down
    if ($LASTEXITCODE -ne 0) { Fail "docker compose failed." }
}

function Show-Status {
    Test-DockerAvailable
    Write-Section "Compose status"
    & docker.exe compose -f docker-compose.yml -f docker/gpu.nvidia.yml ps
    if ($LASTEXITCODE -ne 0) { Fail "docker compose failed." }
}

function Run-Doctor {
    Test-DockerAvailable
    Ensure-Jabuti-Env
    Write-Section "Doctor"

    $envMap = Get-EnvMap
    Write-Host "Env file: $EnvPath"
    Write-Host ("AUTH_ENABLED= " + $envMap["AUTH_ENABLED"])
    Write-Host ("LOCALHOST_BYPASS= " + $envMap["LOCALHOST_BYPASS"])
    Write-Host ("COMPOSE_FILE= " + $envMap["COMPOSE_FILE"])
    Write-Host ""

    Write-Host "Host GPU:"
    try {
        & nvidia-smi
    } catch {
        Write-Host "nvidia-smi failed: $($_.Exception.Message)" -ForegroundColor Yellow
    }

    Write-Host ""
    Write-Host "Container GPU probe:"
    $probe = Get-ContainerGpuStatus
    Write-Host $probe.Output
    Write-Host ""
    Write-Host ("GPU_VISIBLE_IN_GENERIC_CONTAINER: " + ($(if ($probe.Success) { "YES" } else { "NO" })))

    Write-Host ""
    Write-Host "Compose config:"
    & docker.exe compose -f docker-compose.yml -f docker/gpu.nvidia.yml config
    if ($LASTEXITCODE -ne 0) { Fail "docker compose failed." }
}

switch ($Command) {
    "start" { Start-Odysseus }
    "stop"  { Stop-Odysseus }
    "status" { Show-Status }
    "doctor" { Run-Doctor }
}
