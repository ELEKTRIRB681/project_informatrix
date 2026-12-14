const defaultRooms = [
  { id: "15", sensor: "Датчик №1", leaking: false, checkedAt: null, online: true },
  { id: "14", sensor: "Датчик №2", leaking: false, checkedAt: null, online: true },
  { id: "16", sensor: "Датчик №3", leaking: false, checkedAt: null, online: true },
];

let rooms = [...defaultRooms];
let toastTimer;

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

function statusForRoom(room) {
  if (!room.online) return { label: "Не на зв'язку", className: "offline" };
  if (room.leaking) return { label: "Протікання", className: "alert" };
  return { label: "Норма", className: "normal" };
}

function render() {
  const table = document.getElementById("roomsTable");
  table.innerHTML = rooms.map((room) => {
    const status = statusForRoom(room);
    return `
      <tr>
        <td>
          <div class="room-cell">
            <span class="room-number">${room.id}</span>
            <span>Кабінет ${room.id}</span>
          </div>
        </td>
        <td><span class="sensor-name">${room.sensor}</span></td>
        <td>
          <div class="status-wrap ${status.className}">
            <span class="status-dot"></span>
            <span>${status.label}</span>
          </div>
        </td>
        <td class="time-cell">${formatTime(room.checkedAt)}</td>
        <td><button class="action-button" type="button" data-room="${room.id}">
          Перевірити
        </button></td>
      </tr>
    `;
  }).join("");

  document.getElementById("totalCount").textContent = rooms.length;
  document.getElementById("normalCount").textContent =
    rooms.filter((room) => room.online && !room.leaking).length;
  document.getElementById("alertCount").textContent =
    rooms.filter((room) => room.leaking).length;

  table.querySelectorAll("[data-room]").forEach((button) => {
    button.addEventListener("click", () => checkRoom(button.dataset.room));
  });
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2600);
}

async function checkRoom(id) {
  try {
    const response = await fetch(`/api/check/${encodeURIComponent(id)}`, { method: "POST" });
    if (response.ok) {
      showToast(`Запит перевірки для кабінету ${id} надіслано`);
      await loadStatus();
    } else {
      showToast("Команда недоступна у демо-режимі");
    }
  } catch {
    showToast("Немає з'єднання з сервером");
  }
}

async function loadStatus() {
  const connection = document.getElementById("connection");
  const connectionText = document.getElementById("connectionText");
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    if (!response.ok) throw new Error("Status unavailable");
    const data = await response.json();
    rooms = data.rooms?.length ? data.rooms : defaultRooms;
    connection.className = "connection online";
    connectionText.textContent = "Сервер підключено";
  } catch {
    connection.className = "connection offline";
    connectionText.textContent = "Демо-режим";
  }

  document.getElementById("lastUpdate").textContent =
    new Intl.DateTimeFormat("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date());
  render();
}

document.getElementById("refreshButton").addEventListener("click", async (event) => {
  event.currentTarget.classList.add("loading");
  await loadStatus();
  event.currentTarget.classList.remove("loading");
});

render();
loadStatus();
setInterval(loadStatus, 5000);
