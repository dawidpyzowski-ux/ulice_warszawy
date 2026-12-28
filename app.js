"use strict";
/* Ulice Warszawy — mini gra PWA.
   Postępy: localStorage (osobno na każdym telefonie, bez kont).
   Powiadomienia push: celowo NIE udajemy, że działają z GitHub Pages.
   Miejsce na przyszły backend Web Push: funkcja maybeLocalReminder()
   pokazuje tylko lokalne powiadomienie przy otwartej grze; prawdziwy
   push o 19:00 wymaga serwera (np. Cloudflare Worker + cron), który
   przechowa subskrypcje i datę ostatniego treningu. */

const STORAGE_KEY = "ulice-warszawy-v1";
const SESSION_SIZE = 10;
const DAILY_GOAL = 10;
const UNLOCK_SCORE = 8;
const DISTRICT_ORDER = ["bielany", "zoliborz", "wola", "srodmiescie"];
const DISTRICT_EMOJI = { bielany: "🌳", zoliborz: "🏡", wola: "🏭", srodmiescie: "🏙️", mixed: "🗺️" };
const CLASS_NAMES = { 1: "Najważniejsze", 2: "Ważne", 3: "Pozostałe" };
const CLASS_EMOJI = { 1: "⭐", 2: "🌟", 3: "✨" };
const CANDIDATE_COLORS = ["#1cb0f6", "#ff9600", "#ce82ff", "#ff4b4b"];
const LETTERS = ["A", "B", "C", "D"];

const BADGES = [
  { id: "first-session", emoji: "🎈", name: "Pierwsza sesja", desc: "Ukończ pierwszą sesję" },
  { id: "perfect", emoji: "💎", name: "Bez błędów", desc: "Sesja 10/10" },
  { id: "combo-5", emoji: "🔥", name: "Combo x5", desc: "5 dobrych z rzędu" },
  { id: "combo-10", emoji: "🚀", name: "Combo x10", desc: "10 dobrych z rzędu" },
  { id: "streak-3", emoji: "📅", name: "Seria 3 dni", desc: "Trenuj 3 dni z rzędu" },
  { id: "streak-7", emoji: "🏆", name: "Seria 7 dni", desc: "Trenuj tydzień z rzędu" },
  { id: "streak-30", emoji: "👑", name: "Seria 30 dni", desc: "Trenuj miesiąc z rzędu" },
  { id: "correct-50", emoji: "🎯", name: "50 trafień", desc: "50 dobrych odpowiedzi" },
  { id: "correct-200", emoji: "🧭", name: "200 trafień", desc: "200 dobrych odpowiedzi" },
  { id: "mastered-10", emoji: "🗺️", name: "10 ulic", desc: "Opanuj 10 ulic" },
  { id: "mastered-50", emoji: "🏙️", name: "50 ulic", desc: "Opanuj 50 ulic" },
  { id: "explorer", emoji: "🧳", name: "Odkrywca", desc: "Zagraj we wszystkich 4 dzielnicach" },
  { id: "unlock-3", emoji: "🔓", name: "Trudny poziom", desc: "Odblokuj klasę „Pozostałe”" },
];

/* ---------------- czyste funkcje pomocnicze (testowalne w Node) ---------------- */

function todayStr(date) {
  const d = date || new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return todayStr(dt);
}

/** Aktualizuje serię dni po osiągnięciu celu dziennego. Zwraca nową serię. */
function computeStreak(prevStreak, lastTrainingDate, today) {
  if (lastTrainingDate === today) return Math.max(prevStreak, 1);
  if (lastTrainingDate === addDaysStr(today, -1)) return prevStreak + 1;
  return 1;
}

