const config = window.SUPABASE_CONFIG || {};
const supabaseConfigured =
  config.url &&
  config.anonKey &&
  !config.url.includes("YOUR_PROJECT") &&
  !config.anonKey.includes("YOUR_SUPABASE");

const supabase = supabaseConfigured
  ? window.supabase.createClient(config.url, config.anonKey)
  : null;

let currentUser = null;
let currentProfile = null;
let sensors = [];
let authMode = "login";
let realtimeChannel = null;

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
  document.getElementById("authPassword").autocomplete =
    mode === "register" ? "new-password" : "current-password";
  document.getElementById("authError").textContent = "";
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!supabase) {
    document.getElementById("authError").textContent =
      "Спочатку вкажіть URL і anon-key у supabase-config.js.";
    return;
  }

  const nickname = document.getElementById("authNickname").value.trim();
  const password = document.getElementById("authPassword").value;
  const email = nicknameToEmail(nickname);

  if (!/^[a-zA-Z0-9._-]{3,50}$/.test(nickname)) {
    document.getElementById("authError").textContent =
      "Нікнейм має містити 3–50 літер, цифр, крапок, дефісів або підкреслень.";
    return;
  }

  try {
    if (authMode === "register") {
      const passwordRepeat = document.getElementById("authPasswordRepeat").value;
      if (password !== passwordRepeat) {
        document.getElementById("authError").textContent =
          "Паролі не співпадають.";
        return;
      }

      const role = document.getElementById("authRole").value;
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { nickname, role } },
      });
      if (error) throw error;
      if (!data.session) {
        document.getElementById("authError").textContent =
          "Реєстрація створена. Підтвердіть email у налаштуваннях Supabase або увійдіть.";
        return;
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
    await initializeSession();
  } catch (error) {
    document.getElementById("authError").textContent =
      error.message || "Помилка авторизації.";
  }
}

