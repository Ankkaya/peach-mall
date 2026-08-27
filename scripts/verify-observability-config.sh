#!/usr/bin/env sh
set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$project_dir"

node --test scripts/verify-observability-config.test.mjs

require_runtime=false
if [ "${1:-}" = "--require-runtime" ]; then
  require_runtime=true
fi

if ! command -v docker >/dev/null 2>&1; then
  if [ "$require_runtime" = true ]; then
    echo "Docker is required for runtime configuration validation." >&2
    exit 1
  fi
  echo "Docker is unavailable; image-native validation was skipped after static checks passed."
  exit 0
fi

export MINIO_ROOT_USER=validation-minio
export MINIO_ROOT_PASSWORD=validation-minio-password-not-for-deployment
export DB_PASSWORD=validation-database-password
export DATABASE_URL=postgresql://postgres:validation-database-password@db:5432/platform_db?schema=public
export FILE_BASE_URL=https://admin.example.com/api
export FILE_PROXY_SIGNING_SECRET=validation-file-proxy-secret-at-least-32-chars
export JWT_SECRET=validation-jwt-secret-at-least-32-characters
export JWT_REFRESH_SECRET=validation-refresh-secret-at-least-32-characters
export REDIS_PASSWORD=validation-redis-password
export MINIO_ACCESS_KEY=validation-minio
export MINIO_SECRET_KEY=validation-minio-password-not-for-deployment
export CORS_ORIGINS=https://admin.example.com
export INTERNAL_METRICS_TOKEN=validation-metrics-token-at-least-32-chars
export GRAFANA_WEBHOOK_TOKEN=validation-webhook-token-at-least-32-chars
export LOG_EXPORT_DOWNLOAD_SECRET=validation-export-token-at-least-32-chars
export GRAFANA_ADMIN_USER=validation-admin
export GRAFANA_ADMIN_PASSWORD=validation-grafana-password-at-least-32-chars
export GRAFANA_DOMAIN=admin.example.com
export PUBLIC_BASE_URL=https://admin.example.com
export FARO_ALLOWED_ORIGINS=https://admin.example.com

docker compose -f docker-compose.yaml -f docker-compose.production.yaml config >/dev/null
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml \
  -f docker-compose.production.yaml -f docker-compose.observability.production.yaml config >/dev/null

docker run --rm \
  -v "$project_dir/observability/prometheus:/config:ro" \
  --entrypoint /bin/promtool \
  prom/prometheus:v3.4.1 check config /config/prometheus.yml

docker run --rm \
  -v "$project_dir/observability/loki/config.yaml:/etc/loki/config.yaml:ro" \
  grafana/loki:3.5.1 \
  -config.file=/etc/loki/config.yaml -verify-config=true

docker run --rm \
  -v "$project_dir/observability/tempo/config.yaml:/etc/tempo/config.yaml:ro" \
  grafana/tempo:2.8.1 \
  -config.file=/etc/tempo/config.yaml -config.verify=true

docker run --rm \
  -v "$project_dir/observability/alloy/config.alloy:/etc/alloy/config.alloy:ro" \
  --entrypoint /bin/alloy \
  grafana/alloy:v1.9.1 fmt --test /etc/alloy/config.alloy

nginx_validation_dir=$(mktemp -d)
trap 'rm -rf "$nginx_validation_dir"' EXIT HUP INT TERM
mkdir -p "$nginx_validation_dir/basic/generated" "$nginx_validation_dir/full/generated"

OBSERVABILITY_MODE=basic \
FARO_ORIGIN_MAP_OUTPUT="$nginx_validation_dir/basic/00-faro-origin-map.conf" \
  sh frontend/docker-entrypoint.d/40-faro-origin-map.sh
OBSERVABILITY_MODE=basic \
OBSERVABILITY_LOCATIONS_OUTPUT="$nginx_validation_dir/basic/generated/observability-locations.conf" \
  sh frontend/docker-entrypoint.d/50-observability-locations.sh
docker run --rm \
  --add-host backend:127.0.0.1 \
  -v "$project_dir/frontend/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$nginx_validation_dir/basic/00-faro-origin-map.conf:/etc/nginx/conf.d/00-faro-origin-map.conf:ro" \
  -v "$nginx_validation_dir/basic/generated:/etc/nginx/generated:ro" \
  nginx:alpine nginx -t

OBSERVABILITY_MODE=full \
FARO_ALLOWED_ORIGINS=https://admin.example.com \
FARO_ORIGIN_MAP_OUTPUT="$nginx_validation_dir/full/00-faro-origin-map.conf" \
  sh frontend/docker-entrypoint.d/40-faro-origin-map.sh
OBSERVABILITY_MODE=full \
OBSERVABILITY_LOCATIONS_OUTPUT="$nginx_validation_dir/full/generated/observability-locations.conf" \
  sh frontend/docker-entrypoint.d/50-observability-locations.sh
docker run --rm \
  --add-host backend:127.0.0.1 \
  --add-host grafana:127.0.0.1 \
  --add-host alloy:127.0.0.1 \
  -v "$project_dir/frontend/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$nginx_validation_dir/full/00-faro-origin-map.conf:/etc/nginx/conf.d/00-faro-origin-map.conf:ro" \
  -v "$nginx_validation_dir/full/generated:/etc/nginx/generated:ro" \
  nginx:alpine nginx -t

echo "Observability static, Compose and image-native configuration checks passed."
