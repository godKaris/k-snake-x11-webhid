#!/bin/bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-8765}"

if ! command -v python3 >/dev/null 2>&1; then
  printf '%s\n' 'Python 3 is required. Install Python 3, then run this file again.' >&2
  read -r -p 'Press Return to close this window. '
  exit 1
fi

printf 'K-Snake X11 鼠标详情：http://127.0.0.1:%s/\n按 Control+C 停止本地服务器。\n' "$PORT"
exec python3 -I -u -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT"
