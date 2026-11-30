# The public website (Next.js). Build from the project folder:
#   docker build -f backend/deploy/website.Dockerfile --build-arg SITE_URL=https://example.in -t vidyaos-website:1.0 .
FROM node:22-alpine
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
COPY frontend/app/package.json app/
COPY frontend/website/package.json website/
RUN npm ci --ignore-scripts
COPY frontend/website website
# The address is written into pages, sitemaps and structured data at build time.
# The website and the app share it, so the app address is left empty.
ARG SITE_URL
ENV NEXT_PUBLIC_SITE_URL=$SITE_URL NEXT_PUBLIC_APP_URL= VIDYAOS_API_URL=http://app:4000 NEXT_TELEMETRY_DISABLED=1
RUN test -n "$SITE_URL" && npm run build -w website
ENV NODE_ENV=production
WORKDIR /src/frontend/website
RUN chown -R node:node .next
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:3000/robots.txt || exit 1
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
