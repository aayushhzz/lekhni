#!/usr/bin/env sh
set -eu

PORT="${PORT:-5173}"
TTS_PORT="${TTS_PORT:-5055}"
export PORT TTS_PORT

TTS_PID=""
WEB_PID=""

cleanup() {
  if [ -n "${WEB_PID}" ] && kill -0 "${WEB_PID}" 2>/dev/null; then
    kill -TERM "${WEB_PID}" 2>/dev/null || true
  fi
  if [ -n "${TTS_PID}" ] && kill -0 "${TTS_PID}" 2>/dev/null; then
    kill -TERM "${TTS_PID}" 2>/dev/null || true
  fi
}

trap cleanup INT TERM

if [ -x /opt/venv/bin/python ] && [ -f scripts/tts_server.py ]; then
  echo "Starting edge-tts worker on port ${TTS_PORT}..."
  /opt/venv/bin/python scripts/tts_server.py &
  TTS_PID=$!
else
  echo "edge-tts worker not active (running with browser/WASM voice fallback)."
fi

echo "Starting Lekhni web preview on 0.0.0.0:${PORT}..."
npx vite preview --host 0.0.0.0 --port "${PORT}" &
WEB_PID=$!

wait "${WEB_PID}"
STATUS=$?
cleanup
wait 2>/dev/null || true
exit "${STATUS}"
