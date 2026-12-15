const firebaseConfig = window.FIREBASE_CONFIG || {};
const firebaseConfigured =
  firebaseConfig.apiKey &&
  firebaseConfig.databaseURL &&
  !firebaseConfig.apiKey.includes("YOUR_FIREBASE") &&
  !firebaseConfig.databaseURL.includes("YOUR_PROJECT");

let firebaseApp = null;
let auth = null;
let database = null;
let currentUser = null;
let currentProfile = null;
let users = {};
let sensors = {};
let authMode = "login";

const roleLabels = {
  admin: "Адмін",
  cleaner: "Прибиральниця",
  security: "Охорона",
  school_admin: "Адміністрація школи",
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
  if (!value) return "Очікується";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("visible");
  setTimeout(() => toast.classList.remove("visible"), 2600);
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.authTab === mode);
  });
  document.getElementById("passwordRepeatRow").hidden = mode !== "register";
  document.getElementById("roleRow").hidden = mode !== "register";
  document.getElementById("authPasswordRepeat").required = mode === "register";
  document.getElementById("authSubmit").textContent =
    mode === "register" ? "Зареєструватися" : "Увійти";
  document.getElementById("authError").textContent = "";
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!auth) {
    document.getElementById("authError").textContent =
      "Спочатку налаштуйте FIREBASE_CONFIG у firebase-config.js.";
    return;
  }

  const nickname = document.getElementById("authNickname").value.trim();
  const password = document.getElementById("authPassword").value;
  if (!/^[a-zA-Z0-9._-]{3,50}$/.test(nickname)) {
    document.getElementById("authError").textContent =
      "Нікнейм має містити 3–50 літер, цифр, крапок, дефісів або підкреслень.";
    return;
  }

  const email = nicknameToEmail(nickname);
  try {
    if (authMode === "register") {
      const repeat = document.getElementById("authPasswordRepeat").value;
      if (password !== repeat) {
        document.getElementById("authError").textContent = "Паролі не співпадають.";
        return;
      }
      const credential = await auth.createUserWithEmailAndPassword(email, password);
      const normalizedNickname = nickname.toLowerCase();
      await database.ref(`users/${credential.user.uid}`).set({
        id: credential.user.uid,
        nickname: normalizedNickname,
        role: document.getElementById("authRole").value,
        createdAt: new Date().toISOString(),
      });
    } else {
      await auth.signInWithEmailAndPassword(email, password);
    }
  } catch (error) {
    document.getElementById("authError").textContent =
      error.message || "Помилка авторизації.";
  }
}

async function initializeSession(user) {
  currentUser = user;
  if (!user) {
    currentProfile = null;
    document.getElementById("authPage").hidden = false;
    document.getElementById("appDashboard").hidden = true;
    return;
  }

  const profileSnapshot = await database.ref(`users/${user.uid}`).get();
  currentProfile = profileSnapshot.val();
  if (!currentProfile) {
    await auth.signOut();
    return;
  }

  document.getElementById("authPage").hidden = true;
  document.getElementById("appDashboard").hidden = false;
  document.getElementById("currentNickname").textContent = currentProfile.nickname;
  document.getElementById("currentRole").textContent =
    roleLabels[currentProfile.role] || currentProfile.role;

  const isAdmin = currentProfile.role === "admin";
  document.getElementById("adminPanel").hidden = !isAdmin;
  document.getElementById("sensorTools").hidden = !isAdmin;
  subscribeRealtime();
  if (isAdmin) subscribeUsers();
}

function subscribeRealtime() {
  database.ref("sensors").on("value", (snapshot) => {
    sensors = snapshot.val() || {};
    renderSensors();
  });
  database.ref(".info/connected").on("value", (snapshot) => {
    const connection = document.getElementById("connection");
    const text = document.getElementById("connectionText");
    if (snapshot.val() === true) {
      connection.className = "connection online";
      text.textContent = "Firebase підключено";
    } else {
      connection.className = "connection offline";
      text.textContent = "Немає зв'язку";
    }
  });
}

