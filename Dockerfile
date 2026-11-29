# Build stage: install dependencies and build the Vite app into dist/.
FROM node:22-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# .dockerignore keeps .env files, node_modules and dist/ out of the context,
# so no key or local config can reach the bundle.
COPY . .
RUN npm run build

# Runtime stage: the built app, a small static server, and the voice server. No dev server, no keys.
FROM node:22-slim
WORKDIR /app

# Python venv for the edge-tts voice server (free neural voices, no key).
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir edge-tts

ENV NODE_ENV=production PORT=3000 TTS_PORT=5055

COPY --from=build /app/dist ./dist
COPY server.mjs start.sh ./
COPY scripts/tts_server.py ./scripts/

USER node
EXPOSE 3000 5055
CMD ["sh", "start.sh"]
