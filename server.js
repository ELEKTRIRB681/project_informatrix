const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "status.json");
const TELEMETRY_FILE = path.join(__dirname, "telemetry.json");
const TELEMETRY_API_KEY = process.env.TELEMETRY_API_KEY || "";
const telemetryCorsOrigins = (process.env.TELEMETRY_CORS_ORIGINS || "*")
  .split(",")
  .map((origin) => origin.trim());
const publicFiles = new Set([
  "/",
  "/index.html",
  "/styles.css",
  "/app.js",
  "/appwrite-config.js",
]);

function readStatus() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return {
      rooms: [
        { id: "15", sensor: "Датчик №1", note: "", responsible: "", leaking: false, checkedAt: null, online: true },
        { id: "14", sensor: "Датчик №2", note: "", responsible: "", leaking: false, checkedAt: null, online: true },
        { id: "16", sensor: "Датчик №3", note: "", responsible: "", leaking: false, checkedAt: null, online: true },
      ],
    };
  }
}

function writeStatus(status) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(status, null, 2));
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 10000) request.destroy();
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
  });
}

function readBody(request, limit = 10000) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > limit) {
        reject(new Error("Request body is too large"));
        request.destroy();
      }
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

function readTelemetry() {
  try {
    return JSON.parse(fs.readFileSync(TELEMETRY_FILE, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

function normalizeBoard(value) {
  const board = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["uno", "arduino", "arduino_uno", "arduino_uno_wifi"].includes(board)) return "arduino_uno";
  if (["esp32", "esp_32"].includes(board)) return "esp32";
  return "";
}

function parseTelemetry(body, request) {
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    payload = null;
  }

  let deviceId;
  let board;
  let statusText = "";
  let value;
  let temperature;
  let humidity;

  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    deviceId = payload.device_id || payload.deviceId || request.headers["x-device-id"];
    board = normalizeBoard(payload.board || payload.device_board);
    statusText = String(payload.status || "").toUpperCase();
    value = Number(payload.value);
    temperature = Number(payload.temperature);
    humidity = Number(payload.humidity);
    if (payload.value === null || payload.value === undefined || payload.value === "") value = null;
    if (payload.temperature === null || payload.temperature === undefined || payload.temperature === "") temperature = null;
    if (payload.humidity === null || payload.humidity === undefined || payload.humidity === "") humidity = null;
    if (payload.is_wet === true || payload.leak === true) statusText = "LEAK";
  } else {
    const text = body.trim();
    deviceId = request.headers["x-device-id"];
    const statusMatch = text.match(/STATUS\s*:\s*(OK|WARNING|LEAK)/i);
    const leakMatch = text.match(/LEAK\s*:\s*([^\r\n,;]+)/i);
    statusText = statusMatch ? statusMatch[1].toUpperCase() : "";
    if (leakMatch && /^(1|true|yes|wet|leak)$/i.test(leakMatch[1].trim())) {
      statusText = "LEAK";
    } else if (leakMatch && !statusText) {
      statusText = "OK";
    }
    const boardMatch = text.match(/BOARD\s*:\s*([^\r\n,;]+)/i);
    board = normalizeBoard(
      boardMatch?.[1] ||
      request.headers["x-device-board"] ||
      request.headers["x-board"],
    );
    const valueMatch = text.match(/(?:A0|VALUE)\s*:\s*(-?\d+(?:\.\d+)?)/i);
    const temperatureMatch = text.match(/(?:TEMP|TEMPERATURE)\s*:\s*(-?\d+(?:\.\d+)?)/i);
    const humidityMatch = text.match(/(?:HUM|HUMIDITY)\s*:\s*(-?\d+(?:\.\d+)?)/i);
    value = valueMatch ? Number(valueMatch[1]) : null;
    temperature = temperatureMatch ? Number(temperatureMatch[1]) : null;
    humidity = humidityMatch ? Number(humidityMatch[1]) : null;
  }

  deviceId = String(deviceId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(deviceId)) {
    throw new Error("Provide a valid device_id or X-Device-Id header");
  }
  if (!board) throw new Error("board must be Arduino Uno or ESP32");
  if (![null, undefined].includes(value) && !Number.isFinite(value)) throw new Error("value must be numeric");
  if (![null, undefined].includes(temperature) && !Number.isFinite(temperature)) throw new Error("temperature must be numeric");
  if (![null, undefined].includes(humidity) && !Number.isFinite(humidity)) throw new Error("humidity must be numeric");

  const isLeak = ["LEAK", "WET", "ALARM"].includes(statusText);
  const isTemperatureWarning =
    Number.isFinite(temperature) && (temperature < 5 || temperature > 70);
  const status = isLeak ? "LEAK" : statusText === "WARNING" || isTemperatureWarning ? "WARNING" : "OK";
  return {
    device_id: deviceId,
    board,
    status,
    value: value ?? null,
    temperature: temperature ?? null,
    humidity: humidity ?? null,
    received_at: new Date().toISOString(),
  };
}

const server = http.createServer(async (request, response) => {
  const requestOrigin = request.headers.origin;
  if (telemetryCorsOrigins.includes("*")) {
    response.setHeader("Access-Control-Allow-Origin", "*");
  } else if (requestOrigin && telemetryCorsOrigins.includes(requestOrigin)) {
    response.setHeader("Access-Control-Allow-Origin", requestOrigin);
    response.setHeader("Vary", "Origin");
  }
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-API-Key, X-Device-Id, X-Device-Board, X-Board");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  if (request.method === "GET" && request.url === "/api/telemetry") {
    try {
      sendJson(response, 200, readTelemetry());
    } catch (error) {
      sendJson(response, 500, { ok: false, error: "Could not read telemetry" });
    }
    return;
  }

  if (request.method === "POST" && request.url === "/api/telemetry") {
    if (TELEMETRY_API_KEY && request.headers["x-api-key"] !== TELEMETRY_API_KEY) {
      sendJson(response, 401, { ok: false, error: "Invalid or missing telemetry API key" });
      return;
    }
    try {
      const body = await readBody(request);
      const item = parseTelemetry(body, request);
      const telemetry = readTelemetry();
      telemetry[item.device_id] = item;
      fs.writeFileSync(TELEMETRY_FILE, JSON.stringify(telemetry, null, 2));
      sendJson(response, 200, { ok: true, telemetry: item });
    } catch (error) {
      sendJson(response, error.message.startsWith("Provide") ||
        error.message.startsWith("board") ||
        error.message.endsWith("numeric") ? 400 : 500,
      { ok: false, error: error.message });
    }
    return;
  }

  if (request.method === "GET" && request.url === "/api/status") {
    sendJson(response, 200, readStatus());
    return;
  }

  if (request.method === "POST" && request.url === "/api/status") {
    try {
      const update = await readJson(request);
      const status = readStatus();
      const id = String(update.id);
      let room = status.rooms.find((item) => item.id === id);
      if (!room) {
        room = { id, sensor: `Датчик №${status.rooms.length + 1}`, note: "", responsible: "", leaking: false, checkedAt: null, online: true };
        status.rooms.push(room);
      }
      room.leaking = Boolean(update.leaking);
      room.online = update.online !== false;
      room.checkedAt = new Date().toISOString();
      writeStatus(status);
      sendJson(response, 200, { ok: true, room });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return;
  }

  if (request.method === "POST" && request.url?.startsWith("/api/check/")) {
    const id = decodeURIComponent(request.url.split("/").pop());
    sendJson(response, 200, { ok: true, id, message: "Фізична перевірка потребує підключеного реле датчика" });
    return;
  }

  if (request.method === "POST" && request.url?.startsWith("/api/profile/")) {
    try {
      const id = decodeURIComponent(request.url.split("/").pop());
      const update = await readJson(request);
      const status = readStatus();
      let room = status.rooms.find((item) => item.id === id);
      if (!room) {
        room = {
          id,
          sensor: `Датчик №${status.rooms.length + 1}`,
          note: "",
          responsible: "",
          leaking: false,
          checkedAt: null,
          online: true,
        };
        status.rooms.push(room);
      }
      room.note = typeof update.note === "string" ? update.note.trim().slice(0, 500) : "";
      room.responsible = typeof update.responsible === "string"
        ? update.responsible.trim().slice(0, 200)
        : "";
      writeStatus(status);
      sendJson(response, 200, { ok: true, room });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return;
  }

  const pathname = new URL(request.url, "http://localhost").pathname;
  if (request.method !== "GET" || !publicFiles.has(pathname)) {
    sendJson(response, 404, { error: "Not found" });
    return;
  }

  const filename = pathname === "/" ? "index.html" : pathname.slice(1);
  const filePath = path.join(__dirname, filename);
  fs.readFile(filePath, (error, data) => {
    if (error) {
      sendJson(response, 404, { error: "File not found" });
      return;
    }
    const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".sql": "text/plain" };
    response.writeHead(200, { "Content-Type": types[path.extname(filePath)] || "application/octet-stream" });
    response.end(data);
  });
});

if (!fs.existsSync(DATA_FILE)) writeStatus(readStatus());
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Сайт запущено: http://localhost:${PORT}`);
  console.log(`Для Arduino: POST http://АДРЕСА-ПК:${PORT}/api/status`);
});
