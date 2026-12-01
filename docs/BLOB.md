# Знімки камери в S3

Камера раз на 15 секунд робить знімок (~460 КБ). Знімок не йде через API і чергу, а завантажується одразу в S3.

```mermaid
sequenceDiagram
    participant C as Камера
    participant A as API (upload-url)
    participant S as S3
    participant Q as SQS → processor → RDS
    C->>A: POST /uploads
    A-->>C: upload_url + object_key
    C->>S: PUT знімка за upload_url
    C->>Q: POST /ingest з object_key
```

1. Камера просить у `upload-url` посилання для завантаження.
2. Завантажує файл напряму в S3 за цим посиланням.
3. Надсилає звичайне повідомлення, де замість картинки лише `object_key`.
4. `processor` перевіряє, що файл є в S3, і зберігає ключ у базу.
5. `history` для камери повертає `image_url` — посилання, яке діє 10 хвилин.

![cam](public/cam_result_url.png)

Той самий запит з параметрами `from` і `to`:

![cam from to](public/cam_result_with_url_from_to_param.png)

Знімок, відкритий за `image_url`:

![snapshot](public/camera_snapshot.png)

## Чому не через чергу і не в базу

Черга і база не для великих файлів. Повідомлення SQS обмежене 256 КБ, запис DynamoDB — 400 КБ.
Ганяти мегабайти через API, чергу й функції дорожче, ніж один раз покласти файл у S3.
У базі такі файли роздувають таблицю і бекапи. Тому файл лежить в S3, а в черзі й базі — лише посилання на нього.

## Підписаний URL

Це посилання на конкретний файл в S3 з підписом. Підпис дозволяє одну дію (завантажити або прочитати)
з одним файлом і лише протягом певного часу. Бакет при цьому закритий. Коли час минає, S3 відповідає `Request has expired`:

![expired](public/expired_url.png)
![s3](public/s3_bucket.png)
