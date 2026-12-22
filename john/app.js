const STORAGE_KEY = "loveLettersMemories";
const LETTER_KEY = "loveLettersLetter";
const MUSIC_KEY = "loveLettersMusic";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let syncChannel = null;

const state = {
  memories: loadJSON(STORAGE_KEY, []),
  filter: "all",
  search: "",
  photoData: "",
  musicUrl: localStorage.getItem(MUSIC_KEY) || "",
  playing: false,
  isViewer: new URLSearchParams(location.search).get("mode") === "view",
  editingId: null
};

function loadJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; }
  catch { return fallback; }
}

function saveMemories() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.memories));
  syncChannel?.postMessage({ type: "memories", value: state.memories });
}

function escapeHTML(value) {
  const div = document.createElement("div");
  div.textContent = value || "";
  return div.innerHTML;
}

function formatDate(dateString, options = {}) {
  if (!dateString) return "";
  const date = new Date(`${dateString}T12:00:00`);
  return new Intl.DateTimeFormat("en-US", {
    month: options.month || "short",
    day: options.day || "numeric",
    year: options.year || "numeric"
  }).format(date);
}

function startOfWeek(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(date.setDate(diff));
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
}

function getGroupLabel(memory, filter) {
  const date = new Date(`${memory.date}T12:00:00`);
  if (filter === "day") return formatDate(memory.date, { month: "long", day: "numeric", year: "numeric" });
  if (filter === "week") {
    const monday = new Date(`${startOfWeek(memory.date)}T12:00:00`);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return `${formatDate(monday.toISOString().slice(0, 10), { month: "long", day: "numeric", year: undefined })} - ${formatDate(sunday.toISOString().slice(0, 10), { month: "long", day: "numeric", year: "numeric" })}`;
  }
  if (filter === "month") return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
  return "";
}

function getGroupKey(memory, filter) {
  if (filter === "day") return memory.date;
  if (filter === "week") return startOfWeek(memory.date);
  if (filter === "month") return memory.date.slice(0, 7);
  return "all";
}

