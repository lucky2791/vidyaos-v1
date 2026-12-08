#!/bin/sh
set -eu

export PORT=3058
export HOSTNAME=127.0.0.1
export VIDYAOS_API_URL="${VIDYAOS_API_URL:-http://vidyaos-app-1:8567}"

node /workspace/node_modules/next/dist/bin/next start -p 3058 -H 127.0.0.1 &
NEXT_PID=$!

cleanup() {
  kill -TERM "$NEXT_PID" 2>/dev/null || true
  nginx -s quit 2>/dev/null || true
}
trap 'cleanup; exit 0' TERM INT

i=0
while [ "$i" -lt 30 ]; do
  if node -e "fetch('http://127.0.0.1:3058/robots.txt').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    break
  fi
  if ! kill -0 "$NEXT_PID" 2>/dev/null; then
    echo "Next.js exited prematurely" >&2
    exit 1
  fi
  i=$((i + 1))
  sleep 0.5
done

nginx -g "daemon off;" &
NGINX_PID=$!

while kill -0 "$NEXT_PID" 2>/dev/null && kill -0 "$NGINX_PID" 2>/dev/null; do
  sleep 2
done

cleanup
wait "$NEXT_PID" "$NGINX_PID" 2>/dev/null || true
exit 1
