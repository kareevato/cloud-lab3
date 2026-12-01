#!/usr/bin/env bash
set -euo pipefail
REPORT="${1:-summary}"
OUT=$(mktemp)
aws lambda invoke --region "${AWS_REGION:-eu-north-1}" --function-name cloud-lab3-db-query \
  --cli-binary-format raw-in-base64-out --payload "{\"report\":\"$REPORT\"}" "$OUT" >/dev/null
python3 -m json.tool --no-ensure-ascii "$OUT"
rm -f "$OUT"