async function initializeSession() {
  if (!supabase) return;

  const { data: sessionData } = await supabase.auth.getSession();
  currentUser = sessionData.session?.user || null;
  if (!currentUser) {
    document.getElementById("authPage").hidden = false;
    document.getElementById("appDashboard").hidden = true;
    return;
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id,nickname,role")
    .eq("id", currentUser.id)
    .single();
  if (error) throw error;

  currentProfile = profile;
  document.getElementById("authPage").hidden = true;
  document.getElementById("appDashboard").hidden = false;
  document.getElementById("currentNickname").textContent = profile.nickname;
  document.getElementById("currentRole").textContent =
    roleLabels[profile.role] || profile.role;

  document.getElementById("adminPanel").hidden = profile.role !== "admin";
  document.getElementById("sensorTools").hidden =
    !["admin", "school_admin", "cleaner"].includes(profile.role);

  await loadSensors();
  if (profile.role === "admin") await loadAdminUsers();
  subscribeToSensors();
}

async function loadSensors() {
  if (!supabase || !currentProfile) return;

  let query = supabase
    .from("sensors")
    .select("*")
    .order("updated_at", { ascending: false });

  const privileged = ["admin", "security", "school_admin"].includes(currentProfile.role);
  if (!privileged) query = query.eq("user_id", currentUser.id);

  const { data, error } = await query;
  if (error) throw error;
  sensors = data || [];
  renderSensors();
}

function renderSensors() {
  const table = document.getElementById("roomsTable");
  table.innerHTML = sensors.map((sensor) => {
    const isWet = Boolean(sensor.is_wet);
    const statusClass = isWet ? "alert" : "normal";
    const statusLabel = isWet ? "Протікання" : "Норма";
    const showLocationActions =
      ["admin", "school_admin"].includes(currentProfile.role);
    const canAck =
      ["admin", "security"].includes(currentProfile.role) && isWet;
    const canClean =
      ["admin", "cleaner"].includes(currentProfile.role) && isWet;
    const canDelete = currentProfile.role === "admin";

    return `
      <tr>
        <td>
          <div class="room-cell">
            <span class="room-number">${escapeHtml(sensor.location || "—").slice(0, 3)}</span>
            <span>${escapeHtml(sensor.location || "Без назви")}</span>
          </div>
        </td>
        <td>
          <span class="sensor-name">${escapeHtml(sensor.name || sensor.device_id)}</span>
        </td>
        <td><span class="sensor-name">${Number.isFinite(sensor.battery) ? `${sensor.battery}%` : "—"}</span></td>
        <td><span class="profile-value">${escapeHtml(sensor.note) || "—"}</span></td>
        <td><span class="profile-value">${escapeHtml(sensor.responsible) || "—"}</span></td>
        <td>
          <div class="status-wrap ${statusClass}">
            <span class="status-dot"></span>
            <span>${statusLabel}</span>
          </div>
        </td>
        <td class="time-cell">${formatTime(sensor.updated_at)}</td>
        <td>
          <div class="table-actions">
            ${showLocationActions ? `<button class="action-button profile-button" type="button" data-location="${escapeHtml(sensor.id)}">Редагувати</button>` : ""}
            ${canAck ? `<button class="action-button" type="button" data-ack="${escapeHtml(sensor.id)}">Прийнято в роботу</button>` : ""}
            ${canClean ? `<button class="action-button" type="button" data-clean="${escapeHtml(sensor.id)}">Воду прибрано</button>` : ""}
            ${canDelete ? `<button class="action-button action-danger" type="button" data-delete="${escapeHtml(sensor.id)}">Видалити</button>` : ""}
          </div>
        </td>
      </tr>
    `;
  }).join("");

  document.getElementById("totalCount").textContent = sensors.length;
  document.getElementById("normalCount").textContent =
    sensors.filter((sensor) => !sensor.is_wet).length;
  document.getElementById("alertCount").textContent =
    sensors.filter((sensor) => sensor.is_wet).length;
  document.getElementById("lastUpdate").textContent =
    new Intl.DateTimeFormat("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date());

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
  const deviceId = document.getElementById("deviceId").value.trim();
  const location = document.getElementById("sensorLocation").value.trim();

  const { error } = await supabase.from("sensors").insert({
    device_id: deviceId,
    name: location,
    location,
    user_id: currentUser.id,
  });
  if (error) {
    showToast(error.message);
    return;
  }
  event.target.reset();
  showToast("Датчик прив’язано до вашого акаунта");
  await loadSensors();
}

async function editLocation(sensorId) {
  const sensor = sensors.find((item) => item.id === sensorId);
  if (!sensor) return;
  const location = window.prompt("Назва локації датчика:", sensor.location || "");
  if (location === null) return;

  const { error } = await supabase
    .from("sensors")
    .update({ location: location.trim(), name: location.trim() })
    .eq("id", sensorId);
  if (error) showToast(error.message);
  else {
    showToast("Локацію оновлено");
    await loadSensors();
  }
}

async function acknowledgeAlarm(sensorId) {
  const { error } = await supabase
    .from("sensors")
    .update({
      alarm_acknowledged: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sensorId);
  if (error) showToast(error.message);
  else {
    showToast("Тривогу прийнято в роботу");
    await loadSensors();
  }
}

async function markClean(sensorId) {
  const { error } = await supabase
    .from("sensors")
    .update({
      is_wet: false,
      cleaned_at: new Date().toISOString(),
      alarm_acknowledged: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sensorId);
  if (error) showToast(error.message);
  else {
    showToast("Воду позначено як прибрану");
    await loadSensors();
  }
}

async function deleteSensor(sensorId) {
  if (!window.confirm("Видалити цей датчик?")) return;
  const { error } = await supabase.from("sensors").delete().eq("id", sensorId);
  if (error) showToast(error.message);
  else {
    showToast("Датчик видалено");
    await loadSensors();
  }
}

async function loadAdminUsers() {
  if (currentProfile.role !== "admin") return;
  const { data, error } = await supabase
    .from("profiles")
    .select("id,nickname,role")
    .order("nickname");
  if (error) {
    showToast(error.message);
    return;
  }

  const container = document.getElementById("adminUsers");
  container.innerHTML = (data || []).map((profile) => `
    <div class="admin-user-row">
      <strong>${escapeHtml(profile.nickname)}</strong>
      <select data-role-user="${profile.id}" aria-label="Роль користувача ${escapeHtml(profile.nickname)}">
        ${Object.entries(roleLabels).map(([value, label]) =>
          `<option value="${value}" ${profile.role === value ? "selected" : ""}>${label}</option>`
        ).join("")}
      </select>
    </div>
  `).join("");

  container.querySelectorAll("[data-role-user]").forEach((select) => {
    select.addEventListener("change", async () => {
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ role: select.value })
        .eq("id", select.dataset.roleUser);
      if (updateError) showToast(updateError.message);
      else showToast("Роль користувача змінено");
    });
  });
}

function subscribeToSensors() {
  if (!supabase) return;
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase
    .channel("sensor-status-live")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "sensors" },
      () => loadSensors(),
    )
    .subscribe();
}

async function logout() {
  if (realtimeChannel) await supabase.removeChannel(realtimeChannel);
  await supabase.auth.signOut();
  currentUser = null;
  currentProfile = null;
  document.getElementById("authPage").hidden = false;
  document.getElementById("appDashboard").hidden = true;
}

document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
  tab.addEventListener("click", () => setAuthMode(tab.dataset.authTab));
});
document.getElementById("authForm").addEventListener("submit", handleAuthSubmit);
document.getElementById("logoutButton").addEventListener("click", logout);
document.getElementById("addSensorForm").addEventListener("submit", addSensor);
document.getElementById("refreshButton").addEventListener("click", async (event) => {
  event.currentTarget.classList.add("loading");
  await loadSensors();
  event.currentTarget.classList.remove("loading");
});

if (supabaseConfigured) {
  document.getElementById("supabaseNotice").hidden = true;
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user) initializeSession().catch((error) => showToast(error.message));
  });
  initializeSession().catch((error) => {
    document.getElementById("authError").textContent = error.message;
  });
  setInterval(() => {
    if (currentUser) loadSensors().catch((error) => showToast(error.message));
  }, 3000);
} else {
  document.getElementById("authPage").hidden = false;
  document.getElementById("appDashboard").hidden = true;
}

setAuthMode("login");
