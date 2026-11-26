/* Little Muse — flat illustrated avatar (hand-written inline SVG).
   Six built-ins share the same named groups so one CSS state engine drives
   them all: body, hood, face, eyes-closed, eyes-open, mouth-smile,
   mouth-open, cheeks, laptop, zzz (+ dots for thinking). */
const AVATAR_COLORS = ["#FFF3D6", "#FFC4D6", "#A8E6CF", "#A8D8EA", "#D5B8E8", "#FFD9B3"];
const AVATAR_CHARS = [
  { id: "boone", label: "Boone" },
  { id: "cactus", label: "Cactus" },
  { id: "dino", label: "Dino" },
  { id: "cat", label: "Cat" },
  { id: "bot", label: "Bot" },
  { id: "cloud", label: "Cloud" },
];
let profile = { kind: "svg", character: "boone", color: "#FFF3D6", name: "Little Muse", photo: null };

function _scallops() {
  // Boone hood: soft scalloped fluffy edge — small loops around the face ring.
  let s = "";
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const x = 60 + Math.cos(a) * 34;
    const y = 56 + Math.sin(a) * 34;
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="none" stroke="#C9A87F" stroke-width="1.8"/>`;
  }
  return s;
}
function _eyesClosed() {
  return `<g class="av-eyes-closed"><path d="M41 60 Q47 66 53 60" fill="none" stroke="#22272E" stroke-width="3.4" stroke-linecap="round"/><path d="M67 60 Q73 66 79 60" fill="none" stroke="#22272E" stroke-width="3.4" stroke-linecap="round"/></g>`;
}
function _eyesOpen() {
  return `<g class="av-eyes-open"><g class="av-pupils"><circle cx="47" cy="62" r="4.2" fill="#22272E"/><circle cx="73" cy="62" r="4.2" fill="#22272E"/></g></g>`;
}
function _mouth() {
  return `<g class="av-mouth-smile"><path d="M54 73 Q60 79 66 73" fill="none" stroke="#22272E" stroke-width="3" stroke-linecap="round"/></g>`
    + `<g class="av-mouth-open"><ellipse cx="60" cy="76" rx="8" ry="7" fill="#7A3B2E"/><path d="M52 73 Q60 79 68 73" fill="none" stroke="#22272E" stroke-width="3" stroke-linecap="round"/></g>`;
}
function _cheeks() {
  return `<g class="av-cheeks"><ellipse cx="39" cy="70" rx="6.5" ry="5" fill="#FF9E9E"/><ellipse cx="81" cy="70" rx="6.5" ry="5" fill="#FF9E9E"/></g>`;
}
function _laptop() {
  return `<g class="av-laptop"><rect x="36" y="82" width="48" height="28" rx="5" fill="#8E9AAD"/><rect x="40" y="76" width="40" height="24" rx="4" fill="#3E4756"/><rect x="44" y="80" width="32" height="16" rx="2" fill="#C9DCF0"/><g class="av-keys"><rect x="44" y="102" width="6" height="3" rx="1.5" fill="#E9EEF4"/><rect x="54" y="102" width="6" height="3" rx="1.5" fill="#E9EEF4"/><rect x="64" y="102" width="6" height="3" rx="1.5" fill="#E9EEF4"/></g></g>`;
}
function _zzzDots() {
  return `<g class="av-zzz"><text x="84" y="30" font-size="13" font-weight="700" fill="#8A8A92">z</text><text x="94" y="19" font-size="16" font-weight="700" fill="#8A8A92">Z</text></g>`
    + `<g class="av-dots"><rect x="76" y="12" width="34" height="18" rx="9" fill="#FFFFFF" stroke="#E5E5EA"/><circle cx="85" cy="21" r="3" fill="#8A8A92"/><circle cx="93" cy="21" r="3" fill="#8A8A92"/><circle cx="101" cy="21" r="3" fill="#8A8A92"/></g>`;
}
const _BODY = {
  boone: `<g class="av-body"><path d="M22 120 L22 104 Q22 78 60 78 Q98 78 98 104 L98 120 Z" fill="#E7D8B9"/><ellipse cx="60" cy="102" rx="22" ry="14" fill="#FFF3D6"/></g>`,
  cactus: `<g class="av-body"><rect x="38" y="52" width="44" height="56" rx="20" fill="#7DC8A2"/><rect x="30" y="66" width="10" height="24" rx="5" fill="#7DC8A2"/><rect x="80" y="66" width="10" height="24" rx="5" fill="#7DC8A2"/><path d="M34 104 L86 104 L82 120 L38 120 Z" fill="#D98867"/></g>`,
  dino: `<g class="av-body"><path d="M18 120 L18 100 Q18 74 60 74 Q102 74 102 100 L102 120 Z" fill="#5FC9BE"/><ellipse cx="60" cy="102" rx="20" ry="14" fill="#EAF7F2"/></g>`,
  cat: `<g class="av-body"><ellipse cx="60" cy="98" rx="40" ry="24" fill="#F2A85C"/><path d="M34 44 L42 62 L52 48 Z" fill="#F2A85C"/><path d="M86 44 L78 62 L68 48 Z" fill="#F2A85C"/></g>`,
  bot: `<g class="av-body"><rect x="34" y="56" width="52" height="58" rx="16" fill="#EFE9DC"/><circle cx="60" cy="42" r="7" fill="#FFC4D6"/></g>`,
  cloud: `<g class="av-body"><path d="M30 104 Q18 104 18 92 Q18 80 32 78 Q34 62 52 60 Q62 46 78 52 Q94 58 92 74 Q104 76 104 88 Q104 100 92 104 Z" fill="#FFFFFF"/></g>`,
};
const _HOOD = {
  boone: `<g class="av-hood"><circle cx="60" cy="56" r="42" fill="var(--avatar-accent,#FFF3D6)"/><circle cx="60" cy="56" r="34" fill="none" stroke="#C9A87F" stroke-width="3"/><circle cx="60" cy="56" r="33" fill="none" stroke="#C9A87F" stroke-width="1.5"/>${_scallops()}</g>`,
  cactus: `<g class="av-hood"><circle cx="60" cy="34" r="9" fill="var(--avatar-accent,#FFF3D6)"/><circle cx="60" cy="34" r="4.5" fill="#FF9E9E"/><path d="M60 10 Q60 4 66 2" stroke="#7DC8A2" stroke-width="4" fill="none" stroke-linecap="round"/></g>`,
  dino: `<g class="av-hood"><path d="M40 28 L48 12 L54 27 Z" fill="var(--avatar-accent,#FFF3D6)"/><path d="M55 26 L62 10 L68 26 Z" fill="var(--avatar-accent,#FFF3D6)"/><path d="M69 28 L77 13 L83 29 Z" fill="var(--avatar-accent,#FFF3D6)"/></g>`,
  cat: `<g class="av-hood"><path d="M36 46 L44 64 L54 50 Z" fill="var(--avatar-accent,#FFF3D6)"/><path d="M84 46 L76 64 L66 50 Z" fill="var(--avatar-accent,#FFF3D6)"/></g>`,
  bot: `<g class="av-hood"><rect x="58" y="20" width="4" height="16" rx="2" fill="#8E9AAD"/><circle cx="60" cy="16" r="6" fill="var(--avatar-accent,#FFF3D6)"/></g>`,
  cloud: `<g class="av-hood"><path d="M44 44 Q50 30 64 34 Q76 38 74 48 Q62 44 44 44Z" fill="var(--avatar-accent,#FFF3D6)" opacity=".95"/></g>`,
};
const _FACE_FILL = { boone: "#FFC9A3", cactus: "#FFDDBB", dino: "#BFF0E4", cat: "#FFF3D6", bot: "#3E4756", cloud: "#FFC9A3" };
const _FACE_R = { boone: 30, cactus: 27, dino: 28, cat: 26, bot: 22, cloud: 29 };

function avatarSVG(character, accent) {
  const c = character || "boone";
  return `<svg viewBox="0 0 120 120" class="av-svg" role="img" aria-label="Avatar ${c}">`
    + (_BODY[c] || _BODY.boone)
    + (_HOOD[c] || _HOOD.boone)
    + `<g class="av-face"><circle cx="60" cy="60" r="${_FACE_R[c] || 30}" fill="${_FACE_FILL[c] || "#FFC9A3"}"/></g>`
    + _eyesClosed() + _eyesOpen() + _cheeks() + _mouth() + _zzzDots() + _laptop()
    + `</svg>`;
}

