#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting API (http://localhost:5155) and Vite dev server (http://localhost:5173)..."
dotnet run --project "$ROOT_DIR/src/PrivateDocChat.Api/PrivateDocChat.Api.csproj" &
API_PID=$!

cleanup() {
  if kill -0 "$API_PID" 2>/dev/null; then
    kill "$API_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

cd "$ROOT_DIR/client"
if [ ! -d "node_modules" ]; then
  npm install
fi
npm run dev
