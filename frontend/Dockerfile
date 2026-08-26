# syntax=docker/dockerfile:1.7
FROM node:20-alpine AS build
WORKDIR /app
ENV NODE_OPTIONS=--max-old-space-size=1536
RUN corepack enable && corepack prepare pnpm@10.26.2 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
ARG VITE_MODE=production
ARG VITE_OBSERVABILITY_MODE=basic
ARG VITE_FARO_ENABLED=false
ARG VITE_FARO_URL=
ARG VITE_FARO_ALLOWED_ORIGINS=
ARG VITE_FARO_APP_NAME=platform-template-frontend
ARG VITE_APP_ENV=production
ARG VITE_APP_VERSION=unknown
ARG VITE_OBSERVABILITY_TENANT_APP_ID=
ARG VITE_OBSERVABILITY_PLATFORM_APP_ID=
ARG VITE_GRAFANA_BASE_URL=
ARG VITE_GRAFANA_ALLOWED_ORIGINS=
ARG SOURCE_MAP_UPLOAD_ENABLED=false
ARG SOURCE_MAP_MINIO_ENDPOINT=
ARG SOURCE_MAP_MINIO_BUCKET=
ARG SOURCE_MAP_MINIO_REGION=us-east-1
COPY . .
RUN --mount=type=secret,id=source_map_minio_access_key \
    --mount=type=secret,id=source_map_minio_secret_key \
    export SOURCE_MAP_MINIO_ACCESS_KEY="$(test -f /run/secrets/source_map_minio_access_key && cat /run/secrets/source_map_minio_access_key || true)"; \
    export SOURCE_MAP_MINIO_SECRET_KEY="$(test -f /run/secrets/source_map_minio_secret_key && cat /run/secrets/source_map_minio_secret_key || true)"; \
    pnpm build --mode "${VITE_MODE}"; \
    unset SOURCE_MAP_MINIO_ACCESS_KEY SOURCE_MAP_MINIO_SECRET_KEY; \
    test -z "$(find dist -type f -name '*.map' -print -quit)"

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 docker-entrypoint.d/40-faro-origin-map.sh /docker-entrypoint.d/40-faro-origin-map.sh
COPY --chmod=755 docker-entrypoint.d/50-observability-locations.sh /docker-entrypoint.d/50-observability-locations.sh
RUN sed -i 's/\r$//' \
    /docker-entrypoint.d/40-faro-origin-map.sh \
    /docker-entrypoint.d/50-observability-locations.sh
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