function avatarMarkup(p) {
  if (p.kind === "photo" && p.photo) {
    return `<span class="av-photo" data-state="idle"><img class="av-img" src="${p.photo}" alt="${esc(p.name || "Avatar")}"><span class="av-orbit" aria-hidden="true"></span></span>`;
  }
  return `<span class="av-svg-wrap" data-state="idle" style="--avatar-accent:${p.color || "#FFF3D6"}">${avatarSVG(p.character, p.color)}</span>`;
}

function renderAvatars() {
  document.querySelectorAll(".js-avatar").forEach((el) => {
    el.innerHTML = avatarMarkup(profile) + '<span class="av-badge" hidden></span>';
    el.classList.toggle("is-photo", profile.kind === "photo");
  });
  _applyNames();
  _applyAvatarState();
}
function _applyNames() {
  const n = profile.name || "Little Muse";
  document.querySelectorAll(".js-agent-name").forEach((el) => { el.textContent = n; });
  document.querySelectorAll(".js-sidebar-logo").forEach((el) => { el.alt = n + " avatar"; });
}

/* ————— state engine (real status only — no fake states) ————— */
let _state = "idle";
let _streaming = false;
let _streamKind = "thinking"; // thinking | working
let _approvals = 0;
let _happyUntil = 0;
let _lastActivity = Date.now();
let _happyTimer = 0;