function haversineM(a, b) {
  const R = 6371000;
  const p1 = (a[0] * Math.PI) / 180, p2 = (b[0] * Math.PI) / 180;
  const dp = p2 - p1, dl = ((b[1] - a[1]) * Math.PI) / 180;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Rdzeń nazwy do unikania dystraktorów o tej samej nazwie własnej. */
function coreName(name) {
  const cleaned = name.replace(/[„”"']/g, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (!parts.length) return cleaned.toLowerCase();
  let last = parts[parts.length - 1];
  if (/^(I|II|III|IV|V|\d+)$/.test(last) && parts.length > 1) {
    last = parts[parts.length - 2] + " " + last;
  }
  return last.toLowerCase();
}

/** Waga losowania ulicy: błędne i nieopanowane wracają częściej. */
function streetWeight(srs, today) {
  if (!srs) return 3; // nowa ulica
  const byMastery = [7, 5, 3.5, 2, 1.2, 0.7];
  let w = byMastery[Math.min(5, Math.max(0, srs.m || 0))];
  if (srs.due && srs.due <= today) w *= 1.8; // czas na powtórkę
  if (srs.last === today && (srs.m || 0) >= 3) w *= 0.4; // dziś już opanowana
  return w;
}

/** Aktualizacja spaced repetition po odpowiedzi. mastery 0..5. */
function updateSrs(prev, correct, today) {
  const s = Object.assign({ m: 0, c: 0, w: 0, last: null, due: null }, prev || {});
  s.last = today;
  if (correct) {
    s.c += 1;
    s.m = Math.min(5, s.m + 1);
    const intervals = [1, 1, 2, 4, 7, 14];
    s.due = addDaysStr(today, intervals[s.m]);
  } else {
    s.w += 1;
    s.m = Math.max(0, s.m - 1);
    s.due = today; // wróć jeszcze dziś / w tej sesji
  }
  return s;
}

function xpForAnswer(correct, comboAfter, hintUsed) {
  if (!correct) return 0;
  const base = hintUsed ? 6 : 10;
  const comboBonus = Math.min(10, Math.max(0, comboAfter - 1) * 2);
  return base + (hintUsed ? Math.floor(comboBonus / 2) : comboBonus);
}

function shuffle(arr, rng) {
  const rand = rng || Math.random;
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function weightedPick(pool, weights, rng) {
  const rand = rng || Math.random;
  let total = 0;
  for (const w of weights) total += w;
  let r = rand() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/**
 * Wybiera 3 dystraktory: ta sama dzielnica i klasa, preferowany ten sam
 * typ (ul./al./plac/most), bez tej samej nazwy rdzeniowej, w rozsądnej
 * odległości (ważne w trybie wskazywania na mapie).
 */
function pickDistractors(target, allStreets, rng) {
  const rand = rng || Math.random;
  const targetCore = coreName(target.n);
  let candidates = allStreets.filter((s) =>
    s.id !== target.id && s.d === target.d && s.c === target.c &&
    coreName(s.n) !== targetCore);
  if (candidates.length < 3) {
    candidates = allStreets.filter((s) =>
      s.id !== target.id && s.d === target.d && coreName(s.n) !== targetCore);
  }
  const scored = candidates.map((s) => {
    const dist = haversineM(target.ctr, s.ctr);
    let score = rand() * 2;
    if (s.t === target.t) score += 3;
    if (dist >= 350 && dist <= 2800) score += 3;
    else if (dist > 2800 && dist <= 5000) score += 1;
    if (dist < 180) score -= 2; // za blisko: linie nachodzą na siebie
    return { s, score };
  }).sort((a, b) => b.score - a.score);
  // Losuj spośród najlepszych, żeby zestawy się nie powtarzały.
  const top = scored.slice(0, Math.max(12, scored.length));
  return shuffle(top.slice(0, 14), rand).slice(0, 3).map((x) => x.s);
}

function defaultState() {
  return {
    xp: 0,
    totalCorrect: 0,
    totalAnswered: 0,
    sessionsCompleted: 0,
    perfectSessions: 0,
    bestComboEver: 0,
    streakDays: 0,
    lastTrainingDate: null,
    daily: { date: todayStr(), count: 0, correct: 0, goalCounted: false },
    unlocked: { bielany: 1, zoliborz: 1, wola: 1, srodmiescie: 1 },
    bestScores: {},
    districtsPlayed: [],
    streets: {},
    badges: [],
    settings: { sound: true, reminderEnabled: true, reminderTime: "19:00" },
    lastReminderDate: null,
  };
}

function masteredCount(state) {
  return Object.values(state.streets).filter((s) => (s.m || 0) >= 3).length;
}

/** Zwraca id nowo zdobytych odznak (i dopisuje je do stanu). */
function checkBadges(state, session) {
  const earned = [];
  const has = (id) => state.badges.includes(id);
  const give = (id, cond) => {
    if (cond && !has(id)) { state.badges.push(id); earned.push(id); }
  };
  give("first-session", state.sessionsCompleted >= 1);
  give("perfect", state.perfectSessions >= 1);
  give("combo-5", state.bestComboEver >= 5);
  give("combo-10", state.bestComboEver >= 10);
  give("streak-3", state.streakDays >= 3);
  give("streak-7", state.streakDays >= 7);
  give("streak-30", state.streakDays >= 30);
  give("correct-50", state.totalCorrect >= 50);
  give("correct-200", state.totalCorrect >= 200);
  give("mastered-10", masteredCount(state) >= 10);
  give("mastered-50", masteredCount(state) >= 50);
  give("explorer", DISTRICT_ORDER.every((d) => state.districtsPlayed.includes(d)));
  give("unlock-3", Object.values(state.unlocked).some((v) => v >= 3));
  if (session) { /* odznaki sesyjne liczone przez pola stanu powyżej */ }
  return earned;
}

/* ---------------- Syrenka (własna grafika SVG) ---------------- */

function syrenkaSvg(mood) {
  const m = mood || "neutral";
  const eyes = m === "happy" || m === "celebrate"
    ? '<path d="M78 62 q6 -7 12 0" stroke="#3c3c3c" stroke-width="3.5" fill="none" stroke-linecap="round"/>' +
      '<path d="M110 62 q6 -7 12 0" stroke="#3c3c3c" stroke-width="3.5" fill="none" stroke-linecap="round"/>'
    : '<circle cx="84" cy="60" r="4" fill="#3c3c3c"/><circle cx="116" cy="60" r="4" fill="#3c3c3c"/>' +
      '<circle cx="85.5" cy="58.5" r="1.4" fill="#fff"/><circle cx="117.5" cy="58.5" r="1.4" fill="#fff"/>';
  const brows = m === "sad"
    ? '<path d="M76 50 l14 5" stroke="#8a5a00" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M124 50 l-14 5" stroke="#8a5a00" stroke-width="3" stroke-linecap="round"/>'
    : "";
  const mouth = m === "happy" || m === "celebrate"
    ? '<path d="M88 74 q12 12 24 0 q-3 12 -12 12 q-9 0 -12 -12z" fill="#a61c1c"/>' +
      '<path d="M93 82 q7 4 14 0 q-2 5 -7 5 q-5 0 -7 -5z" fill="#ff8fa3"/>'
    : m === "sad"
      ? '<path d="M90 82 q10 -8 20 0" stroke="#a61c1c" stroke-width="3.5" fill="none" stroke-linecap="round"/>'
      : '<path d="M89 74 q11 9 22 0" stroke="#a61c1c" stroke-width="3.5" fill="none" stroke-linecap="round"/>';
  const tear = m === "sad"
    ? '<path d="M74 68 q5 8 0 12 q-5 -4 0 -12z" fill="#1cb0f6"/>'
    : "";
  const anim = m === "celebrate" ? "mascot-celebrate" : "mascot-bob";
  return (
    '<svg class="' + anim + '" viewBox="0 0 200 200" role="img" aria-label="Syrenka">' +
    // ogon
    '<path d="M100 112 C92 136 78 150 56 152 C68 162 70 174 62 188 C82 184 96 172 102 154 C108 172 122 184 142 188 C134 174 136 162 148 152 C126 150 110 136 104 112 Z" fill="#12b5a5"/>' +
    '<path d="M102 154 C108 172 122 184 142 188 C134 174 136 162 148 152 C130 150 116 140 107 124 C106 136 104 146 102 154Z" fill="#0e9488" opacity="0.55"/>' +
    '<path d="M82 132 q20 10 40 0" stroke="#0e9488" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.6"/>' +
    // włosy z tyłu
    '<ellipse cx="100" cy="66" rx="40" ry="46" fill="#f7b731"/>' +
    // tułów
    '<path d="M84 92 q16 -8 32 0 l4 26 q-20 8 -40 0 Z" fill="#ffd9b3"/>' +
    '<path d="M82 100 q18 8 36 0 l2 14 q-20 8 -40 0 Z" fill="#ff4b4b"/>' +
    // ręka z mieczem (prawa)
    '<path d="M116 98 q22 -6 30 -24" stroke="#ffd9b3" stroke-width="11" fill="none" stroke-linecap="round"/>' +
    '<path d="M150 38 L158 12 L164 40 L152 76 Z" fill="#cfd8dc" stroke="#90a4ae" stroke-width="2"/>' +
    '<rect x="140" y="72" width="24" height="7" rx="3" fill="#ffc800" transform="rotate(24 152 75)"/>' +
    '<circle cx="147" cy="76" r="7" fill="#ffd9b3"/>' +
    // tarcza (lewa)
    '<path d="M52 92 q14 -6 28 0 v22 q0 20 -14 28 q-14 -8 -14 -28 Z" fill="#e63946" stroke="#b71c1c" stroke-width="3"/>' +
    '<path d="M66 100 l3.5 8 8.5 1 -6 6 1.5 8.5 -7.5 -4 -7.5 4 1.5 -8.5 -6 -6 8.5 -1 Z" fill="#fff"/>' +
    '<path d="M84 98 q-16 2 -24 10" stroke="#ffd9b3" stroke-width="11" fill="none" stroke-linecap="round"/>' +
    // twarz
    '<circle cx="100" cy="62" r="27" fill="#ffd9b3"/>' +
    '<path d="M73 58 q2 -30 27 -30 q25 0 27 30 q-8 -16 -27 -16 q-19 0 -27 16Z" fill="#f7b731"/>' +
    '<circle cx="76" cy="72" r="6" fill="#ffb3c1" opacity="0.8"/>' +
    '<circle cx="124" cy="72" r="6" fill="#ffb3c1" opacity="0.8"/>' +
    brows + eyes + mouth + tear +
    // korona
    '<path d="M84 30 l6 -14 l10 10 l10 -10 l6 14 q-16 6 -32 0Z" fill="#ffc800" stroke="#e0a800" stroke-width="2"/>' +
    "</svg>"
  );
}

/* ---------------- dźwięki (WebAudio, bez plików) ---------------- */

let audioCtx = null;
function playTone(freq, startOffset, duration, type, volume) {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + startOffset;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type || "sine";
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(volume || 0.12, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}
function playSound(kind, enabled) {
  if (!enabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch (e) { return; }
  if (kind === "correct") { playTone(660, 0, 0.16); playTone(880, 0.11, 0.22); }
  else if (kind === "wrong") { playTone(220, 0, 0.25, "triangle", 0.1); playTone(174, 0.14, 0.3, "triangle", 0.1); }
  else if (kind === "click") { playTone(520, 0, 0.07, "sine", 0.05); }
  else if (kind === "fanfare") {
    [523, 659, 784, 1047].forEach((f, i) => playTone(f, i * 0.13, 0.3, "triangle", 0.13));
  }
}

/* ---------------- stan gry ---------------- */

let DATA = null;          // {districts, streets, meta}
let state = defaultState();
let selectedDistrict = "bielany";
let selectedClass = 1;
let session = null;
let map = null;
let mapLayers = [];
let deferredInstallPrompt = null;

const $ = (id) => document.getElementById(id);

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const base = defaultState();
      state = Object.assign(base, parsed);
      state.settings = Object.assign(base.settings, parsed.settings || {});
      state.unlocked = Object.assign(base.unlocked, parsed.unlocked || {});
      state.daily = Object.assign(base.daily, parsed.daily || {});
    }
  } catch (e) { state = defaultState(); }
  rolloverDaily();
}

function rolloverDaily() {
  const today = todayStr();
  if (state.daily.date !== today) {
    state.daily = { date: today, count: 0, correct: 0, goalCounted: false };
  }
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* brak miejsca */ }
}

function districtById(id) {
  return DATA.districts.find((d) => d.id === id);
}
function streetsOf(districtId, cls) {
  return DATA.streets.filter((s) => s.d === districtId && (cls == null || s.c === cls));
}
function districtMastered(districtId) {
  return streetsOf(districtId).filter((s) => ((state.streets[s.id] || {}).m || 0) >= 3).length;
}
function accuracy() {
  return state.totalAnswered ? Math.round((state.totalCorrect / state.totalAnswered) * 100) : 0;
}
function reminderDue(now) {
  if (!state.settings.reminderEnabled) return false;
  rolloverDaily();
  if (state.daily.count >= DAILY_GOAL) return false;
  const [h, m] = (state.settings.reminderTime || "19:00").split(":").map(Number);
  const d = now || new Date();
  return d.getHours() * 60 + d.getMinutes() >= h * 60 + m;
}
function streakAtRisk(now) {
  rolloverDaily();
  return state.streakDays > 0 &&
    state.lastTrainingDate === addDaysStr(todayStr(), -1) &&
    state.daily.count < DAILY_GOAL;
}

/* ---------------- ekran główny ---------------- */

function showView(name) {
  ["homeView", "quizView", "summaryView"].forEach((id) => {
    $(id).classList.toggle("hidden", id !== name);
  });
  window.scrollTo({ top: 0 });
}

function renderTopStats() {
  $("statStreak").textContent = state.streakDays;
  $("statXp").textContent = state.xp;
  $("soundBtn").textContent = state.settings.sound ? "🔊" : "🔇";
}

function renderHero() {
  rolloverDaily();
  const goal = state.daily.count;
  const due = reminderDue();
  const risk = streakAtRisk();
  let mood = "neutral";
  let text;
  if (goal >= DAILY_GOAL) {
    mood = "celebrate";
    text = "Cel dzienny zaliczony! 🎉 Seria " + state.streakDays +
      " dni trwa. Możesz grać dalej dla przyjemności albo wrócić jutro.";
  } else if (risk && due) {
    mood = "sad";
    text = "Twoja seria " + state.streakDays + " dni jest zagrożona! 😢 " +
      "Zrób jedną sesję, zanim dzień się skończy.";
  } else if (risk) {
    mood = "neutral";
    text = "Masz serię " + state.streakDays + " dni! Jedna sesja dziś i seria rośnie. 💪";
  } else if (state.sessionsCompleted === 0) {
    text = "Cześć! Jestem Syrenka. Nauczmy się dziś kilku warszawskich ulic — zacznijmy od Bielan!";
  } else {
    text = "Witaj z powrotem! Do celu dziennego brakuje Ci " +
      Math.max(0, DAILY_GOAL - goal) + " pytań. Damy radę! 🗺️";
  }
  $("heroMascot").innerHTML = syrenkaSvg(mood);
  $("heroBubble").textContent = text;
  $("dailyGoalText").textContent = Math.min(goal, DAILY_GOAL) + "/" + DAILY_GOAL + " pytań";
  $("dailyGoalBar").style.width = Math.min(100, (goal / DAILY_GOAL) * 100) + "%";
  $("dailyGoalBarWrap").setAttribute("aria-valuenow", Math.min(goal, DAILY_GOAL));

  const banner = $("reminderBanner");
  if (due) {
    banner.classList.remove("hidden");
    banner.innerHTML = "🔔 Jest już po " + state.settings.reminderTime +
      ", a dziś nie było jeszcze pełnego treningu. " +
      (risk ? "Twoja seria dni jest zagrożona! " : "") +
      '<button class="btn btn-primary" id="bannerStartBtn" type="button" style="margin-left:8px">Graj teraz</button>';
    const btn = $("bannerStartBtn");
    if (btn) btn.addEventListener("click", () => startSession());
  } else {
    banner.classList.add("hidden");
    banner.innerHTML = "";
  }
}

function renderDistricts() {
  const grid = $("districtGrid");
  grid.innerHTML = "";
  for (const id of DISTRICT_ORDER) {
    const d = districtById(id);
    const total = streetsOf(id).length;
    const mastered = districtMastered(id);
    const unlocked = state.unlocked[id] || 1;
    const card = document.createElement("button");
    card.type = "button";
    card.className = "district-card" + (selectedDistrict === id ? " selected" : "");
    card.setAttribute("aria-pressed", selectedDistrict === id ? "true" : "false");
    const dots = [1, 2, 3].map((c) => (c <= unlocked ? "🟢" : "⚪")).join("");
    card.innerHTML =
      '<div class="d-emoji">' + DISTRICT_EMOJI[id] + "</div>" +
      '<div class="d-name">' + d.name + "</div>" +
      '<div class="d-meta">Opanowane: ' + mastered + " / " + total + " ulic<br>Odblokowana klasa: " +
      CLASS_NAMES[unlocked] + "</div>" +
      '<div class="progress-track d-bar"><div class="progress-fill" style="width:' +
      (total ? Math.round((mastered / total) * 100) : 0) + '%"></div></div>' +
      '<div class="class-dots" title="Klasy ulic">' + dots + "</div>";
    card.addEventListener("click", () => {
      selectedDistrict = id;
      selectedClass = Math.min(selectedClass, state.unlocked[id] || 1);
      playSound("click", state.settings.sound);
      renderDistricts();
      renderLevelCard();
    });
    grid.appendChild(card);
  }
  const mixed = document.createElement("button");
  mixed.type = "button";
  mixed.className = "district-card mixed" + (selectedDistrict === "mixed" ? " selected" : "");
  mixed.setAttribute("aria-pressed", selectedDistrict === "mixed" ? "true" : "false");
  mixed.innerHTML =
    '<div class="d-emoji">' + DISTRICT_EMOJI.mixed + "</div>" +
    '<div class="d-name">Wszystkie 4 dzielnice</div>' +
    '<div class="d-meta">Tryb mieszany: ulice ze wszystkich czterech dzielnic, ' +
    "z klas, które masz już odblokowane w każdej z nich.</div>";
  mixed.addEventListener("click", () => {
    selectedDistrict = "mixed";
    playSound("click", state.settings.sound);
    renderDistricts();
    renderLevelCard();
  });
  grid.appendChild(mixed);
}

function renderLevelCard() {
  const title = $("levelTitle");
  const desc = $("levelDesc");
  const buttons = $("levelButtons");
  buttons.innerHTML = "";
  if (selectedDistrict === "mixed") {
    title.textContent = "🗺️ Tryb mieszany";
    desc.textContent = "10 pytań ze wszystkich 4 dzielnic. W każdej dzielnicy losujemy " +
      "z klas odblokowanych na tym telefonie — im dalej zajdziesz, tym trudniejszy miks. " +
      "Kolejne klasy odblokowujesz w sesjach pojedynczych dzielnic.";
    buttons.classList.add("hidden");
  } else {
    buttons.classList.remove("hidden");
    const d = districtById(selectedDistrict);
    const unlocked = state.unlocked[selectedDistrict] || 1;
    title.textContent = DISTRICT_EMOJI[selectedDistrict] + " " + d.name;
    desc.textContent = "Wybierz klasę ulic. Kolejną klasę odblokujesz wynikiem co najmniej " +
      UNLOCK_SCORE + "/10 w tej dzielnicy.";
    for (const cls of [1, 2, 3]) {
      const btn = document.createElement("button");
      btn.type = "button";
      const locked = cls > unlocked;
      btn.className = "level-btn" +
        (selectedClass === cls ? " selected" : "") + (locked ? " locked" : "");
      const count = streetsOf(selectedDistrict, cls).length;
      const best = state.bestScores[selectedDistrict + "-" + cls];
      btn.innerHTML = (locked ? "🔒 " : CLASS_EMOJI[cls] + " ") + CLASS_NAMES[cls] +
        "<small>" + count + " ulic" +
        (best != null ? " · rekord " + best + "/10" : "") + "</small>";
      btn.addEventListener("click", () => {
        if (locked) {
          desc.textContent = "🔒 Klasa „" + CLASS_NAMES[cls] + "” w dzielnicy " + d.name +
            " odblokuje się po sesji z wynikiem co najmniej " + UNLOCK_SCORE + "/10 " +
            "w klasie „" + CLASS_NAMES[cls - 1] + "”.";
          return;
        }
        selectedClass = cls;
        playSound("click", state.settings.sound);
        renderLevelCard();
      });
      buttons.appendChild(btn);
    }
  }
  $("startBtn").textContent = "▶ Zacznij sesję (10 pytań)";
}

function renderStatsAndBadges() {
  const stats = [
    ["⭐ " + state.xp, "punktów XP"],
    ["🔥 " + state.streakDays, "dni serii"],
    ["🎯 " + state.totalCorrect, "dobrych odpowiedzi"],
    ["📊 " + accuracy() + "%", "skuteczności"],
    ["🗺️ " + masteredCount(state), "opanowanych ulic"],
    ["🏁 " + state.sessionsCompleted, "ukończonych sesji"],
  ];
  $("statsGrid").innerHTML = stats.map(([v, l]) =>
    '<div class="stat-box"><div class="s-val">' + v + '</div><div class="s-label">' + l + "</div></div>"
  ).join("");
  $("badges").innerHTML = BADGES.map((b) => {
    const earned = state.badges.includes(b.id);
    return '<div class="badge' + (earned ? " earned" : "") + '">' +
      '<div class="b-emoji">' + b.emoji + "</div>" +
      '<div class="b-name">' + b.name + "</div>" +
      '<div class="b-desc">' + b.desc + "</div></div>";
  }).join("");
}

function renderSettings() {
  $("reminderTime").value = state.settings.reminderTime || "19:00";
  $("reminderEnabled").checked = !!state.settings.reminderEnabled;
  const status = $("notifyStatus");
  if (!("Notification" in window)) {
    status.textContent = "Ta przeglądarka nie obsługuje powiadomień systemowych.";
    $("notifyBtn").disabled = true;
  } else if (Notification.permission === "granted") {
    status.textContent = "Powiadomienie w otwartej grze jest włączone. Przy zamkniętej grze przypomnienie nie przyjdzie — do tego potrzebny będzie serwer push (plan na później).";
  } else if (Notification.permission === "denied") {
    status.textContent = "Powiadomienia są zablokowane w ustawieniach przeglądarki/systemu.";
  } else {
    status.textContent = "";
  }
}

function renderHome() {
  renderTopStats();
  renderHero();
  renderDistricts();
  renderLevelCard();
  renderStatsAndBadges();
  renderSettings();
  maybeLocalReminder();
}

/**
 * Lokalne powiadomienie TYLKO przy otwartej grze (ograniczenie GitHub Pages).
 * Prawdziwy Web Push o 19:00 przy zamkniętej grze wymaga backendu —
 * tu jest miejsce, w którym podepnie się subskrypcję pushManager.
 */
function maybeLocalReminder() {
  if (!reminderDue()) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const today = todayStr();
  if (state.lastReminderDate === today) return;
  state.lastReminderDate = today;
  saveState();
  const title = "Ulice Warszawy 🗺️";
  const body = streakAtRisk()
    ? "Twoja seria " + state.streakDays + " dni jest zagrożona! Jedna sesja i po sprawie."
    : "Syrenka czeka: zrób dziś jedną sesję ulic Warszawy.";
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    navigator.serviceWorker.ready.then((reg) => {
      reg.showNotification(title, { body, icon: "icons/icon-192.png", tag: "ulice-reminder" });
    }).catch(() => { try { new Notification(title, { body }); } catch (e) {} });
  } else {
    try { new Notification(title, { body }); } catch (e) {}
  }
}

/* ---------------- mapa ---------------- */

function ensureMap() {
  if (map || typeof L === "undefined") return map;
  map = L.map("map", { zoomControl: true, attributionControl: true });
  map.attributionControl.setPrefix(false);
  // Podkład BEZ etykiet ulic — nazwy sąsiednich ulic rysujemy sami,
  // pomijając pytaną ulicę i opcje odpowiedzi, żeby mapa nie zdradzała wyniku.
  // Esri World Light Gray Base nie wymaga klucza API (CARTO od 2026 r.
  // pokazuje bez klucza kafelki „API KEY REQUIRED”). Uwaga: Esri używa
  // kolejności {z}/{y}/{x} i natywnych kafelków tylko do zooma 16.
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
    attribution: 'Powered by <a href="https://www.esri.com">Esri</a> | Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
    maxNativeZoom: 16,
    className: "basemap-tiles",
  }).addTo(map);
  map.setView([52.24, 20.99], 12);
  return map;
}

