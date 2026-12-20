#!/usr/bin/env bash
set -euo pipefail
cd deploy/release/monitoring
export CONFIG_DIR="$PWD/../../../work/stack-fixture"
compose=(docker compose -p invitro-telemetry -f compose.yaml)
"${compose[@]}" config --quiet
image() { "${compose[@]}" config --images "$1"; }
prom=$(image prometheus)
alloy=$(image alloy)
fixture=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=fixture' \
   -keyout "$fixture/test.key" -out "$fixture/central-ca.crt" 2>/dev/null
for token in metrics.token remote-write-token loki-write-token; do
  openssl rand -hex 32 > "$fixture/$token"
done
test_container=(docker run --rm --network none --user 0:0 -v "$fixture:/run/monitor:ro" -v "$PWD:/test:ro" -w /test)
"${test_container[@]}" --entrypoint /bin/promtool "$prom" check config --agent agent.yml host.yml
"${test_container[@]}" --entrypoint /bin/promtool "$prom" check rules alerts.yml
"${test_container[@]}" --entrypoint /bin/promtool "$prom" test rules alerts.test.yml
"${test_container[@]}" "$alloy" validate /test/logs.alloy
python3 -m json.tool grafana.json >/dev/null
