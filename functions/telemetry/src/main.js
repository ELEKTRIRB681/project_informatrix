const sdk = require("node-appwrite");

function parseBody(req) {
  if (req.bodyJson && typeof req.bodyJson === "object") return { payload: req.bodyJson };
  const rawBody = req.bodyText ?? req.bodyRaw ?? req.body ?? "";
  if (rawBody && typeof rawBody === "object") return { payload: rawBody };
  const text = String(rawBody);
  try {
    return { payload: JSON.parse(text) };
  } catch {
    return { text };
  }
}

function header(req, name) {
  const headers = req.headers || {};
  return headers[name.toLowerCase()] || headers[name] || "";
}

function parseTelemetry(payload, text) {
  let status = "";
  let waterRaw = null;
  let tempC = null;
  let humidity = null;
  let board = "";

  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    status = String(payload.status || "").toUpperCase();
    waterRaw = payload.value ?? payload.water_raw ?? null;
    tempC = payload.temperature ?? payload.temp_c ?? null;
    humidity = payload.humidity ?? null;
    board = String(payload.board || "");
    if (payload.is_wet === true || payload.leak === true) status = "LEAK";
  } else {
    const body = text || "";
    status = body.match(/STATUS\s*:\s*(OK|WARNING|LEAK)/i)?.[1]?.toUpperCase() || "";
    const leak = body.match(/LEAK\s*:\s*([^\r\n,;]+)/i)?.[1]?.trim() || "";
    if (/^(1|true|yes|wet|leak)$/i.test(leak)) status = "LEAK";
    const value = body.match(/(?:A0|VALUE|WATER_RAW)\s*:\s*(-?\d+(?:\.\d+)?)/i)?.[1];
    const temp = body.match(/(?:TEMP|TEMPERATURE)\s*:\s*(-?\d+(?:\.\d+)?)/i)?.[1];
    const humidityValue = body.match(/(?:HUM|HUMIDITY)\s*:\s*(-?\d+(?:\.\d+)?)/i)?.[1];
    waterRaw = value === undefined ? null : Number(value);
    tempC = temp === undefined ? null : Number(temp);
    humidity = humidityValue === undefined ? null : Number(humidityValue);
    board = body.match(/BOARD\s*:\s*([^\r\n,;]+)/i)?.[1]?.trim() || "";
  }

  const numericFields = [waterRaw, tempC, humidity];
  if (numericFields.some((value) => value !== null && !Number.isFinite(Number(value)))) {
    throw new Error("Telemetry numeric fields must be numbers");
  }
  if (waterRaw !== null && !Number.isInteger(Number(waterRaw))) {
    throw new Error("Water sensor value must be an integer");
  }
  waterRaw = waterRaw === null ? null : Number(waterRaw);
  tempC = tempC === null ? null : Number(tempC);
  humidity = humidity === null ? null : Number(humidity);
  const leakDetected = ["LEAK", "WET", "ALARM"].includes(status);
  const temperatureWarning = tempC !== null && (tempC < 5 || tempC > 70);
  const lastStatus = leakDetected
    ? "LEAK"
    : status === "WARNING" || temperatureWarning ? "WARNING" : "OK";

  return { lastStatus, waterRaw, tempC, humidity, board };
}

module.exports = async ({ req, res, log, error }) => {
  if (!["POST", "PUT"].includes(String(req.method || "POST").toUpperCase())) {
    return res.json({ ok: false, error: "Use POST" }, 405);
  }

  try {
    const { payload, text } = parseBody(req);
    const apiKey = String(
      payload?.api_key || header(req, "x-device-key") || header(req, "x-api-key"),
    ).trim();
    if (!apiKey) return res.json({ ok: false, error: "Missing device API key" }, 401);

    const client = new sdk.Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT)
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
      .setKey(process.env.APPWRITE_FUNCTION_API_KEY);
    const tablesDB = new sdk.TablesDB(client);
    const result = await tablesDB.listRows(
      process.env.APPWRITE_DATABASE_ID,
      process.env.APPWRITE_DEVICES_TABLE_ID || process.env.APPWRITE_DEVICES_COLLECTION_ID,
      [sdk.Query.equal("api_key", apiKey), sdk.Query.limit(1)],
    );
    const device = result.rows[0];
    if (!device) return res.json({ ok: false, error: "Unknown device key" }, 401);

    const parsed = parseTelemetry(payload, text);
    if (parsed.board) {
      const requestedBoard = parsed.board.toLowerCase().replace(/[\s-]+/g, "_");
      if (requestedBoard !== device.board) {
        return res.json({ ok: false, error: "Board does not match this device" }, 403);
      }
    }

    const update = {
      last_status: parsed.lastStatus,
      last_seen: new Date().toISOString(),
    };
    if (parsed.waterRaw !== null) update.water_raw = parsed.waterRaw;
    if (parsed.tempC !== null) update.temp_c = parsed.tempC;
    if (parsed.humidity !== null) update.humidity = parsed.humidity;

    const updated = await tablesDB.updateRow(
      process.env.APPWRITE_DATABASE_ID,
      process.env.APPWRITE_DEVICES_TABLE_ID || process.env.APPWRITE_DEVICES_COLLECTION_ID,
      device.$id,
      update,
    );
    return res.json({ ok: true, device_id: updated.$id, status: updated.last_status });
  } catch (caught) {
    error(caught.message);
    return res.json({ ok: false, error: "Invalid telemetry or Appwrite database error" }, 400);
  }
};
