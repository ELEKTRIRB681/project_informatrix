const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "status.json");
const publicFiles = new Set([
  "/",
  "/index.html",
  "/styles.css",
  "/app.js",
  "/firebase-config.js",
  "/firebase-rules.json",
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

const server = http.createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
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
