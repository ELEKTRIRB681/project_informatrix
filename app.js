const config = window.APPWRITE_CONFIG || {};
const configured = Boolean(
  config.endpoint &&
  config.projectId &&
  config.databaseId &&
  config.devicesTableId &&
  config.telemetryFunctionId &&
  !config.projectId.includes("YOUR_"),
);

let sdk;
let client;
let account;
let tablesDB;
let currentUser = null;
let devices = [];
let authMode = "login";
let authBusy = false;
let realtimeUnsubscribe = null;
let refreshTimer = null;

const boardLabels = {
  arduino_uno: "Arduino Uno",
  esp32: "ESP32",
};

function nicknameToEmail(nickname) {
  return `${nickname.toLowerCase().trim()}@school-sensor.local`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatTime(value) {
  if (!value) return "Ще не надсилав";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Ще не надсилав";
  return new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("visible");
  setTimeout(() => toast.classList.remove("visible"), 3200);
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.authTab === mode);
  });
  document.getElementById("passwordRepeatRow").hidden = mode !== "register";
  document.getElementById("boardPicker").hidden = mode !== "register";
  document.getElementById("authPasswordRepeat").required = mode === "register";
  document.querySelectorAll('input[name="deviceBoard"]').forEach((input) => {
    input.required = mode === "register";
  });
  document.getElementById("authSubmit").textContent =
    mode === "register" ? "Зареєструватися" : "Увійти";
  document.getElementById("authPassword").autocomplete =
    mode === "register" ? "new-password" : "current-password";
  document.getElementById("authError").textContent = "";
}

function setAuthBusy(busy) {
  authBusy = busy;
  document.getElementById("authSubmit").disabled = busy;
  document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
    tab.disabled = busy;
  });
  document.getElementById("authSubmit").textContent = busy
    ? "Зачекайте..."
    : modeSubmitLabel();
}

function modeSubmitLabel() {
  return authMode === "register" ? "Зареєструватися" : "Увійти";
}

async function submitAuth(event) {
  event.preventDefault();
  if (authBusy) return;
  const errorElement = document.getElementById("authError");
  errorElement.textContent = "";
  if (!account) {
    errorElement.textContent = "Заповніть Appwrite IDs у appwrite-config.js.";
    return;
  }

  const nickname = document.getElementById("authNickname").value.trim();
  const password = document.getElementById("authPassword").value;
  if (!/^[a-zA-Z0-9._-]{3,50}$/.test(nickname)) {
    errorElement.textContent = "Нікнейм: 3–50 латинських літер, цифр, крапок, дефісів або _.";
    return;
  }
  if (authMode === "register") {
    if (password !== document.getElementById("authPasswordRepeat").value) {
      errorElement.textContent = "Паролі не співпадають.";
      return;
    }
    if (!document.querySelector('input[name="deviceBoard"]:checked')) {
      errorElement.textContent = "Оберіть плату проєкту.";
      return;
    }
  }

  setAuthBusy(true);
  try {
    const email = nicknameToEmail(nickname);
    if (authMode === "register") {
      const board = document.querySelector('input[name="deviceBoard"]:checked').value;
      await account.create(sdk.ID.unique(), email, password, nickname);
      await account.createEmailPasswordSession(email, password);
      await account.updatePrefs({ nickname: nickname.toLowerCase(), device_board: board });
    } else {
      await account.createEmailPasswordSession(email, password);
    }
    await loadCurrentSession();
  } catch (error) {
    errorElement.textContent = error.message || "Не вдалося виконати запит.";
  } finally {
    setAuthBusy(false);
  }
}

async function loadCurrentSession() {
  try {
    currentUser = await account.get();
  } catch (error) {
    if (error.code === 401) {
      currentUser = null;
      showAuth();
      return;
    }
    throw error;
  }

  const prefs = currentUser.prefs || {};
  const nickname = prefs.nickname || currentUser.name || currentUser.email.split("@")[0];
  const board = prefs.device_board;
  document.getElementById("authPage").hidden = true;
  document.getElementById("appDashboard").hidden = false;
  document.getElementById("currentNickname").textContent = nickname;
  document.getElementById("currentRole").textContent = boardLabels[board] || "Плата не обрана";
  document.getElementById("selectedBoardLabel").textContent =
    `Плата профілю: ${boardLabels[board] || "не обрана"}`;

  await loadDevices();
  subscribeDevices();
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => loadDevices().catch((error) => showToast(error.message)), 10000);
}

function showAuth() {
  currentUser = null;
  devices = [];
  document.getElementById("authPage").hidden = false;
  document.getElementById("appDashboard").hidden = true;
  if (realtimeUnsubscribe) realtimeUnsubscribe();
  realtimeUnsubscribe = null;
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
}

async function loadDevices() {
  if (!currentUser) return;
  const result = await tablesDB.listRows(
    config.databaseId,
    config.devicesTableId,
    [
      sdk.Query.equal("owner_id", currentUser.$id),
      sdk.Query.orderDesc("$updatedAt"),
      sdk.Query.limit(100),
    ],
  );
  devices = result.rows;
  renderDevices();
}

