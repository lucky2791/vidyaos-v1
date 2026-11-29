# VidyaOS — one image runs the API, serves the PWA, and (as a second container) the worker.
# Build from the project folder, because both folders are needed:
#   docker build -f backend/Dockerfile -t vidyaos:1.0 .
FROM node:22-alpine AS build
WORKDIR /src/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --ignore-scripts
COPY backend/tsconfig.json ./
COPY backend/src src
COPY backend/migrations migrations
RUN npm run build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
COPY frontend/app/package.json app/
COPY frontend/website/package.json website/
RUN npm ci --ignore-scripts
COPY frontend/app app
ARG VITE_DEMO_MODE=false
ENV VITE_DEMO_MODE=$VITE_DEMO_MODE
RUN npm run build -w app

FROM node:22-alpine AS deps
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000 SERVE_WEB_DIST=/app/web
WORKDIR /app/backend
COPY --from=deps /app/backend/node_modules ./node_modules
COPY --from=build /src/backend/dist ./dist
COPY --from=build /src/backend/package.json ./package.json
COPY --from=build /src/frontend/app/dist /app/web
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
# Apply migrations, then start. (Migrations are idempotent and safe to run on every start.)
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/main.js"]
