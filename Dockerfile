# Build stage: install dependencies and build the Vite app into dist/.
FROM node:22-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# .dockerignore keeps .env files, node_modules and dist/ out of the context,
# so no key or local config can reach the bundle.
COPY . .
RUN npm run build

# Runtime stage: only the built files and a small static server. No dev server, no secrets.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000

COPY --from=build /app/dist ./dist
COPY server.mjs ./

USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
