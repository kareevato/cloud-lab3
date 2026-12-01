# Емулятор

Три датчики надсилають вимірювання кожні 50, 70 і 100 мс, камера робить знімок раз на 15 с.
Кожні 10 секунд емулятор пише, скільки повідомлень надіслано і скільки було помилок.

Налаштування — через змінні середовища, приклад у `.env.example`
(адреса API, ключ, інтервали 20–100 мс, тривалість роботи).

## Docker

```bash
cp .env.example .env      # вписати API_URL і API_KEY
docker build -t cloud-lab3-emulator .
docker run --rm --env-file .env cloud-lab3-emulator
```

## Без Docker

```bash
npm ci
source ../scripts/env.sh
npm run dev
```

## Перевірка без хмари

```bash
npm run receiver                                              # локальний приймач
API_URL=http://localhost:8080 API_KEY=local-key npm run dev   # в іншому терміналі
```
