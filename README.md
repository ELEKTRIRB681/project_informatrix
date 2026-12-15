# Моніторинг протікання труб

Сайт для відстеження протікання у кабінетах №14, №15 і №16.

## Запуск на комп'ютері

Встановити Node.js, потім у теці проєкту виконати:

```powershell
node server.js
```

Відкрити у браузері `http://localhost:3000`.

Тестувати надсилання стану датчика можна командою:

```powershell
curl -Method Post -Uri http://localhost:3000/api/status -ContentType "application/json" -Body '{"id":"15","leaking":true,"online":true}'
```

Щоб прибрати протікання:

```powershell
curl -Method Post -Uri http://localhost:3000/api/status -ContentType "application/json" -Body '{"id":"15","leaking":false,"online":true}'
```

Профіль кабінету можна редагувати кнопкою **Профіль** у таблиці. Нотатка та відповідальна особа зберігаються у `status.json`.

## Підключення Arduino

Для **Arduino UNO R4 WiFi** завантажте `arduino_r4_wifi.ino`, замініть назву Wi-Fi мережі, пароль та IP-адресу комп'ютера.

У Arduino IDE спочатку встановіть пакет **Arduino UNO R4 Boards** через «Менеджер плат», після чого оберіть **Arduino UNO R4 WiFi**. Скetch використовує вбудовану бібліотеку `WiFiS3`, тому встановлювати `ArduinoHttpClient` не потрібно.

Датчик підключається до аналогового входу `A0`, живлення — `5V`, земля — `GND`. Поріг сухого датчика можна змінити у змінній `DRY_VALUE`.

Для стабільної роботи комп'ютер і Arduino мають бути в одній Wi-Fi мережі. На ПК у брандмауері дозволіть вхідне з’єднання до порту `3000`.

## Публікація на GitHub Pages

Файл `.github/workflows/pages.yml` автоматично публікує статичну версію сайту після push у гілку `main`.

GitHub Pages не запускає сервер API. Для реальних оновлень від Arduino використовуйте локальний `node server.js` або розмістіть `server.js` на сервері з публічною адресою й вкажіть цю адресу в коді Arduino.
