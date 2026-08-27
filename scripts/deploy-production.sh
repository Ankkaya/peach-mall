#!/usr/bin/env bash
set -Eeuo pipefail

deploy_ref="${DEPLOY_REF:-main}"
project_dir="${TARGET_DIR:-$(pwd)}"
deploy_state_dir="$project_dir/.deploy"
state_file="$deploy_state_dir/current-release"
previous_state_file="$deploy_state_dir/previous-release"
compose_files=(-f docker-compose.yaml -f docker-compose.production.yaml)

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required command: $1"
}

compose_for_tag() {
  local tag="$1"
  shift
  IMAGE_TAG="$tag" docker compose "${compose_files[@]}" "$@"
}

wait_for_health() {
  local attempts="${1:-20}"
  local delay_seconds="${2:-3}"
  local attempt
  for attempt in $(seq 1 "$attempts"); do
    if curl -fsS http://localhost:3001/health/ready >/dev/null 2>&1; then
      return 0
    fi
    echo "Waiting for backend health ($attempt/$attempts)..."
    sleep "$delay_seconds"
  done
  return 1
}

validate_release_images() {
  local tag="$1"
  docker image inspect "platform-backend:$tag" "platform-frontend:$tag" >/dev/null 2>&1
}

write_state() {
  local path="$1"
  local value="$2"
  local temporary_path="${path}.tmp"
  printf '%s\n' "$value" > "$temporary_path"
  mv "$temporary_path" "$path"
}

rollback_after_failed_health() {
  local failed_tag="$1"
  local previous_tag="$2"

  if [[ -z "$previous_tag" ]]; then
    fail "Deployment $failed_tag failed health checks and no previous release is recorded. Inspect the failed containers; volumes were preserved."
  fi
  if ! validate_release_images "$previous_tag"; then
    fail "Deployment $failed_tag failed and previous images for $previous_tag are unavailable. Volumes and the recorded state were preserved."
  fi

  echo "Health check failed; restoring previous application release $previous_tag."
  compose_for_tag "$failed_tag" stop backend frontend || true
  compose_for_tag "$previous_tag" up -d --no-build --no-deps backend frontend
  if ! wait_for_health 20 3; then
    fail "Automatic rollback to $previous_tag did not become healthy. Inspect backend/frontend logs immediately."
  fi
  echo "Rollback to $previous_tag succeeded. Failed release images remain available for investigation."
}

require_command docker
require_command git
require_command curl
[[ "$deploy_ref" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$ ]] || fail "Invalid deployment ref: $deploy_ref"
[[ -d "$project_dir/.git" ]] || fail "TARGET_DIR is not a Git checkout: $project_dir"
docker info >/dev/null 2>&1 || fail "Docker is not running or is not accessible."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required."

cd "$project_dir"
mkdir -p "$deploy_state_dir"

git fetch --prune --tags origin
if git rev-parse --verify --quiet "refs/remotes/origin/$deploy_ref" >/dev/null; then
  target_ref="refs/remotes/origin/$deploy_ref"
elif git rev-parse --verify --quiet "refs/tags/$deploy_ref" >/dev/null; then
  target_ref="refs/tags/$deploy_ref"
else
  fail "Deployment ref does not exist on origin: $deploy_ref"
fi
git checkout --detach "$target_ref"

release_tag="${IMAGE_TAG:-$(git rev-parse --short HEAD)-$(date -u +%Y%m%d%H%M%S)}"
[[ "$release_tag" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$ ]] || fail "Invalid release image tag: $release_tag"
previous_tag="$(cat "$deploy_state_dir/current-release" 2>/dev/null || true)"

echo "Validating production Compose configuration and required server .env values."
compose_for_tag "$release_tag" config >/dev/null

echo "Building application release $release_tag from $target_ref."
compose_for_tag "$release_tag" build backend frontend
compose_for_tag "$release_tag" up -d db redis minio
compose_for_tag "$release_tag" run --rm backend npx prisma migrate deploy
compose_for_tag "$release_tag" run --rm backend npx prisma db seed
compose_for_tag "$release_tag" up -d --no-build --remove-orphans

if ! wait_for_health 20 3; then
  rollback_after_failed_health "$release_tag" "$previous_tag"
  exit 1
fi

if [[ -n "$previous_tag" && "$previous_tag" != "$release_tag" ]]; then
  write_state "$previous_state_file" "$previous_tag"
fi
write_state "$state_file" "$release_tag"
echo "Production release $release_tag is healthy. Previous release: ${previous_tag:-none}."
