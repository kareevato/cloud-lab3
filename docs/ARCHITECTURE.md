# Архітектура

```mermaid
flowchart LR
    EMU[Емулятор] -- POST /ingest --> API[API Gateway]
    API -- SendMessage --> SQS[[SQS]]
    SQS --> PROC[λ processor]
    SQS -. 3 невдалі спроби .-> DLQ[[DLQ]]
    PROC --> RDS[(RDS PostgreSQL)]
    PROC --> DDB[(DynamoDB)]
    EMU -- POST /uploads --> API --> UPL[λ upload-url]
    EMU -. PUT знімка .-> S3[(S3)]
    CLIENT[curl] -- GET /history --> API --> HIST[λ history]
    HIST --> RDS
    HIST --> DDB
```

- **Емулятор** (`emulator/`): три датчики (температура, вологість, освітленість) і камера. Працює локально або в Docker.
- **API Gateway (REST API):** приймач. Перевіряє ключ `x-api-key`, валідує JSON і сам кладе повідомлення в SQS, без функції.
- **SQS:** черга між прийомом і обробкою. Повідомлення, які не вдалося обробити 3 рази, переходять у DLQ.
- **processor:** функція з тригером від черги. Обробляє вимірювання і записує їх у RDS і DynamoDB.
- **history:** повертає історію датчика.
- **upload-url:** видає камері посилання для завантаження знімка в S3.
- **db-query:** допоміжна функція, щоб подивитись вміст бази (сама база закрита від інтернету).
- **RDS PostgreSQL:** оброблені дані. **DynamoDB:** сирі. **S3:** знімки камери.

RDS і функції, яким потрібна база, сидять у приватній мережі без виходу в інтернет. До DynamoDB і S3 вони ходять через VPC endpoints.

![lambda](public/lambda.png)
![sqs](public/sqs.png)
