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

## Завдання

| Завдання | Де в коді | Документ |
|---|---|---|
| 1. Емулятор датчиків | `emulator/src/index.ts`, `emulator/Dockerfile` | — |
| 2. Приймання в чергу | `functions/src/ingest.ts`, `functions/src/http.ts`, `terraform/api.tf`, `terraform/sqs.tf` | [INGEST.md](docs/INGEST.md) |
| 3. Функції обробки | `functions/src/processor.ts`, `functions/src/rules.ts`, `terraform/lambda.tf` | [PROCESSING.md](docs/PROCESSING.md) |
| 4. Збереження та історія | `functions/src/db.ts`, `functions/src/history.ts`, `terraform/rds.tf` | [DATA.md](docs/DATA.md) |
| 5. DLQ (бонус) | `terraform/sqs.tf`, `scripts/dlq-demo.sh` | [DLQ.md](docs/DLQ.md) |
| 6. NoSQL (бонус) | `terraform/dynamodb.tf`, `functions/src/history.ts` | [NOSQL.md](docs/NOSQL.md) |
| 7. Знімки в S3 (бонус) | `functions/src/upload-url.ts`, `terraform/s3.tf` | [BLOB.md](docs/BLOB.md) |
| Архітектура | — | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Вартість | — | [PRICE.md](docs/PRICE.md) |
