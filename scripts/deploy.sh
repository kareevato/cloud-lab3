#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$ROOT/terraform/backend.hcl" ] || "$ROOT/scripts/bootstrap-state.sh"
(cd "$ROOT/functions" && npm ci && npm run build)
terraform -chdir="$ROOT/terraform" init -backend-config=backend.hcl -input=false
terraform -chdir="$ROOT/terraform" apply
