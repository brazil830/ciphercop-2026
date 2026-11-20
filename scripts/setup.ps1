$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$venv = Join-Path $root "backend\.venv"
if (-not (Test-Path (Join-Path $venv "Scripts\python.exe"))) {
    python -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw "venv creation failed" }
}
$py = Join-Path $venv "Scripts\python.exe"
& $py -m pip install --disable-pip-version-check -q -e "backend[dev,ml]"
if ($LASTEXITCODE -ne 0) { throw "pip install failed" }

$envFile = Join-Path $root ".env"
if (-not (Test-Path $envFile)) {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = [Convert]::ToBase64String($bytes)
    (Get-Content (Join-Path $root ".env.example")) -replace '^SECRET_KEY=.*', "SECRET_KEY=$secret" | Set-Content $envFile
    Write-Host "Created .env with a generated SECRET_KEY"
}

if (Test-Path (Join-Path $root "frontend\package.json")) {
    Push-Location (Join-Path $root "frontend")
    npm install
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "npm install failed" }
    Pop-Location
}
Write-Host "Setup complete."
