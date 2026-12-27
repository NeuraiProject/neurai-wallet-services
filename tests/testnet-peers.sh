#!/usr/bin/env bash
# Exercise the Docker entrypoint without starting a node or contacting peers.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat > "$work/neuraid" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$@"
STUB
chmod +x "$work/neuraid"

run_node() {
  env -i PATH="$work:$PATH" NEURAI_DATADIR="$work/data" NEURAI_TESTNET="$1" \
    NEURAI_TESTNET_ADDNODES="$2" bash docker/node/entrypoint.sh -debug=net
}
run_node 1 '' > "$work/default"
run_node 0 'peer.example.org:19100' > "$work/main"
cmp "$work/default" "$work/main"
grep -Fxq -- '-debug=net' "$work/default"
if grep -q -- '-addnode' "$work/default"; then exit 1; fi

run_node 1 'peer.example.org,192.0.2.1:19100,[2001:db8::1]:19100' > "$work/actual"
cp "$work/default" "$work/expected"
printf '%s\n' '-addnode=peer.example.org' '-addnode=192.0.2.1:19100' \
  '-addnode=[2001:db8::1]:19100' >> "$work/expected"
diff -u "$work/expected" "$work/actual"

for invalid in 'host:0' 'host:65536' 'host:' 'host,' 'host,,other' '-connect=0' $'host\nlisten=1'; do
  if run_node 1 "$invalid" > "$work/log" 2>&1; then
    echo "Unexpected acceptance of an invalid peer" >&2
    exit 1
  fi
  grep -Fq 'Invalid NEURAI_TESTNET_ADDNODES' "$work/log"
done