function subscribeUsers() {
  database.ref("users").on("value", (snapshot) => {
    users = snapshot.val() || {};
    renderAdminUsers();
  });
}

function visibleSensors() {
  const entries = Object.entries(sensors);
  if (["admin", "security", "school_admin"].includes(currentProfile.role)) {
    return entries;
  }
  return entries.filter(([, sensor]) => sensor.user_id === currentUser.uid);
}

function renderSensors() {
  const visible = visibleSensors();
  const table = document.getElementById("roomsTable");
  table.innerHTML = visible.map(([deviceId, sensor]) => {
    const isWet = sensor.is_wet === true;
    const statusClass = isWet ? "alert" : "normal";
    const statusLabel = isWet ? "Протікання" : "Сухо, все в порядку";
    const canEditLocation =
      ["admin", "school_admin"].includes(currentProfile.role);
    const canAck = ["admin", "security"].includes(currentProfile.role) && isWet;
    const canClean =
      ["admin", "cleaner"].includes(currentProfile.role) && isWet;
    const canDelete = currentProfile.role === "admin";
    const battery = Number.isFinite(Number(sensor.battery))
      ? `${sensor.battery}%`
      : "—";

    return `
      <tr>
        <td>
          <div class="room-cell">
            <span class="room-number">${escapeHtml(sensor.label || "—").slice(0, 3)}</span>
            <span>${escapeHtml(sensor.label || "Без назви")}</span>
          </div>
        </td>
        <td><span class="sensor-name">${escapeHtml(deviceId)}</span></td>
        <td><span class="sensor-name">9В · ${battery}</span></td>
        <td>
          <div class="status-wrap ${statusClass}">
            <span class="status-dot"></span>
            <span>${statusLabel}</span>
          </div>
        </td>
        <td class="time-cell">${formatTime(sensor.updated_at)}</td>
        <td>
          <div class="table-actions">
            ${canEditLocation ? `<button class="action-button profile-button" type="button" data-location="${escapeHtml(deviceId)}">Локація</button>` : ""}
            ${canAck ? `<button class="action-button" type="button" data-ack="${escapeHtml(deviceId)}">Прийнято в роботу</button>` : ""}
            ${canClean ? `<button class="action-button" type="button" data-clean="${escapeHtml(deviceId)}">Воду прибрано</button>` : ""}
            ${canDelete ? `<button class="action-button action-danger" type="button" data-delete="${escapeHtml(deviceId)}">Видалити</button>` : ""}
          </div>
        </td>
      </tr>
    `;
  }).join("");

  document.getElementById("totalCount").textContent = visible.length;
  document.getElementById("normalCount").textContent =
    visible.filter(([, sensor]) => sensor.is_wet !== true).length;
  document.getElementById("alertCount").textContent =
    visible.filter(([, sensor]) => sensor.is_wet === true).length;
  document.getElementById("lastUpdate").textContent =
    formatTime(new Date().toISOString());

  table.querySelectorAll("[data-location]").forEach((button) =>
    button.addEventListener("click", () => editLocation(button.dataset.location)),
  );
  table.querySelectorAll("[data-ack]").forEach((button) =>
    button.addEventListener("click", () => acknowledgeAlarm(button.dataset.ack)),
  );
  table.querySelectorAll("[data-clean]").forEach((button) =>
    button.addEventListener("click", () => markClean(button.dataset.clean)),
  );
  table.querySelectorAll("[data-delete]").forEach((button) =>
    button.addEventListener("click", () => deleteSensor(button.dataset.delete)),
  );
}

