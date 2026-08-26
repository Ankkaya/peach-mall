#!/usr/bin/env bash
set -Eeuo pipefail

project_dir="${TARGET_DIR:-$(pwd)}"
deploy_state_dir="$project_dir/.deploy"
state_file="$deploy_state_dir/current-release"
previous_state_file="$deploy_state_dir/previous-release"
compose_files=(-f docker-compose.yaml -f docker-compose.production.yaml)

fail() {
  echo "ERROR: $*" >&2
  exit 1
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

write_state() {
  local path="$1"
  local value="$2"
  local temporary_path="${path}.tmp"
  printf '%s\n' "$value" > "$temporary_path"
  mv "$temporary_path" "$path"
}

cd "$project_dir"
[[ -d .git ]] || fail "TARGET_DIR is not a Git checkout: $project_dir"
docker info >/dev/null 2>&1 || fail "Docker is not running or is not accessible."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required."

target_tag="${1:-$(cat "$previous_state_file" 2>/dev/null || true)}"
current_tag="$(cat "$state_file" 2>/dev/null || true)"
[[ -n "$target_tag" ]] || fail "No previous release is recorded. Pass an explicit release tag."
[[ "$target_tag" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$ ]] || fail "Invalid release image tag: $target_tag"
docker image inspect "platform-backend:$target_tag" "platform-frontend:$target_tag" >/dev/null 2>&1 \
  || fail "Backend/frontend images for release $target_tag are not available on this host."

echo "Restoring application release $target_tag. Database and named volumes will not be changed."
compose_for_tag "$target_tag" up -d --no-build --no-deps backend frontend
wait_for_health 20 3 || fail "Rollback release $target_tag did not become healthy."

if [[ -n "$current_tag" && "$current_tag" != "$target_tag" ]]; then
  write_state "$previous_state_file" "$current_tag"
fi
write_state "$state_file" "$target_tag"
echo "Application rollback to $target_tag completed successfully."
