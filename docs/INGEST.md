# Приймання даних

Адреса: `POST {api_url}/ingest`, ключ у заголовку `x-api-key`.

Приймач — це API Gateway без жодної функції ([terraform/api.tf](../terraform/api.tf)). Він сам:
- перевіряє ключ (без ключа відповідає `403`);
- перевіряє тіло за JSON-схемою (помилка дає `400` з поясненням);
- відправляє повідомлення в SQS і повертає `202` з `message_id`.

## Повідомлення

```json
{
  "sensor_id": "temp-lviv-01",
  "sensor_type": "temperature",
  "value": 4.2,
  "unit": "°C",
  "location": { "lat": 49.8397, "lon": 24.0297 },
  "measured_at": "2026-12-01T17:16:18.000Z"
}
```

`sensor_type` — один із `temperature`, `humidity`, `illuminance`, `camera`. `measured_at` — час в UTC.
Камера додатково передає `object_key` (див. [BLOB.md](BLOB.md)).

## Приклад

```bash
curl -X POST "$API_URL/ingest" -H "x-api-key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"sensor_id":"temp-lviv-01","sensor_type":"temperature","value":4.2,"unit":"°C","location":{"lat":49.8397,"lon":24.0297},"measured_at":"2026-12-01T17:16:18.000Z"}'
```

![ingest](public/ingest_responses.png)

## Чому приймач нічого не обробляє

Приймач лише складає дані в чергу. Тоді датчик отримує відповідь одразу і не чекає на базу.
Якщо даних раптом стає багато або база тимчасово недоступна, повідомлення чекають у черзі, а не губляться.
Обробник розбирає їх у своєму темпі, і приймач та обробник можна змінювати окремо один від одного.
