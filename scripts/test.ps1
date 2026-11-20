$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

& (Join-Path $root "backend\.venv\Scripts\python.exe") -m pytest backend/tests -q
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (Test-Path (Join-Path $root "frontend\package.json")) {
    Push-Location (Join-Path $root "frontend")
    npm test -- --run
    if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
    npm run build
    $code = $LASTEXITCODE
    Pop-Location
    exit $code
}
