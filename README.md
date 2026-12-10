# Cloud Lab 3 — IoT-датчики на serverless

Емулятор датчиків надсилає вимірювання через HTTP API. Функція ingest кладе їх у чергу SQS, функція processor
обробляє і зберігає в MySQL (RDS) і DynamoDB. Окремий запит повертає історію датчика. Знімки камери лежать в S3.
Уся інфраструктура описана в Terraform, регіон eu-north-1.

**Адреса приймача:** `https://mcfyi21iwa.execute-api.eu-north-1.amazonaws.com/v1/ingest`

## Структура

```text
emulator/     емулятор датчиків (TypeScript) + Dockerfile
functions/    Lambda-функції (TypeScript)
terraform/    інфраструктура
scripts/      розгортання і перевірка
docs/         документація, docs/public — скріни з консолі AWS
```

## Документація

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — схема і компоненти
- [INGEST.md](docs/INGEST.md) — приймання даних
- [PROCESSING.md](docs/PROCESSING.md) — обробка
- [DATA.md](docs/DATA.md) — база і історія
- [DLQ.md](docs/DLQ.md), [NOSQL.md](docs/NOSQL.md), [BLOB.md](docs/BLOB.md) — бонусні завдання
- [PRICE.md](docs/PRICE.md) — вартість
