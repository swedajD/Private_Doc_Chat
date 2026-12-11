$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting API (http://localhost:5155) and Vite dev server (http://localhost:5173)..."
$apiProc = Start-Process -FilePath "dotnet" -ArgumentList "run --project `"$root\src\PrivateDocChat.Api\PrivateDocChat.Api.csproj`"" -PassThru -NoNewWindow
try {
    Push-Location "$root\client"
    if (-not (Test-Path "node_modules")) {
        npm install
    }
    npm run dev
}
finally {
    Pop-Location -ErrorAction SilentlyContinue
    if ($apiProc -and -not $apiProc.HasExited) {
        Stop-Process -Id $apiProc.Id -Force
    }
}