function subscribeDevices() {
  if (realtimeUnsubscribe) realtimeUnsubscribe();
  const channel =
    `tablesdb.${config.databaseId}.tables.${config.devicesTableId}.rows`;
  realtimeUnsubscribe = client.subscribe(channel, () => {
    loadDevices().catch((error) => showToast(error.message));
  });
}

function isOnline(device) {
  const lastSeen = new Date(device.last_seen || 0).getTime();
  return Number.isFinite(lastSeen) && Date.now() - lastSeen < 15000;
}

function filteredDevices() {
  const search = document.getElementById("deviceSearch").value.trim().toLowerCase();
  const filter = document.getElementById("deviceFilter").value;
  return devices.filter((device) => {
    const matchesSearch =
      !search ||
      device.name.toLowerCase().includes(search) ||
      device.$id.toLowerCase().includes(search);
    const matchesFilter = filter === "all" ||
      (filter === "online" && isOnline(device)) ||
      (filter === "alarm" && ["WARNING", "LEAK"].includes(device.last_status)) ||
      device.board === filter;
    return matchesSearch && matchesFilter;
  });
}

function statusLabel(status) {
  if (status === "LEAK") return "Протікання";
  if (status === "WARNING") return "Увага";
  return "Сухо, все в порядку";
}

function renderDevices() {
  if (!currentUser) return;
  const filtered = filteredDevices();
  const table = document.getElementById("roomsTable");
  table.innerHTML = filtered.map((device) => {
    const alarm = ["WARNING", "LEAK"].includes(device.last_status);
    return `
      <tr>
        <td><div class="room-cell"><span class="room-number">${escapeHtml(device.name.slice(0, 3))}</span><span>${escapeHtml(device.name)}</span></div></td>
        <td><span class="sensor-name">${escapeHtml(device.$id)}</span></td>
        <td><span class="sensor-name">${boardLabels[device.board] || "—"}</span></td>
        <td><div class="status-wrap ${device.last_status === "LEAK" ? "alert" : alarm ? "warning" : "normal"}"><span class="status-dot"></span><span>${statusLabel(device.last_status)}</span><small class="device-badge ${isOnline(device) ? "online" : "offline"}">${isOnline(device) ? "Онлайн" : "Офлайн"}</small></div></td>
        <td class="time-cell">${device.water_raw ?? "—"}</td>
        <td class="time-cell">${device.temp_c ?? "—"}</td>
        <td class="time-cell">${device.humidity ?? "—"}</td>
        <td class="time-cell">${formatTime(device.last_seen)}</td>
        <td><button class="action-button action-danger" type="button" data-delete-device="${escapeHtml(device.$id)}">Видалити</button></td>
      </tr>`;
  }).join("");

  document.getElementById("totalCount").textContent = devices.length;
  document.getElementById("normalCount").textContent =
    devices.filter((device) => !["WARNING", "LEAK"].includes(device.last_status)).length;
  document.getElementById("alertCount").textContent =
    devices.filter((device) => ["WARNING", "LEAK"].includes(device.last_status)).length;
  document.getElementById("lastUpdate").textContent = formatTime(new Date().toISOString());
  table.querySelectorAll("[data-delete-device]").forEach((button) => {
    button.addEventListener("click", () => deleteDevice(button.dataset.deleteDevice));
  });
  renderTelemetry();
}

function renderTelemetry() {
  const selected = devices.slice().sort((a, b) => {
    const aTime = new Date(a.last_seen || 0).getTime();
    const bTime = new Date(b.last_seen || 0).getTime();
    return bTime - aTime;
  })[0];
  const widget = document.getElementById("telemetryWidget");
  widget.classList.remove("telemetry-alert", "telemetry-warning-state");
  const warning = document.getElementById("telemetryWarning");
  warning.hidden = true;

  if (!selected || !selected.last_seen) {
    document.getElementById("telemetryTitle").textContent =
      selected ? `Очікування телеметрії · ${selected.name}` : "Додайте пристрій, щоб почати";
    document.getElementById("telemetryStatus").textContent = selected ? "—" : "—";
    document.getElementById("telemetryValue").textContent = "—";
    document.getElementById("telemetryTemperature").textContent = "—";
    document.getElementById("telemetryHumidity").textContent = "—";
    document.getElementById("telemetryBoard").textContent =
      selected ? boardLabels[selected.board] : "—";
    document.getElementById("telemetryUpdated").textContent = "—";
    document.getElementById("deviceConnection").className = "device-connection offline";
    document.getElementById("deviceConnectionText").textContent = "Офлайн";
    return;
  }

  const online = isOnline(selected);
  const leaking = selected.last_status === "LEAK";
  const isWarning = selected.last_status === "WARNING";
  widget.classList.toggle("telemetry-alert", leaking);
  widget.classList.toggle("telemetry-warning-state", isWarning);
  document.getElementById("telemetryTitle").textContent =
    `${selected.name} · ${leaking ? "ВИЯВЛЕНО ВОДУ" : isWarning ? "УВАГА" : "Стан датчика"}`;
  document.getElementById("telemetryStatus").textContent = selected.last_status;
  document.getElementById("telemetryValue").textContent = selected.water_raw ?? "—";
  document.getElementById("telemetryTemperature").textContent =
    selected.temp_c == null ? "—" : `${selected.temp_c} °C`;
  document.getElementById("telemetryHumidity").textContent =
    selected.humidity == null ? "—" : `${selected.humidity} %`;
  document.getElementById("telemetryBoard").textContent =
    `${boardLabels[selected.board] || "—"} · ${selected.$id}`;
  document.getElementById("telemetryUpdated").textContent = formatTime(selected.last_seen);
  document.getElementById("deviceConnection").className =
    `device-connection ${online ? "online" : "offline"}`;
  document.getElementById("deviceConnectionText").textContent = online ? "Онлайн" : "Офлайн";
  if (selected.temp_c != null && (selected.temp_c < 5 || selected.temp_c > 70)) {
    warning.hidden = false;
    warning.textContent = selected.temp_c < 5
      ? "Температура нижче 5°C"
      : "Температура вище 70°C";
  }
}

