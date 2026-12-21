# Моніторинг протікання

Темний dashboard використовує Appwrite Auth та TablesDB. Сторінка статична й може публікуватися на GitHub Pages; прийом даних пристроїв виконує Appwrite Function.

## Налаштування Appwrite Cloud

1. Створіть Appwrite Cloud project. У **Auth → Settings** увімкніть Email/Password. У **Platforms** додайте localhost і домен GitHub Pages (`<username>.github.io`).
2. У **TablesDB** створіть database та table для пристроїв. Увімкніть **Row Security**.
3. Додайте columns та індекси з розділу нижче.
4. Створіть Function з runtime Node.js 20, завантажте файли з `functions/telemetry`, встановіть залежності з `package.json`, entrypoint `src/main.js`.
5. Для Function увімкніть execute access **Any**: телеметрію захищає унікальний `api_key` кожного пристрою. Додайте runtime variables `APPWRITE_DATABASE_ID` та `APPWRITE_DEVICES_TABLE_ID`. Function має використовувати автоматичний `APPWRITE_FUNCTION_API_KEY` із правами Tables read/write.
6. Локально скопіюйте `.env.example` у `.env` та перенесіть значення у `appwrite-config.js`. Для GitHub Pages додайте ці ж `VITE_APPWRITE_*` як GitHub Actions **Variables** у налаштуваннях репозиторію; workflow згенерує публічний конфіг під час deploy.

Конфіг браузера містить лише endpoint, project і database/table/function IDs. API key Appwrite ніколи не додавайте у frontend. Нікнейм входу перетворюється на `${nickname.toLowerCase().trim()}@school-sensor.local`; профіль та вибрана плата зберігаються у Appwrite Account preferences.

## Таблиця `devices`

Увімкніть **Row Security**. На рівні table задайте лише **Create: Users**; не надавайте table-level Read/Update/Delete. Frontend створює рядок із правами тільки власника: `read`, `update`, `delete` для `user:{owner_id}`. Function використовує серверний API key для пошуку пристрою та оновлення телеметрії.

| Attribute | Type | Налаштування |
|---|---|---|
| `owner_id` | String | required, size 36 |
| `name` | String | required, size 120 |
| `board` | String | required, size 20 (`arduino_uno` або `esp32`) |
| `api_key` | String | required, size 64 |
| `last_status` | String | required, size 10 (`OK`, `WARNING`, `LEAK`), default `OK` |
| `water_raw` | Integer | optional; omitted until first reading |
| `temp_c` | Float | optional; omitted if sensor has no temperature |
| `humidity` | Float | optional; omitted if sensor has no humidity |
| `last_seen` | DateTime | optional; omitted until first reading |

Індекси:

- `owner_id_idx`: key, ascending (`owner_id`) — запит списку власних пристроїв.
- `api_key_unique`: unique (`api_key`) — пошук Function за ключем.

## Телеметрія

Function приймає JSON `{ "api_key", "status", "value", "temperature", "humidity", "board" }` або текстові рядки `STATUS:OK`, `LEAK:0/1`, `A0:...`, `TEMP:...`, `HUM:...`. Function знаходить документ за `api_key`, перевіряє за наявності відповідність `board` і оновлює `last_status`, `water_raw`, `temp_c`, `humidity`, `last_seen`. Температура нижче 5°C або вище 70°C дає `WARNING`, якщо статус не `LEAK`.

Для запиту до Appwrite Function Execution API потрібні function ID, project ID і згенерований ключ пристрою:

```powershell
curl.exe -X POST "https://fra.cloud.appwrite.io/v1/functions/<FUNCTION_ID>/executions" -H "X-Appwrite-Project: 6b298a0a00221a9774fd" -H "Content-Type: application/json" --data-raw '{"async":false,"path":"/","method":"POST","headers":{"content-type":"application/json"},"body":"{\"api_key\":\"<DEVICE_API_KEY>\",\"status\":\"LEAK\",\"value\":782,\"temperature\":22.5,\"humidity\":45}"}'
```

Для Arduino Uno + ESP-01S в `arduino_uno_esp01s.ino` задайте Wi-Fi, `APPWRITE_HOST` (hostname з вашого `VITE_APPWRITE_ENDPOINT` без `https://` і `/v1`), project ID, Function ID і API key пристрою. Прошивка надсилає HTTPS запити з інтервалом 3 секунди; ESP-01S має підтримувати SSL у своїй AT-прошивці.

Вкладка **Мої пристрої** має пошук, фільтри за онлайн/тривогою/платою, віджет останньої телеметрії та кнопку створення пристрою. Після створення скопіюйте показаний API key у прошивку. Онлайн визначається як оновлення за останні 15 секунд.

## Змінні оточення та конфіг

Див. [.env.example](./.env.example). Для GitHub Pages задайте відповідні GitHub Actions Variables:

- `VITE_APPWRITE_ENDPOINT`
- `VITE_APPWRITE_PROJECT_ID`
- `VITE_APPWRITE_DATABASE_ID`
- `VITE_APPWRITE_DEVICES_TABLE_ID`
- `VITE_APPWRITE_TELEMETRY_FUNCTION_ID`

Локальний статичний сайт запускається `npm start`; значення для браузера потрібно також внести у `appwrite-config.js`. GitHub Pages не запускає Node.js бекенд — Appwrite Function є окремим endpoint.
