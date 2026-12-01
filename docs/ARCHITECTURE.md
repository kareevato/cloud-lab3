# Архітектура

```mermaid
flowchart LR
    EMU[Емулятор] -- POST /ingest --> API[API Gateway]
    API --> SQS[[SQS]]
    SQS --> PROC[λ processor]
    SQS -. 3 невдалі спроби .-> DLQ[[DLQ]]
    PROC --> RDS[(PostgreSQL)]
    PROC --> DDB[(DynamoDB)]
    EMU -- POST /uploads --> UPL[λ upload-url]
    EMU -. знімок .-> S3[(S3)]
    CLIENT[curl] -- GET /history --> HIST[λ history]
    HIST --> RDS
    HIST --> DDB
```

Емулятор — це три датчики (температура, вологість, освітленість) і камера. Він шле вимірювання на API Gateway.

API Gateway перевіряє ключ і формат повідомлення і сам кладе його в чергу SQS, без жодної функції.

Функція processor бере повідомлення з черги, перевіряє їх і записує в PostgreSQL (оброблені дані) і DynamoDB (сирі дані). Те, що не вдалося обробити тричі, переходить у DLQ.

Функція history повертає історію датчика. Функція upload-url дає камері посилання, щоб завантажити знімок у S3.

База і функції, які з нею працюють, знаходяться в закритій мережі без інтернету.

Функції в AWS:

```
$ aws lambda list-functions --query "Functions[?starts_with(FunctionName, 'cloud-lab3')].FunctionName"
cloud-lab3-upload-url
cloud-lab3-processor
cloud-lab3-history
```

Processor отримує з черги пачки по 10 повідомлень, одночасно працює не більше 3 копій.