function getVisibleMemories() {
  return state.memories
    .filter((memory) => {
      if (!state.search) return true;
      const haystack = `${memory.title} ${memory.note}`.toLowerCase();
      return haystack.includes(state.search.toLowerCase());
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

function renderMemories() {
  const grid = $("#albumGrid");
  const visible = getVisibleMemories();
  $("#emptyState").hidden = visible.length !== 0;

  if (!visible.length) {
    grid.innerHTML = "";
    return;
  }

  const groups = new Map();
  visible.forEach((memory) => {
    const key = getGroupKey(memory, state.filter);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(memory);
  });

  grid.innerHTML = "";
  for (const [key, memories] of groups) {
    if (state.filter !== "all") {
      const heading = document.createElement("div");
      heading.className = "album-heading";
      heading.innerHTML = `<span>${escapeHTML(getGroupLabel(memories[0], state.filter))}</span>`;
      grid.appendChild(heading);
    }
    memories.forEach((memory, index) => grid.appendChild(createMemoryCard(memory, index)));
  }
}

function createMemoryCard(memory, index) {
  const card = document.createElement("article");
  card.className = "memory-card";
  card.style.animationDelay = `${Math.min(index * 55, 275)}ms`;
  card.innerHTML = `
    <div class="memory-card-inner" data-id="${memory.id}" role="button" tabindex="0" aria-label="Open ${escapeHTML(memory.title)}">
      <img src="${memory.photo}" alt="${escapeHTML(memory.title)}">
      <div class="card-actions">
        <button class="card-action" type="button" data-edit="${memory.id}" aria-label="Edit memory"><i data-lucide="pencil"></i></button>
        <button class="card-action delete-action" type="button" data-delete="${memory.id}" aria-label="Delete memory"><i data-lucide="trash-2"></i></button>
      </div>
      <button class="favorite-button ${memory.favorite ? "active" : ""}" type="button" data-favorite="${memory.id}" aria-label="Favorite memory">
        <i data-lucide="heart"></i>
      </button>
      <div class="card-overlay">
        <strong>${escapeHTML(memory.title)}</strong>
        <small>${escapeHTML(memory.note).slice(0, 58)}${memory.note?.length > 58 ? "..." : ""}</small>
      </div>
    </div>
    <div class="memory-caption">
      <strong>${escapeHTML(memory.title)}</strong>
      <span>${formatDate(memory.date)}</span>
    </div>
  `;
  card.querySelector("[data-edit]").addEventListener("click", (event) => {
    event.stopPropagation();
    openMemoryDialog(memory);
  });
  card.querySelector("[data-delete]").addEventListener("click", (event) => {
    event.stopPropagation();
    if (!confirm(`Delete "${memory.title}"?`)) return;
    state.memories = state.memories.filter((item) => item.id !== memory.id);
    saveMemories();
    renderMemories();
    renderFavorites();
    showToast("Memory deleted");
  });
  card.querySelector("[data-favorite]").addEventListener("click", (event) => {
    event.stopPropagation();
    memory.favorite = !memory.favorite;
    saveMemories();
    renderMemories();
    renderFavorites();
  });
  card.querySelector(".memory-card-inner").addEventListener("click", () => openViewer(memory));
  card.querySelector(".memory-card-inner").addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") openViewer(memory);
  });
  return card;
}

function renderFavorites() {
  const favorites = state.memories.filter((memory) => memory.favorite);
  const grid = $("#favoritesGrid");
  $("#favoritesEmpty").hidden = favorites.length !== 0;
  grid.innerHTML = "";
  favorites
    .sort((a, b) => b.date.localeCompare(a.date))
    .forEach((memory, index) => grid.appendChild(createMemoryCard(memory, index)));
}

function openViewer(memory) {
  $("#viewerImage").src = memory.photo;
  $("#viewerImage").alt = memory.title;
  $("#viewerDate").textContent = formatDate(memory.date, { month: "long", day: "numeric", year: "numeric" });
  $("#viewerTitle").textContent = memory.title;
  $("#viewerNote").textContent = memory.note || "A moment worth remembering.";
  $("#viewerDialog").showModal();
}

function openMemoryDialog(memory = null) {
  $("#memoryForm").reset();
  state.photoData = "";
  $("#photoPreview").hidden = true;
  $("#photoPreview").removeAttribute("src");
  $("#pickerPlaceholder").hidden = false;
  state.editingId = memory?.id || null;
  if (memory) {
    state.photoData = memory.photo;
    $("#photoPreview").src = memory.photo;
    $("#photoPreview").hidden = false;
    $("#pickerPlaceholder").hidden = true;
    $("#memoryTitle").value = memory.title;
    $("#memoryDate").value = memory.date;
    $("#memoryNote").value = memory.note || "";
    $(".dialog-header h2").textContent = "Edit this moment";
  } else {
    $("#memoryDate").value = new Date().toISOString().slice(0, 10);
    $(".dialog-header h2").textContent = "Save this moment";
  }
  $("#memoryDialog").showModal();
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function saveMemory() {
  const title = $("#memoryTitle").value.trim();
  const date = $("#memoryDate").value;
  const note = $("#memoryNote").value.trim();
  if (!state.photoData) return showToast("Please choose a photo");
  if (!title || !date) return showToast("Please add a title and date");

  if (state.editingId) {
    const memory = state.memories.find((item) => item.id === state.editingId);
    if (memory) Object.assign(memory, { title, date, note, photo: state.photoData });
  } else {
    state.memories.push({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`,
      title,
      date,
      note,
      photo: state.photoData,
      favorite: false
    });
  }
  saveMemories();
  state.editingId = null;
  $("#memoryDialog").close();
  renderMemories();
  showToast("Memory saved with love");
}

function switchView(viewName) {
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === viewName));
  ["memories", "letter", "favorites"].forEach((name) => {
    $(`#${name}View`).hidden = name !== viewName;
  });
  $("#sidebar").classList.remove("open");
  if (viewName === "favorites") renderFavorites();
}

function createPetals() {
  const field = $("#petalField");
  for (let i = 0; i < 15; i++) {
    const petal = document.createElement("span");
    petal.className = "petal";
    petal.style.left = `${Math.random() * 100}%`;
    petal.style.animationDuration = `${10 + Math.random() * 12}s`;
    petal.style.animationDelay = `${-Math.random() * 18}s`;
    petal.style.transform = `scale(${.5 + Math.random()})`;
    field.appendChild(petal);
  }

  for (let i = 0; i < 18; i++) {
    const bubble = document.createElement("span");
    const size = 24 + Math.random() * 48;
    bubble.className = "heart-bubble";
    bubble.style.width = `${size}px`;
    bubble.style.height = `${size}px`;
    bubble.style.left = `${Math.random() * 100}%`;
    bubble.style.animationDuration = `${12 + Math.random() * 16}s`;
    bubble.style.animationDelay = `${-Math.random() * 24}s`;
    bubble.style.setProperty("--heart-size", `${8 + size * .18}px`);
    bubble.style.animationTimingFunction = i % 2 ? "ease-in" : "ease-in-out";
    field.appendChild(bubble);
  }

  for (let i = 0; i < 28; i++) {
    const sparkle = document.createElement("span");
    sparkle.className = "sparkle";
    sparkle.style.left = `${Math.random() * 100}%`;
    sparkle.style.top = `${Math.random() * 100}%`;
    sparkle.style.animationDuration = `${2 + Math.random() * 4}s`;
    sparkle.style.animationDelay = `${-Math.random() * 5}s`;
    field.appendChild(sparkle);
  }
}

function setupLetter() {
  const saved = loadJSON(LETTER_KEY, {});
  $("#letterText").value = saved.text || "From the moment we met, ordinary days began to feel magical. Thank you for every laugh, every quiet moment, and every adventure we share.";
  $("#letterSignature").value = saved.signature || "";
  $("#letterDate").textContent = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(new Date());
}

function setupLiveBackground() {
  const slides = $$(".live-slide");
  if (slides.length < 2) return;
  let current = 0;
  setInterval(() => {
    slides[current].classList.remove("active");
    current = (current + 1) % slides.length;
    slides[current].classList.add("active");
  }, 7000);
}

function setupModeSelection() {
  $("#chooseEdit").addEventListener("click", () => {
    const url = new URL(location.href);
    url.searchParams.set("mode", "edit");
    location.href = url.href;
  });
  $("#chooseView").addEventListener("click", () => {
    const url = new URL(location.href);
    url.searchParams.set("mode", "view");
    location.href = url.href;
  });
}

function setupRole() {
  const params = new URLSearchParams(location.search);
  if (!params.has("mode")) return;
  $("#modeScreen")?.classList.add("exit");
  if (!state.isViewer) return;
  document.body.classList.add("viewer-mode");
  $("#letterText").readOnly = true;
  $("#letterSignature").readOnly = true;
  document.title = "Love Letters - Our Memories (View Only)";
}

function copyViewerLink() {
  const url = new URL(location.href);
  url.pathname = url.pathname.replace(/[^/]*$/, "viewer.html");
  url.search = "";
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(url.href).then(() => showToast("View-only link copied"));
  } else {
    const input = document.createElement("textarea");
    input.value = url.href;
    document.body.appendChild(input);
    input.select();
    document.execCommand("copy");
    input.remove();
    showToast("View-only link copied");
  }
}

function exportSystem() {
  const payload = {
    format: "love-letters-export",
    exportedAt: new Date().toISOString(),
    memories: state.memories,
    letter: loadJSON(LETTER_KEY, {}),
    music: localStorage.getItem(MUSIC_KEY) || ""
  };
  const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `love-letters-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
  showToast("Backup exported");
}

function importSystem(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const payload = JSON.parse(reader.result);
      if (payload.format !== "love-letters-export" || !Array.isArray(payload.memories)) {
        throw new Error("Invalid backup");
      }
      if (!confirm("Replace the current memories and letter with this backup?")) return;
      state.memories = payload.memories;
      saveMemories();
      if (payload.letter) localStorage.setItem(LETTER_KEY, JSON.stringify(payload.letter));
      if (payload.music) localStorage.setItem(MUSIC_KEY, payload.music);
      setupLetter();
      renderMemories();
      showToast("Backup imported");
    } catch {
      showToast("This is not a valid Love Letters backup");
    }
  };
  reader.readAsText(file);
}

function saveLetter() {
  localStorage.setItem(LETTER_KEY, JSON.stringify({
    text: $("#letterText").value,
    signature: $("#letterSignature").value.trim()
  }));
  syncChannel?.postMessage({
    type: "letter",
    value: { text: $("#letterText").value, signature: $("#letterSignature").value.trim() }
  });
  showToast("Your letter is saved");
}

function setupSync() {
  if (!("BroadcastChannel" in window)) return;
  syncChannel = new BroadcastChannel("love-letters-sync");
  syncChannel.onmessage = ({ data }) => {
    if (!data?.type) return;
    if (data.type === "memories") {
      state.memories = data.value;
      renderMemories();
      renderFavorites();
    }
    if (data.type === "letter") {
      $("#letterText").value = data.value.text || "";
      $("#letterSignature").value = data.value.signature || "";
    }
  };
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) {
      state.memories = loadJSON(STORAGE_KEY, []);
      renderMemories();
      renderFavorites();
    }
    if (event.key === LETTER_KEY) setupLetter();
  });
}

function setupMusic() {
  const player = $("#audioPlayer");
  if (state.musicUrl) {
    player.src = state.musicUrl;
    $("#trackStatus").textContent = "Ready to play";
  }
  $("#musicToggle").addEventListener("click", async () => {
    if (!state.musicUrl) {
      $("#musicInput").click();
      return;
    }
    if (state.playing) {
      player.pause();
    } else {
      try { await player.play(); }
      catch { showToast("Tap play again to start music"); }
    }
  });
  player.addEventListener("play", () => {
    state.playing = true;
    $("#playIcon").setAttribute("data-lucide", "pause");
    $("#trackStatus").textContent = "Now playing";
    lucide.createIcons();
  });
  player.addEventListener("pause", () => {
    state.playing = false;
    $("#playIcon").setAttribute("data-lucide", "play");
    $("#trackStatus").textContent = "Paused";
    lucide.createIcons();
  });
  $("#musicInput").addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 18 * 1024 * 1024) return showToast("Please choose a music file under 18 MB");
    const reader = new FileReader();
    reader.onload = () => {
      try {
        localStorage.setItem(MUSIC_KEY, reader.result);
        state.musicUrl = reader.result;
        player.src = reader.result;
        $("#trackTitle").textContent = file.name.replace(/\.[^/.]+$/, "");
        $("#trackStatus").textContent = "Ready to play";
        showToast("Music added");
      } catch {
        showToast("This music file is too large for local storage");
      }
    };
    reader.readAsDataURL(file);
  });
}

function init() {
  createPetals();
  setupSync();
  setupLetter();
  setupLiveBackground();
  setupModeSelection();
  setupMusic();
  setupRole();
  renderMemories();

  $("#addMemoryButton").addEventListener("click", openMemoryDialog);
  $("#emptyAddButton").addEventListener("click", openMemoryDialog);
  $("#saveMemory").addEventListener("click", saveMemory);
  $("#saveLetter").addEventListener("click", saveLetter);
  $("#shareButton").addEventListener("click", copyViewerLink);
  $("#exportButton").addEventListener("click", exportSystem);
  $("#importButton").addEventListener("click", () => $("#importInput").click());
  $("#importInput").addEventListener("change", (event) => {
    importSystem(event.target.files[0]);
    event.target.value = "";
  });
  $("#menuButton").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#viewerClose").addEventListener("click", () => $("#viewerDialog").close());

  $("#photoInput").addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return showToast("Please choose an image under 8 MB");
    const reader = new FileReader();
    reader.onload = () => {
      state.photoData = reader.result;
      $("#photoPreview").src = reader.result;
      $("#photoPreview").hidden = false;
      $("#pickerPlaceholder").hidden = true;
    };
    reader.readAsDataURL(file);
  });

  $$(".nav-item").forEach((item) => item.addEventListener("click", () => switchView(item.dataset.view)));

  $$(".filter-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      $$(".filter-tab").forEach((item) => item.classList.remove("active"));
      tab.classList.add("active");
      state.filter = tab.dataset.filter;
      renderMemories();
    });
  });

  $("#searchInput").addEventListener("input", (event) => {
    state.search = event.target.value;
    renderMemories();
  });

  $("#themeButton").addEventListener("click", () => {
    document.body.classList.toggle("dark");
    const dark = document.body.classList.contains("dark");
    $("#themeButton").innerHTML = `<i data-lucide="${dark ? "sun" : "moon"}"></i>`;
    lucide.createIcons();
  });

  lucide.createIcons();
}

init();
