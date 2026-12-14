#include <WiFiS3.h>
#include <ArduinoHttpClient.h>

const char WIFI_SSID[] = "Ваша_мережа";
const char WIFI_PASSWORD[] = "Ваш_пароль";
const char SERVER_HOST[] = "192.168.1.100"; // локальна IP-адреса комп'ютера
const int SERVER_PORT = 3000;
const char ROOM_ID[] = "15";

const int WATER_SENSOR_PIN = A0;
const int DRY_VALUE = 300;

WiFiClient wifiClient;
HttpClient client(wifiClient, SERVER_HOST, SERVER_PORT);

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
  int level = analogRead(WATER_SENSOR_PIN);
  bool leaking = level > DRY_VALUE;

  client.beginRequest();
  client.post("/api/status");
  client.sendHeader("Content-Type", "application/json");
  client.sendHeader("Connection", "close");

  String body = String("{\"id\":\"") + ROOM_ID +
                "\",\"leaking\":" + (leaking ? "true" : "false") +
                ",\"online\":true}";

  client.sendHeader("Content-Length", body.length());
  client.beginBody();
  client.print(body);
  client.endRequest();

  client.responseStatusCode();
  client.responseBody();
  delay(5000);
}