function clearMapLayers() {
  if (!map) return;
  for (const layer of mapLayers) map.removeLayer(layer);
  mapLayers = [];
}
function addLayer(layer) {
  layer.addTo(map);
  mapLayers.push(layer);
  return layer;
}

function expandBounds(streets) {
  let minLat = 90, minLon = 180, maxLat = -90, maxLon = -180;
  for (const s of streets) {
    minLat = Math.min(minLat, s.b[0]); minLon = Math.min(minLon, s.b[1]);
    maxLat = Math.max(maxLat, s.b[2]); maxLon = Math.max(maxLon, s.b[3]);
  }
  // Minimalny kontekst ok. 700 m, żeby krótkie ulice i place nie wypełniały ekranu.
  const minLatSpan = 0.0065, minLonSpan = 0.010;
  if (maxLat - minLat < minLatSpan) {
    const c = (minLat + maxLat) / 2;
    minLat = c - minLatSpan / 2; maxLat = c + minLatSpan / 2;
  }
  if (maxLon - minLon < minLonSpan) {
    const c = (minLon + maxLon) / 2;
    minLon = c - minLonSpan / 2; maxLon = c + minLonSpan / 2;
  }
  return [[minLat, minLon], [maxLat, maxLon]];
}

function labelPointAndAngle(street, nearPoint) {
  let best = null;
  for (const line of street.g) {
    for (let i = 0; i < line.length; i++) {
      const pt = line[i];
      const d = haversineM(pt, nearPoint);
      if (d < 140) continue;
      if (!best || d < best.d) {
        const other = line[Math.min(line.length - 1, i + 1)] || line[i - 1] || pt;
        best = { pt, d, other };
      }
    }
  }
  if (!best) return { pt: street.ctr, angle: 0 };
  const dx = (best.other[1] - best.pt[1]) * Math.cos((best.pt[0] * Math.PI) / 180);
  const dy = -(best.other[0] - best.pt[0]);
  let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  return { pt: best.pt, angle: Math.round(angle) };
}