function _deriveState() {
  if (Date.now() < _happyUntil) return "happy";
  if (_streaming) return _streamKind;
  if (_approvals > 0) return "needs-you";
  return "idle";
}
function _applyAvatarState() {
  _state = _deriveState();
  const idleLong = _state === "idle" && (Date.now() - _lastActivity > 120000);
  document.querySelectorAll(".js-avatar").forEach((el) => {
    const wrap = el.querySelector("[data-state]") || el;
    wrap.setAttribute("data-state", _state);
    wrap.classList.toggle("idle-long", !!idleLong);
    // badge visibility
    const badge = el.querySelector(".av-badge");
    if (badge) badge.hidden = _state !== "needs-you";
    // photo variants share the same data-state token
    const inner = el.querySelector(".av-photo, .av-svg-wrap");
    if (inner) {
      inner.setAttribute("data-state", _state);
      inner.classList.toggle("idle-long", !!idleLong);
    }
  });
  try { localStorage.setItem("lm-avatar-state", _state); } catch (e) {}
}
function setAvatarStreaming(on, kind) {
  _streaming = on;
  if (kind) _streamKind = kind;
  if (on) _lastActivity = Date.now();
  _applyAvatarState();
}
function setAvatarApprovals(n) { _approvals = Number(n) || 0; _applyAvatarState(); }
function triggerHappy() {
  _happyUntil = Date.now() + 2500;
  _lastActivity = Date.now();
  _applyAvatarState();
  if (_happyTimer) clearTimeout(_happyTimer);
  _happyTimer = setTimeout(() => { _happyUntil = 0; _applyAvatarState(); }, 2600);
}
setInterval(() => { // idle-long zzz after 2 min without activity
  if (!_streaming) _applyAvatarState();
}, 30000);
if (typeof window !== "undefined") {
  ["pointerdown", "keydown"].forEach((ev) => window.addEventListener(ev, () => {
    _lastActivity = Date.now(); _applyAvatarState();
  }, { passive: true }));
}

async function loadAvatarProfile() {
  try {
    const r = await fetch("/api/profile/avatar");
    if (r.ok) profile = Object.assign(profile, await r.json());
  } catch (e) { /* keep defaults */ }
  renderAvatars();
}

