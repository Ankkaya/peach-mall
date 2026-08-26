param(
  [switch]$Reset,
  [switch]$Help
)

$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectDir
$script:ComposeEnvArgs = @()

function Show-Usage {
  Write-Host @"
Usage: .\start-local.ps1 [-Reset]

Starts the five-service local CRUD environment in basic observability mode.
Reads required MinIO credentials from .env.local or the current environment.

Options:
  -Reset    Stop containers and delete local Docker volumes before starting.
            This removes PostgreSQL, Redis, and MinIO local data.
  -Help     Show this help.

Full observability (14 services) is opt-in:
  docker compose -f docker-compose.yaml -f docker-compose.observability.yaml up -d --build
"@
}

if ($Help) {
  Show-Usage
  exit 0
}

function Write-Step {
  param([string]$Message)
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Success {
  param([string]$Message)
  Write-Host "OK: $Message" -ForegroundColor Green
}

function Write-WarningMessage {
  param([string]$Message)
  Write-Host "WARN: $Message" -ForegroundColor Yellow
}

function Fail {
  param([string]$Message)
  throw "ERROR: $Message"
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Fail "Missing required command: docker"
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Fail "Docker is not running or current user cannot access Docker."
}

$script:ComposeMode = $null
docker compose version *> $null
if ($LASTEXITCODE -eq 0) {
  $script:ComposeMode = "plugin"
} elseif (Get-Command docker-compose -ErrorAction SilentlyContinue) {
  $script:ComposeMode = "legacy"
} else {
  Fail "Docker Compose is not available. Install Docker Compose v2 or docker-compose."
}

function Invoke-Compose {
  $composeArgs = @($script:ComposeEnvArgs) + @($args)
  if ($script:ComposeMode -eq "plugin") {
    & docker compose @composeArgs
  } else {
    & docker-compose @composeArgs
  }

  if ($LASTEXITCODE -ne 0) {
    Fail "docker compose command failed: $($args -join ' ')"
  }
}

function Get-ComposeOutput {
  $composeArgs = @($script:ComposeEnvArgs) + @($args)
  $output = if ($script:ComposeMode -eq "plugin") {
    & docker compose @composeArgs
  } else {
    & docker-compose @composeArgs
  }

  if ($LASTEXITCODE -ne 0) {
    Fail "docker compose command failed: $($args -join ' ')"
  }

  return $output
}

function Set-LocalComposeEnvironment {
  if (Test-Path ".env.local") {
    $script:ComposeEnvArgs = @("--env-file", ".env.local")
    Write-Step "Using local Compose environment: .env.local"
    return
  }

  if ([string]::IsNullOrWhiteSpace($env:MINIO_ROOT_USER) -or [string]::IsNullOrWhiteSpace($env:MINIO_ROOT_PASSWORD)) {
    Fail "Missing MinIO credentials. Copy .env.local.example to .env.local, replace MINIO_ROOT_USER and MINIO_ROOT_PASSWORD, then retry."
  }
  Write-Step "Using MINIO_ROOT_USER and MINIO_ROOT_PASSWORD from the current environment."
}

function Show-ServiceLogs {
  param([string]$Service)

  Write-WarningMessage "Recent logs for service '$Service':"
  try {
    Invoke-Compose logs --tail 80 $Service
  } catch {
    Write-WarningMessage "Unable to read logs for $Service"
  }
}

function Wait-ComposeHealth {
  param(
    [string]$Service,
    [int]$TimeoutSeconds = 120
  )

  Write-Step "Waiting for $Service to become healthy..."
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)

  while ([DateTime]::UtcNow -lt $deadline) {
    $containerIdLine = Get-ComposeOutput ps -q $Service | Select-Object -First 1
    $containerId = if ($null -eq $containerIdLine) { "" } else { $containerIdLine.ToString().Trim() }

    if ($containerId) {
      $status = (& docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $containerId 2>$null)
      if ($LASTEXITCODE -eq 0) {
        switch ($status) {
          "healthy" {
            Write-Success "$Service is healthy"
            return
          }
          "running" {
            Write-Success "$Service is running"
            return
          }
          "unhealthy" {
            Show-ServiceLogs $Service
            Fail "$Service is unhealthy"
          }
          "exited" {
            Show-ServiceLogs $Service
            Fail "$Service exited"
          }
          "dead" {
            Show-ServiceLogs $Service
            Fail "$Service is dead"
          }
        }
      }
    }

    Start-Sleep -Seconds 2
  }

  Show-ServiceLogs $Service
  Fail "Timed out waiting for $Service health"
}

function Wait-Http {
  param(
    [string]$Name,
    [string]$Url,
    [int]$TimeoutSeconds = 120
  )

  Write-Step "Checking $Name at $Url..."
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)

  while ([DateTime]::UtcNow -lt $deadline) {
    try {
      Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5 *> $null
      Write-Success "$Name is reachable"
      return
    } catch {
      Start-Sleep -Seconds 2
    }
  }

  Fail "Timed out waiting for $Name at $Url"
}

Set-LocalComposeEnvironment
Write-Step "Starting local development environment..."
Write-Step "Compose mode: $script:ComposeMode"
Write-Step "Observability: basic (5 services). Use the documented overlay command for full mode."

if ($Reset) {
  Write-WarningMessage "-Reset selected: local PostgreSQL, Redis, and MinIO Docker volumes will be deleted."
  Invoke-Compose down -v --remove-orphans
} else {
  Write-Step "Safe mode: preserving existing Docker volumes. Use -Reset to recreate local data."
}

Write-Step "Validating compose configuration..."
Invoke-Compose config *> $null

Write-Step "Starting infrastructure services..."
Invoke-Compose up -d --remove-orphans db redis minio
Wait-ComposeHealth -Service db -TimeoutSeconds 120
Wait-ComposeHealth -Service redis -TimeoutSeconds 120
Wait-ComposeHealth -Service minio -TimeoutSeconds 120

Write-Step "Building backend image..."
Invoke-Compose build backend

Write-Step "Running database migrations..."
Invoke-Compose run --rm backend npx prisma migrate deploy

Write-Step "Seeding initial data..."
Invoke-Compose run --rm backend npx prisma db seed

Write-Step "Starting backend service..."
Invoke-Compose up -d backend
Wait-Http -Name "Backend readiness" -Url "http://localhost:3001/health/ready" -TimeoutSeconds 120

Write-Step "Building and starting frontend service..."
Invoke-Compose up -d --build frontend
Wait-Http -Name "Frontend" -Url "http://localhost:8080" -TimeoutSeconds 120

Write-Host ""
Write-Success "All services are running."
Write-Host "Frontend: http://localhost:8080"
Write-Host "Backend:  http://localhost:3001"
Write-Host "API Docs: http://localhost:3001/api/docs"
Write-Host "MinIO:    http://localhost:9001"
