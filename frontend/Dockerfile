FROM node:22-alpine AS deps
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY app/package.json ./app/
COPY website/package.json ./website/
RUN npm ci && mkdir -p /workspace/website/node_modules

FROM deps AS build-website
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3058
ARG NEXT_PUBLIC_APP_URL=
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
ENV NEXT_TELEMETRY_DISABLED=1
COPY website ./website
RUN npm run build -w website

FROM deps AS build-app
COPY app ./app
RUN npm run build -w app

FROM node:22-alpine AS runtime
RUN apk add --no-cache nginx && rm -f /etc/nginx/http.d/default.conf
WORKDIR /workspace
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV VIDYAOS_API_URL=http://localhost:8567

COPY --from=deps /workspace/package.json ./package.json
COPY --from=deps /workspace/node_modules ./node_modules
COPY --from=build-website /workspace/website/package.json ./website/package.json
COPY --from=build-website /workspace/website/next.config.mjs ./website/next.config.mjs
COPY --from=build-website /workspace/website/public ./website/public
COPY --from=build-website /workspace/website/content ./website/content
COPY --from=build-website /workspace/website/.next ./website/.next
COPY --from=build-website /workspace/website/node_modules ./website/node_modules

COPY --from=build-app /workspace/app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/http.d/default.conf
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

WORKDIR /workspace/website
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=3 --start-period=15s \
  CMD node -e "Promise.all([fetch('http://127.0.0.1:3058/robots.txt'),fetch('http://127.0.0.1:80/login')]).then(rs=>process.exit(rs.every(r=>r.ok)?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/docker-entrypoint.sh"]