/* ————— picker sheet ————— */
let _pickerChar = "boone", _pickerColor = "#FFF3D6", _pickerKind = "svg";
function openAvatarPicker() {
  _pickerChar = profile.character || "boone";
  _pickerColor = profile.color || "#FFF3D6";
  _pickerKind = profile.kind || "svg";
  const sheet = document.getElementById("avatar-picker");
  if (!sheet) return;
  sheet.hidden = false;
  const nameInput = document.getElementById("av-name");
  if (nameInput) nameInput.value = profile.name || "Little Muse";
  _renderPicker();
}
function closeAvatarPicker() {
  const sheet = document.getElementById("avatar-picker");
  if (sheet) sheet.hidden = true;
}
function _renderPicker() {
  const grid = document.getElementById("av-char-grid");
  if (grid) {
    grid.innerHTML = "";
    AVATAR_CHARS.forEach((c) => {
      const b = document.createElement("button");
      b.className = "av-pick" + (_pickerChar === c.id && _pickerKind === "svg" ? " sel" : "");
      b.type = "button";
      b.setAttribute("aria-pressed", String(_pickerChar === c.id && _pickerKind === "svg"));
      b.innerHTML = `<span class="av-pick-svg" style="--avatar-accent:${_pickerColor}">${avatarSVG(c.id)}</span><span>${c.label}</span>`;
      b.addEventListener("click", () => { _pickerChar = c.id; _pickerKind = "svg"; _renderPicker(); });
      grid.appendChild(b);
    });
  }
  const sw = document.getElementById("av-colors");
  if (sw) {
    sw.innerHTML = "";
    AVATAR_COLORS.forEach((col) => {
      const b = document.createElement("button");
      b.className = "av-color" + (_pickerColor === col ? " sel" : "");
      b.type = "button";
      b.style.background = col;
      b.setAttribute("aria-label", "Hood color " + col);
      b.setAttribute("aria-pressed", String(_pickerColor === col));
      b.addEventListener("click", () => { _pickerColor = col; _renderPicker(); });
      sw.appendChild(b);
    });
  }
  const prev = document.getElementById("av-preview");
  if (prev) {
    prev.innerHTML = _pickerKind === "photo"
      ? `<span class="av-photo" data-state="idle"><img class="av-img" src="${profile.photo || ""}" alt="Uploaded avatar"><span class="av-orbit" aria-hidden="true"></span></span>`
      : `<span class="av-svg-wrap" data-state="idle" style="--avatar-accent:${_pickerColor}">${avatarSVG(_pickerChar)}</span>`;
  }
  const up = document.querySelector("[data-av-kind='photo']");
  if (up) up.classList.toggle("sel", _pickerKind === "photo");
}
async function _saveAvatar() {
  const name = (document.getElementById("av-name") || {}).value || "Little Muse";
  const r = await fetch("/api/profile/avatar", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: _pickerKind, character: _pickerChar, color: _pickerColor, name: name.trim() || "Little Muse" }),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    if (typeof showErr === "function") showErr(d.error || "Could not save avatar.");
    return;
  }
  profile = Object.assign(profile, await r.json());
  if (profile.kind === "photo" && !profile.photo) profile.photo = "/api/profile/avatar/photo";
  renderAvatars();
  closeAvatarPicker();
  if (typeof showTab === "function" && document.getElementById("tab-settings")?.classList.contains("active")) loadSettingsTab();
}
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    const open1 = document.getElementById("status-edit-avatar");
    if (open1) open1.addEventListener("click", openAvatarPicker);
    const open2 = document.getElementById("set-avatar-open");
    if (open2) open2.addEventListener("click", openAvatarPicker);
    const close = document.getElementById("av-close");
    if (close) close.addEventListener("click", closeAvatarPicker);
    const scrim = document.querySelector("[data-close-avatar]");
    if (scrim) scrim.addEventListener("click", closeAvatarPicker);
    const save = document.getElementById("av-save");
    if (save) save.addEventListener("click", _saveAvatar);
    const uploadBtn = document.getElementById("av-upload-btn");
    const file = document.getElementById("av-file");
    if (uploadBtn && file) {
      uploadBtn.addEventListener("click", () => file.click());
      file.addEventListener("change", async () => {
        if (!file.files[0]) return;
        const fd = new FormData();
        fd.append("file", file.files[0]);
        const r = await fetch("/api/profile/avatar/photo", { method: "POST", body: fd });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          if (typeof showErr === "function") showErr(d.error || "Could not upload photo.");
          return;
        }
        profile = Object.assign(profile, d);
        _pickerKind = "photo";
        if (!profile.photo) profile.photo = "/api/profile/avatar/photo";
        _renderPicker();
      });
    }
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAvatarPicker(); });
    loadAvatarProfile();
  });
}
