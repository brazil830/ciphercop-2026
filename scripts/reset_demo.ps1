$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) { throw "Run scripts/setup.ps1 first." }

# Regenerate the (idempotent) synthetic fixtures, then reset DB + media and reseed demo users.
& $py (Join-Path $root "scripts\make_fixtures.py")
if ($LASTEXITCODE -ne 0) { throw "make_fixtures failed" }
Push-Location (Join-Path $root "backend")
try {
    & $py (Join-Path $root "scripts\reset_demo.py")
    if ($LASTEXITCODE -ne 0) { throw "reset_demo failed (is the backend still running?)" }
} finally { Pop-Location }
