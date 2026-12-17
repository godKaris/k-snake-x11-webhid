#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-8765}"
ACTION="${1:-start}"
if [[ ! "$PORT" =~ ^[0-9]{1,5}$ ]] || (( 10#$PORT < 1 || 10#$PORT > 65535 )); then
  printf '%s\n' 'PORT must be an integer between 1 and 65535.' >&2
  exit 1
fi
PORT="$((10#$PORT))"
UNIT="k-snake-x11-webhid@${PORT}.service"
URL="http://127.0.0.1:${PORT}/"
case "$ACTION" in
  start|stop|restart|status|logs|foreground) ;;
  *) printf 'Usage: %s [start|stop|restart|status|logs|foreground]\n' "$0" >&2; exit 2 ;;
esac

if [[ "$ACTION" == foreground ]]; then
  command -v python3 >/dev/null || { printf '%s\n' 'Python 3 is required.' >&2; exit 1; }
  printf 'X11 鼠标详情：%s\n按 Ctrl+C 停止前台服务。\n' "$URL"
  exec python3 -I -u -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT"
fi

command -v systemctl >/dev/null && command -v systemd-run >/dev/null || {
  printf '%s\n' '后台模式需要 systemd；可使用 start.sh foreground 在前台运行。' >&2
  exit 1
}
systemctl --user show-environment >/dev/null || {
  printf '%s\n' '无法连接 systemd 用户服务管理器，请从当前用户的登录会话启动。' >&2
  exit 1
}

start_service() {
  if systemctl --user is-active --quiet "$UNIT"; then
    printf '后台服务已在运行：%s\n' "$URL"
    return
  fi
  local python
  python="$(command -v python3)" || { printf '%s\n' 'Python 3 is required.' >&2; return 1; }
  # A transient user service survives terminal/Claude exits, without enabling login/boot autostart.
  # --collect releases the unit after stopping/failing, so it can be started again cleanly.
  systemd-run --user --collect --service-type=exec --unit="$UNIT" \
    --description='K-Snake X11 local WebHID page' \
    --property=Restart=on-failure --property=RestartSec=2s \
    --property=StartLimitIntervalSec=30s --property=StartLimitBurst=3 \
    --property=NoNewPrivileges=yes \
    -- "$python" -I -u -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT"
  printf '已提交后台启动：%s\n关闭终端不会停止服务。\n' "$URL"
}
stop_service() {
  local load
  load="$(systemctl --user show "$UNIT" --property=LoadState --value 2>/dev/null || true)"
  if [[ -z "$load" || "$load" == not-found ]]; then
    printf '%s\n' '后台服务未运行。'
    return
  fi
  systemctl --user stop "$UNIT"
  printf '%s\n' '后台服务已停止。'
}
case "$ACTION" in
  start) start_service ;;
  stop) stop_service ;;
  restart) stop_service; start_service ;;
  status) systemctl --user status "$UNIT" --no-pager ;;
  logs) journalctl --user --unit="$UNIT" --lines=50 --no-pager ;;
esac
