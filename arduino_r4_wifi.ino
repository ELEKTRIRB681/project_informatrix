#include <WiFiS3.h>
#include <EEPROM.h>

const char SERVER_HOST[] = "192.168.1.100"; // локальна IP-адреса комп'ютера
const int SERVER_PORT = 3000;
const char ROOM_ID[] = "15";
const char CONFIG_AP_SSID[] = "WaterLeak-Config";
const char CONFIG_AP_PASSWORD[] = "12345678";

const int WATER_SENSOR_PIN = A0;
const int DRY_VALUE = 300;

WiFiClient wifiClient;
WiFiServer configServer(80);

const int EEPROM_MAGIC_ADDRESS = 0;
const int EEPROM_SSID_LENGTH_ADDRESS = 4;
const int EEPROM_SSID_ADDRESS = 6;
const int EEPROM_PASSWORD_LENGTH_ADDRESS = 38;
const int EEPROM_PASSWORD_ADDRESS = 40;
const int EEPROM_SIZE_LIMIT = 104;

char savedSsid[33];
char savedPassword[65];
bool configMode = false;

bool readSavedWiFi() {
  if (EEPROM.read(EEPROM_MAGIC_ADDRESS) != 'W' ||
      EEPROM.read(EEPROM_MAGIC_ADDRESS + 1) != 'L' ||
      EEPROM.read(EEPROM_MAGIC_ADDRESS + 2) != 'C' ||
      EEPROM.read(EEPROM_MAGIC_ADDRESS + 3) != '1') {
    savedSsid[0] = '\0';
    savedPassword[0] = '\0';
    return false;
  }

  int ssidLength = EEPROM.read(EEPROM_SSID_LENGTH_ADDRESS);
  int passwordLength = EEPROM.read(EEPROM_PASSWORD_LENGTH_ADDRESS);
  ssidLength = constrain(ssidLength, 0, 32);
  passwordLength = constrain(passwordLength, 0, 64);

  for (int index = 0; index < ssidLength; index++) {
    savedSsid[index] = EEPROM.read(EEPROM_SSID_ADDRESS + index);
  }
  savedSsid[ssidLength] = '\0';

  for (int index = 0; index < passwordLength; index++) {
    savedPassword[index] = EEPROM.read(EEPROM_PASSWORD_ADDRESS + index);
  }
  savedPassword[passwordLength] = '\0';
  return ssidLength > 0;
}

void saveWiFi(const char* ssid, const char* password) {
  EEPROM.update(EEPROM_MAGIC_ADDRESS, 'W');
  EEPROM.update(EEPROM_MAGIC_ADDRESS + 1, 'L');
  EEPROM.update(EEPROM_MAGIC_ADDRESS + 2, 'C');
  EEPROM.update(EEPROM_MAGIC_ADDRESS + 3, '1');

  int ssidLength = strlen(ssid);
  int passwordLength = strlen(password);
  EEPROM.update(EEPROM_SSID_LENGTH_ADDRESS, ssidLength);
  EEPROM.update(EEPROM_PASSWORD_LENGTH_ADDRESS, passwordLength);

  for (int index = 0; index < ssidLength; index++) {
    EEPROM.update(EEPROM_SSID_ADDRESS + index, ssid[index]);
  }
  EEPROM.update(EEPROM_SSID_ADDRESS + ssidLength, '\0');

  for (int index = 0; index < passwordLength; index++) {
    EEPROM.update(EEPROM_PASSWORD_ADDRESS + index, password[index]);
  }
  EEPROM.update(EEPROM_PASSWORD_ADDRESS + passwordLength, '\0');
}

String urlDecode(String value) {
  value.replace("+", " ");
  String decoded;
  decoded.reserve(value.length());

  for (int index = 0; index < value.length(); index++) {
    if (value[index] == '%' && index + 2 < value.length()) {
      char hex[3] = {value[index + 1], value[index + 2], '\0'};
      decoded += char(strtol(hex, nullptr, 16));
      index += 2;
    } else {
      decoded += value[index];
    }
  }
  return decoded;
}

String getFormValue(String body, const String& fieldName) {
  String search = fieldName + "=";
  int start = body.indexOf(search);
  if (start < 0) return "";
  start += search.length();
  int end = body.indexOf('&', start);
  if (end < 0) end = body.length();
  return urlDecode(body.substring(start, end));
}

