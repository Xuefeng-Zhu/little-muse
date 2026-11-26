/* Little Muse — avatar layer.
   Boone (default) renders high-quality illustrated WebP frames from
   /static/avatars/boone-{idle,thinking,happy,working}-{128,384}.webp,
   crossfaded per state. Cactus, Dino, Cat, Bot and Cloud stay as
   hand-written inline SVG with a shared state engine. Uploaded photos
   keep the photo path. All motion is transforms/opacity only. */
const AVATAR_COLORS = ["#FFF3D6", "#FFC4D6", "#A8E6CF", "#A8D8EA", "#D5B8E8", "#FFD9B3"];
const AVATAR_CHARS = [
  { id: "boone", label: "Boone" },
  { id: "cactus", label: "Cactus" },
  { id: "dino", label: "Dino" },
  { id: "cat", label: "Cat" },
  { id: "bot", label: "Bot" },
  { id: "cloud", label: "Cloud" },
];
const BOONE_FRAMES = ["idle", "thinking", "working", "happy"];
const AVATAR_BG = "#EFECE8";
const AVATAR_OUTLINE = "#2B2926";
let profile = { kind: "svg", character: "boone", color: "#FFF3D6", name: "Little Muse", photo: null };

function booneSrc(state, w) {
  return "/static/avatars/boone-" + state + "-" + w + ".webp";
}
function booneFrameImg(state, alt) {
  return '<img class="av-frame av-frame-' + state + '" data-frame="' + state
    + '" src="' + booneSrc(state, 128) + '"'
    + ' srcset="' + booneSrc(state, 128) + ' 128w, ' + booneSrc(state, 384) + ' 384w"'
    + ' sizes="128px" alt="' + esc(alt || "Boone avatar") + '" draggable="false">';
}
function booneMarkup(name) {
  const alt = (name || "Little Muse") + " avatar";
  return '<span class="av-boone-wrap" data-state="idle">'
    + '<span class="av-boone" role="img" aria-label="' + esc(alt) + '">'
    + BOONE_FRAMES.map((f) => booneFrameImg(f, "")).join("")
    + '<span class="av-glow" aria-hidden="true"></span>'
    + '<span class="av-bubble" aria-hidden="true"><i></i><i></i><i></i></span>'
    + '<span class="av-z" aria-hidden="true">z</span>'
    + '</span></span>';
}
function booneIdleImg(alt) {
  return '<img class="av-pick-img" src="' + booneSrc("idle", 128) + '"'
    + ' srcset="' + booneSrc("idle", 128) + ' 128w, ' + booneSrc("idle", 384) + ' 384w"'
    + ' sizes="72px" alt="' + esc(alt || "Boone") + '" draggable="false">';
}
/* Preload every Boone frame (both resolutions) so state changes never flash. */
(function _preloadBoone() {
  if (typeof Image === "undefined") return;
  BOONE_FRAMES.forEach((f) => {
    [128, 384].forEach((w) => {
      const im = new Image();
      im.src = booneSrc(f, w);
    });
  });
})();

