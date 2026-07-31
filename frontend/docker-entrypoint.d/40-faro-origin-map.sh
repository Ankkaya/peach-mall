#!/bin/sh
set -eu

allowed_origins=${FARO_ALLOWED_ORIGINS:-}
if [ -z "$allowed_origins" ]; then
    echo "FARO_ALLOWED_ORIGINS must contain at least one exact http(s) origin." >&2
    exit 1
fi
case "$allowed_origins" in
    ,*|*,|*,,*)
        echo "FARO_ALLOWED_ORIGINS contains an empty entry." >&2
        exit 1
        ;;
esac

output=${FARO_ORIGIN_MAP_OUTPUT:-/etc/nginx/conf.d/00-faro-origin-map.conf}
temporary=${output}.tmp

: > "$temporary"
printf '%s\n' 'map $http_origin $faro_allowed_origin {' >> "$temporary"
printf '%s\n' '    default "";' >> "$temporary"

count=0
old_ifs=$IFS
IFS=,
for raw_origin in $allowed_origins; do
    origin=$(printf '%s' "$raw_origin" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
    if ! printf '%s\n' "$origin" | grep -Eq '^https?://(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+)(:[0-9]{1,5})?$'; then
        echo "Invalid FARO_ALLOWED_ORIGINS entry: $origin" >&2
        rm -f "$temporary"
        exit 1
    fi
    printf '    "%s" "%s";\n' "$origin" "$origin" >> "$temporary"
    count=$((count + 1))
done
IFS=$old_ifs

if [ "$count" -eq 0 ]; then
    echo "FARO_ALLOWED_ORIGINS must contain at least one exact http(s) origin." >&2
    rm -f "$temporary"
    exit 1
fi

printf '%s\n' '}' >> "$temporary"
mv "$temporary" "$output"
