# VidyaOS — one image runs the API, serves the PWA, and (as a second container) the worker.
# Build:  docker build -t vidyaos:1.0 .
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts
COPY apps/api apps/api
COPY apps/web apps/web
ARG VITE_DEMO_MODE=false
ENV VITE_DEMO_MODE=$VITE_DEMO_MODE
RUN npm run build -w apps/api && npm run build -w apps/web

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --ignore-scripts -w apps/api

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000 SERVE_WEB_DIST=/app/web
WORKDIR /app/apps/api
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/package.json ./package.json
COPY --from=build /src/apps/web/dist /app/web
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
# Apply migrations, then start. (Migrations are idempotent and safe to run on every start.)
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/main.js"]