function _eyesClosed() {
  return '<g class="av-eyes-closed"><path d="M44 62 Q50 68 56 62" fill="none" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linecap="round"/><path d="M64 62 Q70 68 76 62" fill="none" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linecap="round"/></g>';
}
function _eyesOpen() {
  return '<g class="av-eyes-open"><g class="av-pupils"><circle cx="50" cy="63" r="3.6" fill="' + AVATAR_OUTLINE + '"/><circle cx="70" cy="63" r="3.6" fill="' + AVATAR_OUTLINE + '"/></g></g>';
}
function _mouth() {
  return '<g class="av-mouth-smile"><path d="M55 75 Q60 80 65 75" fill="none" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linecap="round"/></g>'
    + '<g class="av-mouth-open"><ellipse cx="60" cy="77" rx="7" ry="6" fill="#7A3B2E"/><path d="M53 75 Q60 80 67 75" fill="none" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linecap="round"/></g>';
}
function _cheeks() {
  return '<g class="av-cheeks"><ellipse cx="42" cy="71" rx="5.5" ry="4.5" fill="#FF9E9E"/><ellipse cx="78" cy="71" rx="5.5" ry="4.5" fill="#FF9E9E"/></g>';
}
function _laptop() {
  return '<g class="av-laptop"><rect x="37" y="83" width="46" height="27" rx="5" fill="#8E9AAD" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/><rect x="41" y="77" width="38" height="23" rx="4" fill="#3E4756" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/><rect x="45" y="81" width="30" height="15" rx="2" fill="#C9DCF0"/><g class="av-keys"><rect x="45" y="103" width="5.5" height="3" rx="1.5" fill="#E9EEF4"/><rect x="55" y="103" width="5.5" height="3" rx="1.5" fill="#E9EEF4"/><rect x="65" y="103" width="5.5" height="3" rx="1.5" fill="#E9EEF4"/></g></g>';
}
function _zzzDots() {
  return '<g class="av-zzz"><text x="84" y="30" font-size="13" font-weight="700" fill="#8A8A92">z</text><text x="94" y="19" font-size="16" font-weight="700" fill="#8A8A92">Z</text></g>'
    + '<g class="av-dots"><rect x="76" y="12" width="34" height="18" rx="9" fill="#FFFFFF" stroke="#E5E5EA"/><circle cx="85" cy="21" r="3" fill="#8A8A92"/><circle cx="93" cy="21" r="3" fill="#8A8A92"/><circle cx="101" cy="21" r="3" fill="#8A8A92"/></g>';
}
/* SVG characters: same framing as the Boone frames — the character fills
   ~85% of the circle (roughly x 10..110) with its face centered at the
   same height (cy 60), a consistent 2.5px outline, over #EFECE8. */
const _BODY = {
  cactus: '<g class="av-body"><rect x="43" y="32" width="34" height="68" rx="17" fill="#7DC8A2" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/><rect x="31" y="58" width="12" height="26" rx="6" fill="#7DC8A2" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/><rect x="77" y="58" width="12" height="26" rx="6" fill="#7DC8A2" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/><path d="M35 102 L85 102 L81 118 L39 118 Z" fill="#D98867" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/></g>',
  dino: '<g class="av-body"><path d="M14 118 L14 102 Q14 76 60 76 Q106 76 106 102 L106 118 Z" fill="#5FC9BE" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="60" cy="103" rx="17" ry="11" fill="#EAF7F2" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/></g>',
  cat: '<g class="av-body"><ellipse cx="60" cy="98" rx="42" ry="22" fill="#F2A85C" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/><path d="M31 46 L40 66 L53 50 Z" fill="#F2A85C" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/><path d="M89 46 L80 66 L67 50 Z" fill="#F2A85C" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/></g>',
  bot: '<g class="av-body"><rect x="31" y="58" width="58" height="54" rx="16" fill="#EFE9DC" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/></g>',
  cloud: '<g class="av-body"><path d="M28 108 Q14 108 14 94 Q14 80 30 78 Q32 60 51 58 Q61 43 78 50 Q95 56 93 74 Q107 76 107 89 Q107 102 94 108 Z" fill="#FFFFFF" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/></g>',
};
const _HOOD = {
  cactus: '<g class="av-hood"><circle cx="60" cy="24" r="8" fill="var(--avatar-accent,#FFF3D6)" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/><circle cx="60" cy="24" r="3.5" fill="#FF9E9E"/></g>',
  dino: '<g class="av-hood"><path d="M37 30 L45 14 L51 29 Z" fill="var(--avatar-accent,#FFF3D6)" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/><path d="M53 28 L60 12 L67 28 Z" fill="var(--avatar-accent,#FFF3D6)" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/><path d="M68 30 L75 14 L82 30 Z" fill="var(--avatar-accent,#FFF3D6)" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round"/></g>',
  cat: '<g class="av-hood"><path d="M35 48 L43 65 L52 51 Z" fill="var(--avatar-accent,#FFF3D6)" opacity=".95"/><path d="M85 48 L77 65 L68 51 Z" fill="var(--avatar-accent,#FFF3D6)" opacity=".95"/></g>',
  bot: '<g class="av-hood"><rect x="58" y="28" width="4" height="14" rx="2" fill="#8E9AAD" stroke="' + AVATAR_OUTLINE + '" stroke-width="2"/><circle cx="60" cy="22" r="6" fill="var(--avatar-accent,#FFF3D6)" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/></g>',
  cloud: '<g class="av-hood"><path d="M42 46 Q48 32 63 36 Q76 39 74 50 Q61 46 42 46Z" fill="var(--avatar-accent,#FFF3D6)" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5" stroke-linejoin="round" opacity=".95"/></g>',
};
const _FACE_FILL = { cactus: "#FFDDBB", dino: "#BFF0E4", cat: "#FFF3D6", bot: "#3E4756", cloud: "#FFC9A3" };
const _FACE_R = { cactus: 22, dino: 24, cat: 24, bot: 19, cloud: 24 };

