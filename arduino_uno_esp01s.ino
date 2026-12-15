#include <SoftwareSerial.h>

const byte ESP_RX_PIN = 2;
const byte ESP_TX_PIN = 3;
const byte WATER_SENSOR_PIN = A0;

SoftwareSerial esp(ESP_RX_PIN, ESP_TX_PIN);

const char WIFI_SSID[] = "YOUR_WIFI_SSID";
const char WIFI_PASSWORD[] = "YOUR_WIFI_PASSWORD";
const char FIREBASE_HOST[] = "YOUR_PROJECT-default-rtdb.firebaseio.com";
const char FIREBASE_AUTH[] = "YOUR_DATABASE_SECRET_OR_ACCESS_TOKEN";
const char DEVICE_ID[] = "UNO-ESP-001";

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

void updateFirebase(bool isWet, int battery) {
  String host = String(FIREBASE_HOST);
  String path = String("/sensors/") + DEVICE_ID + ".json";
  if (strlen(FIREBASE_AUTH) > 0 &&
      String(FIREBASE_AUTH) != "YOUR_DATABASE_SECRET_OR_ACCESS_TOKEN") {
    path += String("?auth=") + FIREBASE_AUTH;
  }

  sendAT("AT+CIPSSLSIZE=4096");
  sendAT("AT+CIPSTART=\"SSL\",\"" + host + "\",443");

  String body = "{\"device_id\":\"" + String(DEVICE_ID) +
                "\",\"is_wet\":" +
                (isWet ? "true" : "false") +
                ",\"battery\":" + String(battery) +
                ",\"updated_at\":{\".sv\":\"timestamp\"}}";

  String request =
    "PATCH " + path + " HTTP/1.1\r\n"
    "Host: " + host + "\r\n"
    "Content-Type: application/json\r\n"
    "Content-Length: " + String(body.length()) + "\r\n"
    "Connection: close\r\n\r\n" + body;

  sendAT("AT+CIPSEND=" + String(request.length()), 1000);
  esp.print(request);
  delay(3000);
  sendAT("AT+CIPCLOSE");
}

void loop() {
  int level = analogRead(WATER_SENSOR_PIN);
  bool isWet = level > 300;
  updateFirebase(isWet, 100);
  delay(3000);
}
