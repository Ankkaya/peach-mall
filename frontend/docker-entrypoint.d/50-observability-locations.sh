#!/bin/sh
set -eu

observability_mode=${OBSERVABILITY_MODE:-basic}
output=${OBSERVABILITY_LOCATIONS_OUTPUT:-/etc/nginx/generated/observability-locations.conf}
temporary=${output}.tmp

if [ "$observability_mode" != "basic" ] && [ "$observability_mode" != "full" ]; then
    echo "OBSERVABILITY_MODE must be basic or full." >&2
    exit 1
fi

mkdir -p "$(dirname "$output")"

if [ "$observability_mode" = "basic" ]; then
    cat > "$temporary" <<'EOF'
location = /grafana {
    return 404;
}

location /grafana/ {
    return 404;
}

location = /collect/faro {
    return 404;
}
EOF
    mv "$temporary" "$output"
    exit 0
fi

cat > "$temporary" <<'EOF'
resolver 127.0.0.11 valid=10s ipv6=off;

set $grafana_upstream http://grafana:3000;
set $alloy_faro_upstream http://alloy:12347;

# Grafana is exposed only through its authenticated subpath.
location = /grafana {
    return 301 /grafana/;
}

location /grafana/ {
    proxy_pass $grafana_upstream;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Prefix /grafana;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_read_timeout 60s;
}

# Faro accepts only the exact endpoint, approved origins, and small POST/OPTIONS requests.
location = /collect/faro {
    client_max_body_size 32k;
    limit_req zone=faro burst=20 nodelay;

    limit_except POST OPTIONS {
        deny all;
    }

    if ($faro_allowed_origin = "") {
        return 403;
    }
    if ($request_method = OPTIONS) {
        return 204;
    }

    add_header Access-Control-Allow-Origin $faro_allowed_origin always;
    add_header Access-Control-Allow-Methods "POST, OPTIONS" always;
    add_header Access-Control-Allow-Headers "Content-Type, Traceparent, Tracestate" always;
    add_header Access-Control-Max-Age 600 always;
    add_header Vary Origin always;

    proxy_pass $alloy_faro_upstream/collect;
    proxy_http_version 1.1;
    proxy_set_header Host alloy;
    proxy_set_header X-Real-IP "";
    proxy_set_header X-Forwarded-For "";
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Origin $http_origin;
    proxy_connect_timeout 2s;
    proxy_read_timeout 10s;
    proxy_send_timeout 10s;
}
EOF

mv "$temporary" "$output"
