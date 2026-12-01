#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/env.sh" >/dev/null
NOW=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
echo "1) POST /ingest з unit=parsec (валідацію API Gateway проходить, обробник — ні):"
curl -s -X POST "$API_URL/ingest" -H "x-api-key: $API_KEY" -H "Content-Type: application/json" \
  -d "{\"sensor_id\":\"temp-broken-01\",\"sensor_type\":\"temperature\",\"value\":21.5,\"unit\":\"parsec\",\"location\":{\"lat\":49.84,\"lon\":24.03},\"measured_at\":\"$NOW\"}"
echo; echo "2) Чекаємо 3 спроби обробки (visibility timeout 60 с, ~3–4 хв)..."
for i in $(seq 1 60); do
  N=$(aws sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names ApproximateNumberOfMessages \
      --query Attributes.ApproximateNumberOfMessages --output text)
  [ "$N" -gt 0 ] && break
  sleep 5
done
echo "3) Повідомлень у DLQ: $N"
aws sqs receive-message --queue-url "$DLQ_URL" --attribute-names ApproximateReceiveCount \
  --visibility-timeout 0 --max-number-of-messages 1 \
  --query 'Messages[0].{body:Body,receiveCount:Attributes.ApproximateReceiveCount}' --output json