function avatarSVG(character) {
  const c = (character && character !== "boone" && _BODY[character]) ? character : "cactus";
  return '<svg viewBox="0 0 120 120" class="av-svg" role="img" aria-label="Avatar ' + c + '">'
    + _BODY[c]
    + _HOOD[c]
    + '<g class="av-face"><circle cx="60" cy="60" r="' + _FACE_R[c] + '" fill="' + _FACE_FILL[c] + '" stroke="' + AVATAR_OUTLINE + '" stroke-width="2.5"/></g>'
    + _eyesClosed() + _eyesOpen() + _cheeks() + _mouth() + _zzzDots() + _laptop()
    + '</svg>';
}

function avatarMarkup(p) {
  if (p.kind === "photo" && p.photo) {
    return '<span class="av-photo" data-state="idle"><img class="av-img" src="' + p.photo + '" alt="' + esc(p.name || "Avatar") + '"><span class="av-orbit" aria-hidden="true"></span></span>';
  }
  if ((p.character || "boone") === "boone") return booneMarkup(p.name);
  return '<span class="av-svg-wrap" data-state="idle" style="--avatar-accent:' + (p.color || "#FFF3D6") + '">' + avatarSVG(p.character) + '</span>';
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
    // photo / boone / svg variants share the same data-state token
    const inner = el.querySelector(".av-photo, .av-svg-wrap, .av-boone-wrap");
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
      if (c.id === "boone") {
        b.innerHTML = '<span class="av-pick-svg">' + booneIdleImg(c.label) + '</span><span>' + c.label + '</span>';
      } else {
        b.innerHTML = '<span class="av-pick-svg" style="--avatar-accent:' + _pickerColor + '">' + avatarSVG(c.id) + '</span><span>' + c.label + '</span>';
      }
      b.addEventListener("click", () => { _pickerChar = c.id; _pickerKind = "svg"; _renderPicker(); });
      grid.appendChild(b);
    });
  }
  /* Swatches tint only the SVG characters — hide them for Boone or a photo. */
  const showSwatches = _pickerKind !== "photo" && _pickerChar !== "boone";
  ["av-colors", "av-colors-label"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.hidden = !showSwatches;
  });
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
      ? '<span class="av-photo" data-state="idle"><img class="av-img" src="' + (profile.photo || "") + '" alt="Uploaded avatar"><span class="av-orbit" aria-hidden="true"></span></span>'
      : _pickerChar === "boone"
        ? booneMarkup("Boone")
        : '<span class="av-svg-wrap" data-state="idle" style="--avatar-accent:' + _pickerColor + '">' + avatarSVG(_pickerChar) + '</span>';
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
