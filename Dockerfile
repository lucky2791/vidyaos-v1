# VidyaOS — one image runs the API, serves the PWA, and (as a second container) the worker.
# Build:  docker build -t vidyaos:1.0 .
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/app/package.json frontend/app/
COPY frontend/website/package.json frontend/website/
RUN npm ci --ignore-scripts
COPY backend backend
COPY frontend/app frontend/app
ARG VITE_DEMO_MODE=false
ENV VITE_DEMO_MODE=$VITE_DEMO_MODE
RUN npm run build -w backend && npm run build -w frontend/app

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/app/package.json frontend/app/
COPY frontend/website/package.json frontend/website/
RUN npm ci --omit=dev --ignore-scripts -w backend

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000 SERVE_WEB_DIST=/app/web
WORKDIR /app/backend
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=build /src/backend/dist ./dist
COPY --from=build /src/backend/package.json ./package.json
COPY --from=build /src/frontend/app/dist /app/web
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
# Apply migrations, then start. (Migrations are idempotent and safe to run on every start.)
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/main.js"]
