#include <SoftwareSerial.h>

const byte ESP_RX_PIN = 2;
const byte ESP_TX_PIN = 3;
const byte WATER_SENSOR_PIN = A0;

SoftwareSerial esp(ESP_RX_PIN, ESP_TX_PIN);

const char WIFI_SSID[] = "YOUR_WIFI_SSID";
const char WIFI_PASSWORD[] = "YOUR_WIFI_PASSWORD";
const char APPWRITE_HOST[] = "fra.cloud.appwrite.io";
const char APPWRITE_PROJECT_ID[] = "6b298a0a00221a9774fd";
const char TELEMETRY_FUNCTION_ID[] = "6b298e73000f25ecc37f";
const char DEVICE_API_KEY[] = "PASTE_DEVICE_API_KEY_HERE";

String sendAT(String command, unsigned int timeout = 3000) {
  esp.println(command);
  unsigned long started = millis();
  String response;
  while (millis() - started < timeout) {
    while (esp.available()) response += char(esp.read());
  }
  return response;
}

bool connectWiFi() {
  sendAT("AT");
  sendAT("AT+CWMODE=1");
  String connectCommand = String("AT+CWJAP=\"") + WIFI_SSID +
                          "\",\"" + WIFI_PASSWORD + "\"";
  return sendAT(connectCommand, 15000).indexOf("OK") >= 0;
}

void setup() {
  Serial.begin(9600);
  esp.begin(9600);
  pinMode(WATER_SENSOR_PIN, INPUT);
  connectWiFi();
}

String escapeJson(const String &value) {
  String escaped;
  for (unsigned int i = 0; i < value.length(); i++) {
    char ch = value[i];
    if (ch == '"' || ch == '\\') escaped += '\\';
    if (ch == '\r' || ch == '\n') continue;
    escaped += ch;
  }
  return escaped;
}

void sendTelemetry(bool isWet, int analogValue) {
  String telemetry = "{\"api_key\":\"" + String(DEVICE_API_KEY) +
                "\",\"board\":\"arduino_uno\",\"status\":\"" +
                (isWet ? "LEAK" : "OK") +
                "\",\"value\":" + String(analogValue) + "}";
  String body = "{\"async\":true,\"path\":\"/\",\"method\":\"POST\","
                "\"headers\":{\"content-type\":\"application/json\"},"
                "\"body\":\"" + escapeJson(telemetry) + "\"}";

  sendAT("AT+CIPSTART=\"SSL\",\"" + String(APPWRITE_HOST) + "\",443", 15000);
  String request =
    "POST /v1/functions/" + String(TELEMETRY_FUNCTION_ID) +
    "/executions HTTP/1.1\r\n"
    "Host: " + String(APPWRITE_HOST) + "\r\n"
    "X-Appwrite-Project: " + String(APPWRITE_PROJECT_ID) + "\r\n"
    "Content-Type: application/json\r\n"
    "Connection: close\r\n";
  request += "Content-Length: " + String(body.length()) +
             "\r\n\r\n" + body;

  sendAT("AT+CIPSEND=" + String(request.length()), 1000);
  esp.print(request);
  delay(1000);
  while (esp.available()) Serial.write(esp.read());
  sendAT("AT+CIPCLOSE");
}

void loop() {
  int level = analogRead(WATER_SENSOR_PIN);
  bool isWet = level > 300;
  sendTelemetry(isWet, level);
  delay(3000);
}
