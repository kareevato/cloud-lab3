# Cloud Lab 3 — IoT-датчики на serverless

Емулятор датчиків надсилає вимірювання через REST API у чергу SQS. Lambda-функція обробляє їх і зберігає
в PostgreSQL (RDS) і DynamoDB. Окремий запит повертає історію датчика. Знімки камери лежать в S3.
Уся інфраструктура описана в Terraform, регіон eu-north-1.

**Адреса приймача:** `https://05c1hebzei.execute-api.eu-north-1.amazonaws.com/v1/ingest`

## Структура

```
emulator/     емулятор датчиків (TypeScript) + Dockerfile
functions/    Lambda-функції (TypeScript)
terraform/    інфраструктура
scripts/      розгортання і перевірка
docs/         документація, docs/public — скріни
```

## Документація

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — схема і компоненти
- [INGEST.md](docs/INGEST.md) — приймання даних
- [PROCESSING.md](docs/PROCESSING.md) — обробка
- [DATA.md](docs/DATA.md) — база і історія
- [DLQ.md](docs/DLQ.md), [NOSQL.md](docs/NOSQL.md), [BLOB.md](docs/BLOB.md) — бонусні завдання
- [PRICE.md](docs/PRICE.md) — вартість

## Запуск

```bash
./scripts/bootstrap-state.sh   # один раз: бакет для стану Terraform
./scripts/deploy.sh            # збірка функцій і terraform apply

source scripts/env.sh          # адреса API і ключ
cd emulator && npm ci && npm run dev
```

Як запустити емулятор у Docker — у [emulator/README.md](emulator/README.md).

Після здачі: `terraform -chdir=terraform destroy`.

![terraform output](docs/public/terraform_output.png)
