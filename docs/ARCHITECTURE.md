# Архітектура

```mermaid
flowchart LR
    EMU[Емулятор] -- POST /ingest --> API[API Gateway]
    API --> ING[λ ingest]
    ING --> SQS[[SQS]]
    SQS --> PROC[λ processor]
    SQS -. 3 невдалі спроби .-> DLQ[[DLQ]]
    PROC --> RDS[(MySQL)]
    PROC --> DDB[(DynamoDB)]
    EMU -- POST /uploads --> UPL[λ upload-url]
    EMU -. знімок .-> S3[(S3)]
    CLIENT[curl] -- GET /history --> HIST[λ history]
    HIST --> RDS
    HIST --> DDB
```

## Що за що відповідає

Емулятор (папка emulator) — це три датчики у Львові (температура, вологість, освітленість) і камера. Датчики шлють вимірювання кожні 50, 70 і 100 мс, камера робить знімок раз на 15 секунд.

API Gateway (HTTP API) — це вхід. Він передає запити функціям ingest, upload-url і history.

Функція ingest — приймач. Вона перевіряє ключ і формат повідомлення і кладе його в чергу SQS.

SQS — черга між приймачем і обробником. Те, що не вдалося обробити тричі, переходить в окрему чергу DLQ.

Функція processor бере повідомлення з черги, перевіряє їх і записує в MySQL (оброблені дані) і DynamoDB (сирі дані).

Функція history повертає історію датчика. Функція upload-url дає камері посилання, щоб завантажити знімок у S3.

MySQL (RDS) зберігає оброблені дані, DynamoDB — сирі, S3 — знімки камери.

Функції в AWS:

```console
$ aws lambda list-functions --query "Functions[?starts_with(FunctionName, 'cloud-lab3')].FunctionName"
cloud-lab3-history
cloud-lab3-ingest
cloud-lab3-processor
cloud-lab3-upload-url
```

Ті самі функції в консолі Lambda:

![функції Lambda](public/lambda_functions.jpg)

## Шлях даних

1. Емулятор шле вимірювання на POST /ingest.
2. API Gateway передає запит функції ingest, вона перевіряє ключ і поля та кладе повідомлення в чергу. Емулятор одразу отримує відповідь 202.
3. Lambda сама забирає з черги пачки до 10 повідомлень і запускає processor.
4. Processor записує сирі дані в DynamoDB, а перевірені — в MySQL.
5. Клієнт запитує GET /sensors/{id}/history, функція history читає з бази і повертає список.

## Мережа і безпека

База RDS і функції processor та history знаходяться в закритій мережі (VPC) з двома підмережами без виходу в інтернет. З інтернету до бази не дістатися: порт 3306 відкритий лише для функцій.

До DynamoDB, S3 і SSM функції ходять через VPC endpoints — це «двері» з закритої мережі прямо до цих сервісів, без інтернету. Функціям ingest і upload-url база не потрібна, тому вони працюють поза VPC.

Кожна функція має свою роль з мінімальними правами. Наприклад, processor може лише читати з черги, писати в одну таблицю DynamoDB, читати знімки з S3 і читати пароль бази з одного параметра SSM.

Паролі не лежать у коді: Terraform сам генерує ключ API і пароль бази і кладе їх у SSM Parameter Store у зашифрованому вигляді.

Черги, таблиця DynamoDB, бакет S3 і диск бази зашифровані.

## Витрати

Майже все тут платне лише за використання: API Gateway, Lambda, SQS і DynamoDB коштують гроші тільки тоді, коли йдуть повідомлення. Постійно коштують лише база RDS і endpoint для SSM. Докладніше в PRICE.md.

## Terraform

Уся інфраструктура описана в папці terraform, регіон eu-north-1:

- api.tf — HTTP API: /ingest, /uploads, /sensors/{id}/history і ліміти;
- sqs.tf — черга і DLQ;
- lambda.tf — чотири функції і тригер від черги;
- iam.tf — ролі і права функцій;
- network.tf і endpoints.tf — закрита мережа і доступ до сервісів AWS;
- rds.tf — база MySQL;
- dynamodb.tf — таблиця для сирих даних;
- s3.tf — бакет для знімків;
- secrets.tf — ключ API і пароль бази в SSM.

Стан Terraform зберігається в окремому бакеті S3 (scripts/bootstrap-state.sh), щоб він не загубився з комп'ютера.
