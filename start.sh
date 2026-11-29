#!/bin/sh
# Runs inside the Docker image: the voice server (edge-tts, port 5055) and the app (port 3000).
set -eu

export PORT="${PORT:-3000}"
export TTS_PORT="${TTS_PORT:-5055}"

if [ -x /opt/venv/bin/python ] && [ -f scripts/tts_server.py ]; then
  /opt/venv/bin/python scripts/tts_server.py &
  TTS_PID=$!
  trap 'kill "$TTS_PID" 2>/dev/null || true' INT TERM EXIT
fi

exec node server.mjs
