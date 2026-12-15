#include <WiFiS3.h>

const char WIFI_SSID[] = "Ваша_мережа";
const char WIFI_PASSWORD[] = "Ваш_пароль";
const char SERVER_HOST[] = "192.168.1.100"; // локальна IP-адреса комп'ютера
const int SERVER_PORT = 3000;
const char ROOM_ID[] = "15";

const int WATER_SENSOR_PIN = A0;
const int DRY_VALUE = 300;

WiFiClient wifiClient;

bool sendStatus(bool leaking) {
  if (!wifiClient.connect(SERVER_HOST, SERVER_PORT)) {
    Serial.println("Не вдалося підключитися до сервера");
    return false;
  }

  String body = String("{\"id\":\"") + ROOM_ID +
                "\",\"leaking\":" + (leaking ? "true" : "false") +
                ",\"online\":true}";

  wifiClient.println("POST /api/status HTTP/1.1");
  wifiClient.print("Host: ");
  wifiClient.print(SERVER_HOST);
  wifiClient.print(":");
  wifiClient.println(SERVER_PORT);
  wifiClient.println("Content-Type: application/json");
  wifiClient.println("Connection: close");
  wifiClient.print("Content-Length: ");
  wifiClient.println(body.length());
  wifiClient.println();
  wifiClient.print(body);

  delay(100);
  while (wifiClient.connected() || wifiClient.available()) {
    if (wifiClient.available()) {
      Serial.write(wifiClient.read());
    }
  }
  wifiClient.stop();
  return true;
}

void setup() {
  Serial.begin(9600);
  pinMode(WATER_SENSOR_PIN, INPUT);

  while (WiFi.begin(WIFI_SSID, WIFI_PASSWORD) != WL_CONNECTED) {
    Serial.println("Очікується підключення Wi-Fi...");
    delay(3000);
  }
  Serial.println("Wi-Fi підключено");
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    delay(3000);
  }

  int level = analogRead(WATER_SENSOR_PIN);
  bool leaking = level > DRY_VALUE;
  sendStatus(leaking);
  delay(5000);
}
