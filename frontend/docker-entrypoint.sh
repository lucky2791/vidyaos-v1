#!/bin/sh
set -eu

export PORT=3058
export HOSTNAME=127.0.0.1
export VIDYAOS_API_URL="${VIDYAOS_API_URL:-http://localhost:8567}"

if [ -n "${VIDYAOS_API_URL}" ] && grep -q 'http://localhost:8567' /etc/nginx/http.d/default.conf; then
  API_HOST="${VIDYAOS_API_URL#http://}"
  API_HOST="${API_HOST#https://}"
  API_HOST="${API_HOST%%/*}"
  sed -i "s|http://localhost:8567|${VIDYAOS_API_URL}|g" /etc/nginx/http.d/default.conf
  sed -i "s|api_host localhost:8567;|api_host ${API_HOST};|g" /etc/nginx/http.d/default.conf
fi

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
