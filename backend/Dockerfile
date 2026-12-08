# VidyaOS API & Worker — builds and runs the standalone backend service.
# Build from the repository root:
#   docker build -t vidyaos:1.0 .
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src src
COPY migrations migrations
RUN npm run build

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /src/dist ./dist
COPY --from=build /src/package.json ./package.json
RUN mkdir -p /data/storage && chown -R node:node /app /data/storage
USER node
EXPOSE 8567
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8567/api/health || exit 1
# Apply migrations, then start. (Migrations are idempotent and safe to run on every start.)
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/main.js"]