void sendConfigPage(WiFiClient& client) {
  client.println("HTTP/1.1 200 OK");
  client.println("Content-Type: text/html; charset=utf-8");
  client.println("Connection: close");
  client.println();
  client.println("<!doctype html><html lang=\"uk\"><meta charset=\"utf-8\">");
  client.println("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
  client.println("<title>Налаштування Wi-Fi</title>");
  client.println("<style>");
  client.println("body{margin:0;background:#0b1220;color:#edf4ff;font-family:sans-serif}");
  client.println("main{max-width:420px;margin:10vh auto;padding:24px;background:#111a2a;border-radius:16px}");
  client.println("label{display:block;margin:16px 0 8px}input,button{box-sizing:border-box;width:100%;padding:12px;border-radius:8px}");
  client.println("input{border:1px solid #263247;background:#0d1624;color:white}");
  client.println("button{margin-top:18px;border:0;background:#70a2f4;color:#09111e;font-weight:bold}");
  client.println("</style><main><h1>Підключення Arduino</h1>");
  client.println("<p>Введіть назву та пароль Wi-Fi мережі.</p>");
  client.println("<form method=\"POST\" action=\"/save\">");
  client.println("<label>Назва мережі (SSID)</label><input name=\"ssid\" maxlength=\"32\" required>");
  client.println("<label>Пароль Wi-Fi</label><input name=\"password\" type=\"password\" maxlength=\"64\">");
  client.println("<button type=\"submit\">Підключити Arduino</button></form></main></html>");
}

void handleConfigServer() {
  WiFiClient client = configServer.available();
  if (!client) return;

  String requestLine = client.readStringUntil('\r');
  client.readStringUntil('\n');

  if (requestLine.startsWith("POST /save ")) {
    int contentLength = 0;
    String line;
    while (client.connected()) {
      line = client.readStringUntil('\n');
      line.trim();
      if (line.length() == 0) break;
      if (line.startsWith("Content-Length:")) {
        contentLength = line.substring(15).toInt();
      }
    }

    String body = "";
    while (body.length() < contentLength && client.available()) {
      body += char(client.read());
    }

    String ssid = getFormValue(body, "ssid");
    String password = getFormValue(body, "password");
    ssid = ssid.substring(0, 32);
    password = password.substring(0, 64);

    if (ssid.length() > 0) {
      saveWiFi(ssid.c_str(), password.c_str());
      strcpy(savedSsid, ssid.c_str());
      strcpy(savedPassword, password.c_str());

      client.println("HTTP/1.1 200 OK");
      client.println("Content-Type: text/html; charset=utf-8");
      client.println("Connection: close");
      client.println();
      client.println("<!doctype html><meta charset=\"utf-8\"><h1>Дані збережено</h1>");
      client.println("<p>Arduino перепідключається до мережі. Цю сторінку можна закрити.</p>");
      client.stop();

      configMode = false;
      configServer.stop();
      WiFi.disconnect();
      delay(500);
      return;
    }
  }

  sendConfigPage(client);
  client.stop();
}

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
  readSavedWiFi();

  if (savedSsid[0] != '\0') {
    WiFi.begin(savedSsid, savedPassword);
  }

  unsigned long started = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - started < 15000) {
    Serial.println("Очікується підключення Wi-Fi...");
    delay(3000);
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Wi-Fi підключено: ");
    Serial.println(WiFi.localIP());
  } else {
    configMode = true;
    WiFi.beginAP(CONFIG_AP_SSID, CONFIG_AP_PASSWORD);
    configServer.begin();
    Serial.print("Налаштування Wi-Fi: ");
    Serial.println(CONFIG_AP_SSID);
  }
}

void loop() {
  if (configMode) {
    handleConfigServer();
    if (!configMode) {
      setup();
      if (configMode) return;
    }
    delay(100);
    return;
  }

  if (WiFi.status() != WL_CONNECTED) {
    readSavedWiFi();
    WiFi.begin(savedSsid, savedPassword);
    delay(3000);
  }

  int level = analogRead(WATER_SENSOR_PIN);
  bool leaking = level > DRY_VALUE;
  sendStatus(leaking);
  delay(5000);
}
