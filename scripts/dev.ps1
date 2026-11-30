param(
    [switch]$Reset,
    [switch]$NoReset
)
# Starts the backend (uvicorn :8000) and frontend (vite :5173) in separate windows.
# Preserves the existing demo database by default; pass -Reset to wipe and reseed from scratch.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) { throw "Run scripts/setup.ps1 first." }

$dbPath = Join-Path $root "backend\data\ciphercop.db"
if (($Reset -and -not $NoReset) -or (-not (Test-Path $dbPath))) {
    & (Join-Path $root "scripts\reset_demo.ps1")
}

$backend = Start-Process -FilePath $py -ArgumentList "-m", "uvicorn", "app.main:app", "--port", "8000" `
    -WorkingDirectory (Join-Path $root "backend") -PassThru
$frontend = Start-Process -FilePath "npm.cmd" -ArgumentList "run", "dev" -WorkingDirectory (Join-Path $root "frontend") -PassThru
Write-Host "UI       http://localhost:5173 (dev, pid $($frontend.Id)); after 'npm run build' the backend also serves it at http://localhost:8000"
Write-Host "API docs http://localhost:8000/api/v1/docs (backend pid $($backend.Id))"
Write-Host "Demo accounts: operator / field_officer / supervisor / admin (passwords: DEMO_*_PASSWORD in .env)."
Write-Host "Stop with: Stop-Process -Id $($backend.Id),$($frontend.Id)"
