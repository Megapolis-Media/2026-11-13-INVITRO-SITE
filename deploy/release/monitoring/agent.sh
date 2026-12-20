#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
creds=/etc/invitrotv-observability
export CONFIG_DIR="$2/config"
compose=(docker compose -p invitro-telemetry -f compose.yaml)
case "$1" in
  check)
    for name in central-ca.crt remote-write-token loki-write-token; do
      [[ -s "$creds/$name" ]] || { echo "Missing monitoring credential $name" >&2; exit 1; }
      [[ $(stat -c '%u' "$creds/$name") == 0 ]]
    done
    [[ $(stat -c '%u:%a' "$creds") == 0:700 ]]
    ! cmp -s "$creds/remote-write-token" "$creds/loki-write-token" || exit 1
    [[ -d /var/log/journal && -s /etc/machine-id ]]
    [[ -z $("${compose[@]}" ps -aq) ]]
    curl -fsS --max-time 5 http://127.0.0.1:9100/metrics | grep '^node_memory_MemAvailable_bytes ' >/dev/null
    openssl s_client -connect 45.139.78.65:19443 -CAfile "$creds/central-ca.crt" -verify_ip 45.139.78.65 -verify_return_error </dev/null >/dev/null
    "${compose[@]}" pull --quiet
    ;;
  up)
    "${compose[@]}" up -d --wait --no-build
    curl -fsS --retry 8 --retry-connrefused --retry-delay 2 -o /dev/null http://127.0.0.1:19093/-/ready
    logger --journald <<'EOF'
CONTAINER_TAG=invitrotv.invitro-services-web-1
MESSAGE={"stage":"probe","reason":"accepted"}
EOF
    python3 check.py || { echo "Telemetry checks failed." >&2; exit 1; }
    ;;
  down) "${compose[@]}" down ;;
  *) exit 2 ;;
esac
