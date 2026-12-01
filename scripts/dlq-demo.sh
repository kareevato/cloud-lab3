#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/env.sh" >/dev/null

NOW=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)

echo "1) Надсилаю температуру з одиницею parsec (приймач пропускає, обробник не знає такої одиниці):"
curl -s -X POST "$API_URL/ingest" -H "x-api-key: $API_KEY" -H "Content-Type: application/json" \
  -d "{\"sensor_id\":\"temp-broken-01\",\"sensor_type\":\"temperature\",\"value\":21.5,\"unit\":\"parsec\",\"location\":{\"lat\":49.84,\"lon\":24.03},\"measured_at\":\"$NOW\"}"
echo

echo "2) Чекаю, поки обробник 3 рази впаде і повідомлення перейде в DLQ (~3-4 хв)..."
until aws sqs receive-message --queue-url "$DLQ_URL" --max-number-of-messages 10 --visibility-timeout 0 \
  --query 'Messages[].Body' --output text | grep -q "$NOW"; do
  sleep 10
done

echo "3) Повідомлення від $NOW тепер у DLQ"