function drawNeighborLabels(target, optionNames) {
  const candidates = DATA.streets
    .filter((s) => s.c <= 2 && !optionNames.has(s.n) &&
      haversineM(s.ctr, target.ctr) < 2100)
    .sort((a, b) => b.s - a.s);
  const placed = [];
  for (const s of candidates) {
    if (placed.length >= 7) break;
    const { pt, angle } = labelPointAndAngle(s, target.ctr);
    if (haversineM(pt, target.ctr) > 2400) continue;
    if (placed.some((p) => haversineM(p, pt) < 280)) continue;
    placed.push(pt);
    const icon = L.divIcon({
      className: "street-label",
      html: '<span style="transform:translate(-50%,-50%) rotate(' + angle + 'deg)">' +
        escapeHtml(s.n) + "</span>",
      iconSize: [0, 0],
    });
    addLayer(L.marker(pt, { icon, interactive: false, keyboard: false }));
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function drawDistrictOutline(districtId) {
  const d = districtById(districtId);
  if (!d || !d.outline || d.outline.length < 3) return;
  addLayer(L.polygon(d.outline, {
    color: d.color, weight: 2, dashArray: "6 6", fill: false, opacity: 0.55,
    interactive: false,
  }));
}

function streetLines(street, style) {
  return addLayer(L.polyline(street.g, Object.assign(
    { lineCap: "round", lineJoin: "round" }, style)));
}

/* ---------------- sesja / quiz ---------------- */

function sessionPool(districtId, cls) {
  if (districtId === "mixed") {
    return DATA.streets.filter((s) => s.c <= (state.unlocked[s.d] || 1));
  }
  return streetsOf(districtId, cls);
}

function pickSessionStreets(districtId, cls) {
  const pool = sessionPool(districtId, cls).slice();
  const today = todayStr();
  const picked = [];
  const pickedNames = new Set();
  const districtCounts = {};
  while (picked.length < SESSION_SIZE && pool.length) {
    const weights = pool.map((s) => {
      let w = streetWeight(state.streets[s.id], today);
      if (districtId === "mixed") w /= 1 + (districtCounts[s.d] || 0);
      if (pickedNames.has(s.n)) w *= 0.05; // ta sama nazwa w innej dzielnicy: unikaj
      return w;
    });
    const chosen = weightedPick(pool, weights);
    picked.push(chosen);
    pickedNames.add(chosen.n);
    districtCounts[chosen.d] = (districtCounts[chosen.d] || 0) + 1;
    pool.splice(pool.indexOf(chosen), 1);
  }
  return picked;
}

function makeQuestion(street, mode, isRepeat) {
  const distractors = pickDistractors(street, DATA.streets);
  const options = shuffle([street].concat(distractors));
  return {
    street,
    mode, // "name" = zgadnij nazwę, "point" = wskaż na mapie
    options,
    correctIndex: options.findIndex((s) => s.id === street.id),
    answered: false,
    hintUsed: false,
    eliminatedIndex: -1,
    isRepeat: !!isRepeat,
    layers: {},
  };
}

function startSession(districtId, cls) {
  const dId = districtId || selectedDistrict;
  const c = cls || selectedClass;
  const streets = pickSessionStreets(dId, c);
  if (streets.length < 4) {
    alert("Za mało ulic w tej puli. Wybierz inną dzielnicę lub klasę.");
    return;
  }
  const startMode = Math.random() < 0.5 ? "name" : "point";
  session = {
    districtId: dId,
    cls: c,
    questions: streets.map((s, i) =>
      makeQuestion(s, i % 2 === 0 ? startMode : (startMode === "name" ? "point" : "name"))),
    index: 0,
    correct: 0,
    combo: 0,
    bestCombo: 0,
    xp: 0,
    requeued: new Set(),
    newBadges: [],
    unlockedMessage: null,
    finished: false,
  };
  showView("quizView");
  ensureMap();
  renderQuestion();
}

function currentQuestion() {
  return session.questions[session.index];
}

function renderQuestion() {
  const q = currentQuestion();
  const target = q.street;
  const district = districtById(target.d);
  $("quizProgress").style.width = (session.index / SESSION_SIZE) * 100 + "%";
  $("quizProgressWrap").setAttribute("aria-valuenow", session.index);
  $("comboVal").textContent = session.combo;
  $("quizMascot").innerHTML = syrenkaSvg("neutral");
  $("quizBubble").classList.add("hidden");
  $("feedback").classList.add("hidden");
  $("hintBtn").disabled = false;
  $("xpNote").textContent = "Dobra odpowiedź: 10 XP";
  $("promptMeta").textContent =
    "Pytanie " + (session.index + 1) + "/" + SESSION_SIZE + " · " +
    district.name + " · " + CLASS_NAMES[target.c] +
    (q.isRepeat ? " · powtórka" : "");
  $("promptText").innerHTML = q.mode === "name"
    ? "Jak nazywa się podświetlona ulica?"
    : 'Wskaż na mapie: <span class="prompt-street">' + escapeHtml(target.dn) + "</span>";

  renderAnswers(q);
  drawQuestionMap(q);
}

function renderAnswers(q) {
  const wrap = $("answers");
  wrap.innerHTML = "";
  wrap.className = "answers" + (q.mode === "point" ? " letters" : "");
  q.options.forEach((option, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "answer-btn";
    btn.dataset.index = i;
    if (q.mode === "name") {
      btn.innerHTML = '<span class="a-letter">' + LETTERS[i] + "</span><span>" +
        escapeHtml(option.dn) + "</span>";
      btn.setAttribute("aria-label", "Odpowiedź " + LETTERS[i] + ": " + option.dn);
    } else {
      btn.innerHTML = '<span class="a-letter" style="background:' + CANDIDATE_COLORS[i] +
        ';border-color:' + CANDIDATE_COLORS[i] + ';color:#fff">' + LETTERS[i] + "</span>";
      btn.setAttribute("aria-label", "Kandydatka " + LETTERS[i] + " na mapie");
    }
    btn.addEventListener("click", () => answerQuestion(i));
    wrap.appendChild(btn);
  });
}

function drawQuestionMap(q) {
  if (!ensureMap()) return;
  clearMapLayers();
  const target = q.street;
  drawDistrictOutline(target.d);
  const optionNames = new Set(q.options.map((s) => s.n));
  drawNeighborLabels(target, optionNames);
  q.layers = {};

  if (q.mode === "name") {
    streetLines(target, { color: "#ffffff", weight: 13, opacity: 0.9, interactive: false });
    const line = streetLines(target, { color: "#ff9600", weight: 8, opacity: 1, interactive: false });
    q.layers[q.correctIndex] = { lines: [line] };
    map.fitBounds(expandBounds([target]), { padding: [26, 26], maxZoom: 16 });
  } else {
    q.options.forEach((option, i) => {
      streetLines(option, { color: "#ffffff", weight: 12, opacity: 0.85, interactive: false });
      const line = streetLines(option, {
        color: CANDIDATE_COLORS[i], weight: 7, opacity: 0.95,
      });
      line.on("click", () => answerQuestion(i));
      const badge = addLayer(L.marker(option.ctr, {
        icon: L.divIcon({
          className: "",
          html: '<div class="candidate-badge" style="background:' + CANDIDATE_COLORS[i] + '">' +
            LETTERS[i] + "</div>",
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
        keyboard: false,
      }));
      badge.on("click", () => answerQuestion(i));
      q.layers[i] = { lines: [line], badge };
    });
    map.fitBounds(expandBounds(q.options), { padding: [30, 30], maxZoom: 16 });
  }
  setTimeout(() => { if (map) map.invalidateSize(); }, 60);
}

function useHint() {
  const q = currentQuestion();
  if (!q || q.answered || q.hintUsed) return;
  q.hintUsed = true;
  $("hintBtn").disabled = true;
  $("xpNote").textContent = "Dobra odpowiedź z podpowiedzią: 6 XP";
  const wrongIndexes = q.options.map((_, i) => i).filter((i) => i !== q.correctIndex);
  const eliminated = wrongIndexes[Math.floor(Math.random() * wrongIndexes.length)];
  q.eliminatedIndex = eliminated;
  const btn = document.querySelector('.answer-btn[data-index="' + eliminated + '"]');
  if (btn) { btn.classList.add("eliminated"); btn.disabled = true; }
  const layer = q.layers[eliminated];
  if (layer) {
    layer.lines.forEach((l) => l.setStyle({ color: "#bdbdbd", opacity: 0.45 }));
    if (layer.badge) layer.badge.setOpacity(0.35);
  }
  const bubble = $("quizBubble");
  bubble.classList.remove("hidden");
  if (q.mode === "name") {
    const firstLetter = q.street.n.replace(/^(Aleja|Aleje|Plac|Most|Wybrzeże|Rynek)\s+/, "").charAt(0);
    bubble.textContent = "💡 Jedna odpowiedź mniej. Nazwa zaczyna się na literę „" +
      firstLetter.toUpperCase() + "”.";
  } else {
    bubble.textContent = "💡 Jedna kandydatka mniej — szara ulica to nie ta.";
  }
  playSound("click", state.settings.sound);
}

const PRAISE = ["Świetnie!", "Brawo!", "Dokładnie tak!", "Syrenka jest dumna!", "Znasz Warszawę!"];
const ENCOURAGE = ["Nic straconego!", "Blisko!", "Ta ulica jeszcze wróci w powtórkach.", "Spokojnie, uczymy się dalej."];

function answerQuestion(index) {
  const q = currentQuestion();
  if (!q || q.answered || index === q.eliminatedIndex) return;
  q.answered = true;
  const correct = index === q.correctIndex;
  const today = todayStr();
  rolloverDaily();

  // statystyki i spaced repetition
  state.streets[q.street.id] = updateSrs(state.streets[q.street.id], correct, today);
  state.totalAnswered += 1;
  state.daily.count += 1;
  if (!state.districtsPlayed.includes(q.street.d)) state.districtsPlayed.push(q.street.d);
  if (correct) {
    state.totalCorrect += 1;
    state.daily.correct += 1;
    session.correct += 1;
    session.combo += 1;
    session.bestCombo = Math.max(session.bestCombo, session.combo);
    state.bestComboEver = Math.max(state.bestComboEver, session.combo);
  } else {
    session.combo = 0;
  }
  const gained = xpForAnswer(correct, session.combo, q.hintUsed);
  session.xp += gained;
  state.xp += gained;

  // cel dzienny i seria dni
  if (state.daily.count >= DAILY_GOAL && !state.daily.goalCounted) {
    state.daily.goalCounted = true;
    state.streakDays = computeStreak(state.streakDays, state.lastTrainingDate, today);
    state.lastTrainingDate = today;
  }
  session.newBadges.push(...checkBadges(state, session));
  saveState();
  renderTopStats();
  $("comboVal").textContent = session.combo;
  $("hintBtn").disabled = true;
  playSound(correct ? "correct" : "wrong", state.settings.sound);

  // przyciski odpowiedzi
  document.querySelectorAll(".answer-btn").forEach((btn) => {
    const i = Number(btn.dataset.index);
    btn.disabled = true;
    if (i === q.correctIndex) btn.classList.add("correct");
    else if (i === index) btn.classList.add("wrong");
  });

  // mapa: pokaż poprawną ulicę na zielono, błędnie wybraną na czerwono
  if (map) {
    const correctLayer = q.layers[q.correctIndex];
    if (correctLayer) correctLayer.lines.forEach((l) =>
      l.setStyle({ color: "#58cc02", weight: 9, opacity: 1 }));
    if (!correct && q.mode === "point" && q.layers[index]) {
      q.layers[index].lines.forEach((l) =>
        l.setStyle({ color: "#ff4b4b", weight: 9, opacity: 1 }));
    }
    if (!correct && q.mode === "name" && correctLayer) {
      // w trybie zgadywania nazwy poprawna ulica już jest podświetlona —
      // zmiana koloru na zielony powyżej wystarczy
    }
  }

  // Syrenka i informacja zwrotna
  $("quizMascot").innerHTML = syrenkaSvg(correct ? "happy" : "sad");
  const district = districtById(q.street.d);
  const feedback = $("feedback");
  feedback.className = "feedback " + (correct ? "good" : "bad");
  $("feedbackTitle").textContent = correct
    ? PRAISE[Math.floor(Math.random() * PRAISE.length)] + " +" + gained + " XP"
    : ENCOURAGE[Math.floor(Math.random() * ENCOURAGE.length)];
  $("feedbackDetail").textContent = correct
    ? (session.combo >= 3 ? "Combo x" + session.combo + "! " : "") +
      q.street.dn + " · " + district.name
    : "Poprawna odpowiedź: " + q.street.dn + " · " + district.name +
      ". Wróci jeszcze w powtórkach.";
  $("nextBtn").textContent = session.index >= SESSION_SIZE - 1 ? "Zobacz wynik 🏁" : "Dalej →";
  $("quizProgress").style.width = ((session.index + 1) / SESSION_SIZE) * 100 + "%";

  // błędna ulica wraca jeszcze w tej sesji, po kilku pytaniach
  if (!correct && !q.isRepeat && !session.requeued.has(q.street.id) &&
      session.index + 3 < SESSION_SIZE) {
    session.requeued.add(q.street.id);
    const repeatMode = q.mode === "name" ? "point" : "name";
    session.questions.splice(session.index + 3, 0,
      makeQuestion(q.street, repeatMode, true));
    session.questions.length = SESSION_SIZE; // sesja nadal ma 10 pytań
  }
}

function nextQuestion() {
  if (!session) return;
  if (session.index >= SESSION_SIZE - 1) {
    finishSession();
    return;
  }
  session.index += 1;
  renderQuestion();
}

function finishSession() {
  if (session.finished) return;
  session.finished = true;
  state.sessionsCompleted += 1;
  const perfect = session.correct === SESSION_SIZE;
  if (perfect) {
    state.perfectSessions += 1;
    session.xp += 30;
    state.xp += 30;
  }

  let nextTarget = null;
  let nextLabel = "Następny poziom →";
  if (session.districtId !== "mixed") {
    const key = session.districtId + "-" + session.cls;
    state.bestScores[key] = Math.max(state.bestScores[key] || 0, session.correct);
    const unlocked = state.unlocked[session.districtId] || 1;
    if (session.correct >= UNLOCK_SCORE && session.cls < 3 && unlocked <= session.cls) {
      state.unlocked[session.districtId] = session.cls + 1;
      session.unlockedMessage = "🔓 Odblokowana klasa „" + CLASS_NAMES[session.cls + 1] +
        "” w dzielnicy " + districtById(session.districtId).name + "!";
      nextTarget = { districtId: session.districtId, cls: session.cls + 1 };
      nextLabel = "Graj klasę „" + CLASS_NAMES[session.cls + 1] + "” →";
    } else if (session.correct >= UNLOCK_SCORE && session.cls === 3) {
      const idx = DISTRICT_ORDER.indexOf(session.districtId);
      if (idx >= 0 && idx < DISTRICT_ORDER.length - 1) {
        const nextDistrict = DISTRICT_ORDER[idx + 1];
        nextTarget = { districtId: nextDistrict, cls: 1 };
        nextLabel = "Następna dzielnica: " + districtById(nextDistrict).name + " →";
      } else {
        nextTarget = { districtId: "mixed", cls: 1 };
        nextLabel = "Tryb mieszany: wszystkie 4 dzielnice →";
      }
    } else if (session.correct >= UNLOCK_SCORE && session.cls < 3) {
      nextTarget = { districtId: session.districtId, cls: session.cls + 1 };
      nextLabel = "Graj klasę „" + CLASS_NAMES[session.cls + 1] + "” →";
    } else {
      nextTarget = { districtId: session.districtId, cls: session.cls };
      nextLabel = "Spróbuj jeszcze raz (cel: " + UNLOCK_SCORE + "/10) →";
    }
  } else {
    nextTarget = { districtId: "mixed", cls: 1 };
    nextLabel = "Kolejna sesja mieszana →";
  }
  session.nextTarget = nextTarget;
  session.nextLabel = nextLabel;
  session.newBadges.push(...checkBadges(state, session));
  saveState();
  renderTopStats();
  renderSummary(perfect);
  showView("summaryView");
  playSound("fanfare", state.settings.sound);
}

function renderSummary(perfect) {
  const score = session.correct;
  $("summaryMascot").innerHTML = syrenkaSvg(score >= 5 ? "celebrate" : "happy");
  $("summaryTitle").textContent = perfect
    ? "Sesja bez błędów! 💎"
    : score >= UNLOCK_SCORE ? "Świetna sesja! 🎉"
    : score >= 5 ? "Dobra robota! 💪" : "Sesja ukończona!";
  const where = session.districtId === "mixed"
    ? "Wszystkie 4 dzielnice"
    : districtById(session.districtId).name + " · " + CLASS_NAMES[session.cls];
  $("summarySub").textContent = where +
    (session.unlockedMessage ? "\n" + session.unlockedMessage : "") +
    (perfect ? "\nBonus za sesję bez błędów: +30 XP" : "");
  const stats = [
    [score + "/" + SESSION_SIZE, "dobrych odpowiedzi"],
    ["⭐ " + session.xp, "XP w tej sesji"],
    ["🔥 x" + session.bestCombo, "najlepsze combo"],
    ["📅 " + state.streakDays, "dni serii"],
    ["🎯 " + accuracy() + "%", "skuteczności łącznie"],
    ["🗺️ " + masteredCount(state), "opanowanych ulic"],
  ];
  $("summaryStats").innerHTML = stats.map(([v, l]) =>
    '<div class="stat-box"><div class="s-val">' + v + '</div><div class="s-label">' + l + "</div></div>"
  ).join("");
  const uniqueBadges = [...new Set(session.newBadges)];
  $("summaryBadges").innerHTML = uniqueBadges.length
    ? "Nowe odznaki: " + uniqueBadges.map((id) => {
        const b = BADGES.find((x) => x.id === id);
        return b ? b.emoji + " " + b.name : id;
      }).join(" · ")
    : "";
  $("nextLevelBtn").textContent = session.nextLabel;
}

/* ---------------- inicjalizacja i zdarzenia ---------------- */

function bindEvents() {
  $("startBtn").addEventListener("click", () => startSession());
  $("hintBtn").addEventListener("click", useHint);
  $("nextBtn").addEventListener("click", nextQuestion);
  $("quitBtn").addEventListener("click", () => {
    if (session && session.index > 0 && !session.finished &&
        !confirm("Zakończyć sesję? Odpowiedzi, które już podałeś/podalaś, zostaną zapisane.")) {
      return;
    }
    session = null;
    renderHome();
    showView("homeView");
  });
  $("soundBtn").addEventListener("click", () => {
    state.settings.sound = !state.settings.sound;
    saveState();
    renderTopStats();
    playSound("click", state.settings.sound);
  });
  $("nextLevelBtn").addEventListener("click", () => {
    if (session && session.nextTarget) {
      selectedDistrict = session.nextTarget.districtId;
      selectedClass = session.nextTarget.cls;
      startSession(session.nextTarget.districtId, session.nextTarget.cls);
    }
  });
  $("againBtn").addEventListener("click", () => {
    if (session) startSession(session.districtId, session.cls);
  });
  $("homeBtn").addEventListener("click", () => {
    session = null;
    renderHome();
    showView("homeView");
  });
  $("reminderTime").addEventListener("change", (e) => {
    state.settings.reminderTime = e.target.value || "19:00";
    saveState();
    renderHero();
  });
  $("reminderEnabled").addEventListener("change", (e) => {
    state.settings.reminderEnabled = e.target.checked;
    saveState();
    renderHero();
  });
  $("notifyBtn").addEventListener("click", async () => {
    if (!("Notification" in window)) return;
    try {
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        state.lastReminderDate = null; // pozwól pokazać przypomnienie od razu, jeśli pora
        saveState();
      }
    } catch (e) { /* starsze Safari: callback zamiast Promise */ }
    renderSettings();
    maybeLocalReminder();
  });
  $("resetBtn").addEventListener("click", () => {
    if (!confirm("Na pewno zresetować wszystkie postępy na tym telefonie? Tego nie da się cofnąć.")) return;
    const settings = state.settings;
    state = defaultState();
    state.settings = settings;
    selectedDistrict = "bielany";
    selectedClass = 1;
    saveState();
    renderHome();
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $("installBtn").classList.remove("hidden");
  });
  $("installBtn").addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $("installBtn").classList.add("hidden");
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !session) renderHome();
  });
}