function generateDeviceKey() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function createDevice(event) {
  event.preventDefault();
  const board = currentUser.prefs?.device_board;
  if (!boardLabels[board]) {
    showToast("У профілі не знайдена плата. Увійдіть знову або повторіть реєстрацію.");
    return;
  }
  const name = document.getElementById("deviceName").value.trim();
  if (!name) return;
  const apiKey = generateDeviceKey();
  try {
    const createdDevice = await tablesDB.createRow(
      config.databaseId,
      config.devicesTableId,
      sdk.ID.unique(),
      {
        owner_id: currentUser.$id,
        name,
        board,
        api_key: apiKey,
        last_status: "OK",
      },
      [
        sdk.Permission.read(sdk.Role.user(currentUser.$id)),
        sdk.Permission.update(sdk.Role.user(currentUser.$id)),
        sdk.Permission.delete(sdk.Role.user(currentUser.$id)),
      ],
    );
    createdDevice.api_key = apiKey;
    createdDevice.name = name;
    devices.unshift(createdDevice);
    document.getElementById("addSensorForm").hidden = true;
    document.getElementById("deviceKeyValue").textContent = apiKey;
    document.getElementById("deviceKeyNotice").hidden = false;
    event.target.reset();
    renderDevices();
    showToast("Пристрій додано. Скопіюйте API key для прошивки.");
  } catch (error) {
    showToast(error.message || "Не вдалося створити пристрій.");
  }
}

async function deleteDevice(deviceId) {
  if (!window.confirm("Видалити пристрій і його телеметрію?")) return;
  try {
    await tablesDB.deleteRow(config.databaseId, config.devicesTableId, deviceId);
    devices = devices.filter((device) => device.$id !== deviceId);
    renderDevices();
  } catch (error) {
    showToast(error.message || "Не вдалося видалити пристрій.");
  }
}

async function copyDeviceKey() {
  try {
    await navigator.clipboard.writeText(document.getElementById("deviceKeyValue").textContent);
    showToast("Ключ скопійовано");
  } catch {
    showToast("Не вдалося скопіювати ключ");
  }
}

async function signOut() {
  try {
    await account.deleteSession("current");
    showAuth();
  } catch (error) {
    showToast(error.message || "Не вдалося вийти.");
  }
}

async function initialize() {
  if (!configured) {
    document.getElementById("authError").textContent =
      "Заповніть Appwrite IDs у appwrite-config.js.";
    return;
  }
  try {
    sdk = await import("https://cdn.jsdelivr.net/npm/appwrite@30.1.0/+esm");
    client = new sdk.Client().setEndpoint(config.endpoint).setProject(config.projectId);
    account = new sdk.Account(client);
    tablesDB = new sdk.TablesDB(client);
    document.getElementById("appwriteNotice").hidden = true;
    try {
      await loadCurrentSession();
    } catch (error) {
      if (error.code !== 401) throw error;
    }
  } catch (error) {
    document.getElementById("authError").textContent =
      error.message || "Не вдалося підключитися до Appwrite.";
  }
}

document.querySelectorAll("[data-auth-tab]").forEach((tab) =>
  tab.addEventListener("click", () => setAuthMode(tab.dataset.authTab)));
document.getElementById("authForm").addEventListener("submit", submitAuth);
document.getElementById("logoutButton").addEventListener("click", signOut);
document.getElementById("addSensorForm").addEventListener("submit", createDevice);
document.getElementById("newDeviceButton").addEventListener("click", () => {
  const form = document.getElementById("addSensorForm");
  form.hidden = !form.hidden;
  if (!form.hidden) document.getElementById("deviceName").focus();
});
document.getElementById("deviceSearch").addEventListener("input", renderDevices);
document.getElementById("deviceFilter").addEventListener("change", renderDevices);
document.getElementById("copyDeviceKey").addEventListener("click", copyDeviceKey);
document.getElementById("refreshButton").addEventListener("click", () =>
  loadDevices().catch((error) => showToast(error.message)));

setAuthMode("login");
initialize();