async function addSensor(event) {
  event.preventDefault();
  if (currentProfile.role !== "admin") return;
  const deviceId = document.getElementById("deviceId").value.trim();
  const label = document.getElementById("sensorLocation").value.trim();
  if (!deviceId || !label) return;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(deviceId)) {
    showToast("ID датчика може містити лише літери, цифри, _ і -");
    return;
  }

  await database.ref(`sensors/${deviceId}`).set({
    device_id: deviceId,
    label,
    is_wet: false,
    battery: 100,
    user_id: currentUser.uid,
    acknowledged: false,
    updated_at: new Date().toISOString(),
  });
  event.target.reset();
  showToast("Датчик прив’язано");
}

async function editLocation(deviceId) {
  const sensor = sensors[deviceId];
  const label = window.prompt("Назва локації датчика:", sensor?.label || "");
  if (label === null) return;
  await database.ref(`sensors/${deviceId}`).update({
    label: label.trim(),
    updated_at: new Date().toISOString(),
  });
  showToast("Локацію оновлено");
}

async function acknowledgeAlarm(deviceId) {
  await database.ref(`sensors/${deviceId}`).update({
    acknowledged: true,
    updated_at: new Date().toISOString(),
  });
  showToast("Тривогу перевірено");
}

async function markClean(deviceId) {
  await database.ref(`sensors/${deviceId}`).update({
    is_wet: false,
    acknowledged: true,
    updated_at: new Date().toISOString(),
  });
  showToast("Воду прибрано / сухо");
}

async function deleteSensor(deviceId) {
  if (!window.confirm(`Видалити датчик ${deviceId}?`)) return;
  await database.ref(`sensors/${deviceId}`).remove();
  showToast("Датчик видалено");
}

function renderAdminUsers() {
  const container = document.getElementById("adminUsers");
  container.innerHTML = Object.entries(users).map(([uid, profile]) => `
    <div class="admin-user-row">
      <strong>${escapeHtml(profile.nickname)}</strong>
      <select data-role-user="${uid}" aria-label="Роль користувача">
        ${Object.entries(roleLabels).map(([value, label]) =>
          `<option value="${value}" ${profile.role === value ? "selected" : ""}>${label}</option>`
        ).join("")}
      </select>
    </div>
  `).join("");

  container.querySelectorAll("[data-role-user]").forEach((select) => {
    select.addEventListener("change", async () => {
      await database.ref(`users/${select.dataset.roleUser}/role`).set(select.value);
      showToast("Роль користувача змінено");
    });
  });

  document.getElementById("usersJson").textContent =
    JSON.stringify(users, null, 2);
}

async function copyUsersJson() {
  const json = JSON.stringify(users, null, 2);
  await navigator.clipboard.writeText(json);
  showToast("users.json скопійовано");
}

function downloadUsersJson() {
  const blob = new Blob([JSON.stringify(users, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "users.json";
  link.click();
  URL.revokeObjectURL(url);
}

async function logout() {
  await auth.signOut();
}

document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
  tab.addEventListener("click", () => setAuthMode(tab.dataset.authTab));
});
document.getElementById("authForm").addEventListener("submit", handleAuthSubmit);
document.getElementById("logoutButton").addEventListener("click", logout);
document.getElementById("addSensorForm").addEventListener("submit", addSensor);
document.getElementById("copyUsersJson").addEventListener("click", copyUsersJson);
document.getElementById("downloadUsersJson").addEventListener("click", downloadUsersJson);
document.getElementById("refreshButton").addEventListener("click", () => {
  if (database) database.ref("sensors").once("value", (snapshot) => {
    sensors = snapshot.val() || {};
    renderSensors();
  });
});

if (firebaseConfigured) {
  firebaseApp = firebase.initializeApp(firebaseConfig);
  auth = firebaseApp.auth();
  database = firebaseApp.database();
  document.getElementById("firebaseNotice").hidden = true;
  auth.onAuthStateChanged((user) => {
    initializeSession(user).catch((error) => showToast(error.message));
  });
} else {
  document.getElementById("authPage").hidden = false;
  document.getElementById("appDashboard").hidden = true;
}

setAuthMode("login");