async function init() {
  loadState();
  $("brandMark").innerHTML = syrenkaSvg("happy");
  bindEvents();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* gra działa też bez SW */ });
  }
  try {
    /* Dane są dołączone jako skrypt (data/streets.js), więc gra działa
       też po otwarciu z pliku i w podglądach blokujących fetch.
       Fetch JSON-a zostaje tylko jako awaryjny fallback. */
    if (typeof window !== "undefined" && window.STREETS_DATA) {
      DATA = window.STREETS_DATA;
    } else {
      const resp = await fetch("data/streets.json");
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      DATA = await resp.json();
    }
    if (!DATA || !Array.isArray(DATA.streets) || !DATA.streets.length) {
      throw new Error("Puste dane ulic");
    }
  } catch (e) {
    $("loading").classList.add("hidden");
    const err = $("loadError");
    err.classList.remove("hidden");
    err.textContent = "Nie udało się wczytać danych ulic. Upewnij się, że wgrane są " +
      "wszystkie pliki gry, w tym folder data, i odśwież stronę.";
    return;
  }
  $("loading").classList.add("hidden");
  const counts = DATA.meta && DATA.meta.counts;
  if (counts) {
    $("dataInfo").textContent = "W grze jest " + DATA.streets.length + " ulic z 4 dzielnic " +
      "(dane OpenStreetMap z " + DATA.meta.generated + "). Mapa wymaga internetu; " +
      "sama gra i postępy działają też offline po pierwszym wczytaniu.";
  }
  selectedClass = Math.min(selectedClass, state.unlocked[selectedDistrict] || 1);
  renderHome();
  showView("homeView");
}

if (typeof document !== "undefined" && document.getElementById("app")) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}

/* Eksport czystych funkcji do testów w Node (bez wpływu na przeglądarkę). */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    todayStr, addDaysStr, computeStreak, haversineM, coreName, streetWeight,
    updateSrs, xpForAnswer, shuffle, weightedPick, pickDistractors,
    defaultState, masteredCount, checkBadges, syrenkaSvg, BADGES,
    SESSION_SIZE, DAILY_GOAL,
  };
}
