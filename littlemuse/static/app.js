const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const fmt = (n) => {
  const v = Number(n) || 0;
  if (v === 0) return "$0";
  if (v >= 1) return "$" + (Number.isInteger(v) ? String(v) : v.toFixed(2));
  return "$" + v.toFixed(4);
};
const fmtRunway = (days) => {
  if (days == null || isNaN(days)) return "—";
  if (days > 365) return ">1 year";
  if (days > 30) return "~" + Math.round(days) + " days";
  return "~" + Math.max(0, Math.round(days)) + " days";
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
async function api(path, opts) {
  let res;
  try { res = await fetch(path, opts || {}); }
  catch (e) { showErr("Network error: " + e); throw e; }
  let data;
  try { data = await res.json(); }
  catch (e) { showErr("Unexpected response from the server."); throw e; }
  if (data && data.error && !res.ok) showErr(data.error);
  return data;
}
async function post(path, body) {
  return await api(path, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body || {})});
}
function showErr(msg) {
  const box = $("#errbox");
  if (!box) return;
  if (!msg) { box.hidden = true; box.textContent = ""; return; }
  box.hidden = false; box.textContent = msg;
}
function setBusy(btn, busy, label) {
  if (!btn) return;
  btn.disabled = busy;
  btn.innerHTML = busy ? '<span class="spinner"></span> ' + (label || "Loading…") : (btn.dataset.label || btn.textContent);
}
function loadStored(key) { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) { return {}; } }
function storeKey(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
function timeOf(ts) { return new Date(ts * 1000).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}); }
function md(text) {
  // minimal safe markdown: escape first, then inline code, bold, links, lists, line breaks
  let t = esc(text);
  t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
  const paras = t.split(/\n{2,}/).map((p) => {
    if (/^(\s*[-*] )/m.test(p)) {
      const items = p.split("\n").filter((l) => l.trim()).map((l) => "<li>" + l.replace(/^\s*[-*]\s*/, "") + "</li>").join("");
      return "<ul>" + items + "</ul>";
    }
    return "<p>" + p.replace(/\n/g, "<br>") + "</p>";
  });
  return paras.join("");
}

/* ————— theme (light/dark/auto) ————— */
(function initTheme() {
  const saved = localStorage.getItem("lm-theme") || "auto";
  function apply(t) {
    if (t === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
    $$("#theme-seg button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.theme === t)));
  }
  apply(saved);
  $$("#theme-seg button").forEach((b) => b.addEventListener("click", () => {
    localStorage.setItem("lm-theme", b.dataset.theme);
    apply(b.dataset.theme);
  }));
})();

/* ————— navigation (showTab keeps every tab loader) ————— */
function showTab(name) {
  // library covers the old artifacts/files tabs
  if (name === "artifacts" || name === "files") {
    showTab("library");
    selectLib(name === "artifacts" ? "artifacts" : "media");
    return;
  }
  $$("#main-nav button[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  $$("section.tab").forEach((s) => s.classList.toggle("active", s.id === "tab-" + name));
  showErr();
  closeDrawer();
  if (name === "home") loadHome();
  if (name === "feed") loadFeed();
  if (name === "ideas") loadIdeas();
  if (name === "goals") loadGoals();
  if (name === "budget") loadBudget();
  if (name === "memory") loadFiles();
  if (name === "chat") { loadChats(); }
  if (name === "timeline") loadTimeline();
  if (name === "reminders") loadReminders();
  if (name === "inbox") loadInbox();
  if (name === "skills") loadSkills();
  if (name === "library") { loadArtifacts(); loadFilesTab(); }
  if (name === "settings") loadSettingsTab();
  refreshAgentStatus();
}
$$("#main-nav button[data-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
$$("[data-go]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); showTab(b.dataset.go); }));
document.addEventListener("click", (e) => {
  const go = e.target && e.target.closest ? e.target.closest("[data-go]") : null;
  if (go && !go.hasAttribute("data-bound")) { e.preventDefault(); showTab(go.dataset.go); }
});
/* drawer (mobile) */
$("#menu-btn").addEventListener("click", () => {
  const open = $("#sidebar").classList.toggle("open");
  $("#drawer-scrim").hidden = !open;
  $("#menu-btn").setAttribute("aria-expanded", String(open));
});
$("#drawer-scrim").addEventListener("click", closeDrawer);
function closeDrawer() {
  $("#sidebar").classList.remove("open");
  $("#drawer-scrim").hidden = true;
  const mb = $("#menu-btn"); if (mb) mb.setAttribute("aria-expanded", "false");
}
/* library segmented */
function selectLib(which) {
  $$("#lib-seg button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.lib === which)));
  $("#lib-artifacts").hidden = which !== "artifacts";
  $("#lib-media").hidden = which !== "media";
}
$$("#lib-seg button").forEach((b) => b.addEventListener("click", () => selectLib(b.dataset.lib)));

async function refreshHeader() {
  let b;
  try { b = await api("/api/budget"); }
  catch (e) { return {mode: "unknown", spent: 0, hard_stop: 0, readonly: false, terse: false}; }
  const ringFg = $("#budget-ring-fg");
  if (ringFg) {
    const rPct = b.hard_stop ? Math.min(1, Math.max(0, b.spent / b.hard_stop)) : 0;
    ringFg.setAttribute("stroke-dashoffset", String(56.55 * (1 - rPct)));
    ringFg.className.baseVal = "ring-fg" + (b.readonly ? " full" : b.terse ? " warn" : "");
    const ring = $("#budget-ring");
    if (ring) ring.title = fmt(b.spent) + " of " + fmt(b.hard_stop) + " spent";
  }
  // Budget card is rendered by loadSettingsTab; nothing to duplicate here.
  const banner = $("#banner");
  if (b.readonly) {
    banner.style.display = "block";
    banner.textContent = "Read-only mode — 100% of the budget is spent, so model calls are paused. Memory, reminders, and the budget page still work; chat will show the friendly refusal message.";
  } else if (b.terse) {
    banner.style.display = "block";
    banner.textContent = "Terse mode — 80% of the budget is spent, so answers are short. Reset the ledger from the Budget tab to keep going.";
  } else banner.style.display = "none";
  refreshAgentStatus(b);
  return b;
}

/* ————— agent status line + status panel (real app state) ————— */
const STATUS_SVGS = {
  list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.6M3 4v5h5M12 7v5l3 3"/></svg>',
  finger: '<svg viewBox="0 0 24 24"><path d="M10 7.5A3.5 3.5 0 0 1 13.5 4 3.5 3.5 0 0 1 17 7.5"/><path d="M6.5 7A7 7 0 0 1 12 3.5a7 7 0 0 1 8 7c0 3.2-.7 5.6-2 7.5"/><path d="M4.5 13.5c.8 2.8 2.2 5 4.2 6.5"/><path d="M9 9.5a3 3 0 0 1 6 0v1.5c0 2.8-.8 5.5-2.5 8"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-1L3 20l1-5.5A8.5 8.5 0 1 1 21 11.5Z"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7Zm-4 9a2 2 0 0 1-4 0"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24"><path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 5-5.5"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  dot: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/></svg>',
};
/* Icon + short title for an activity row, from its kind + human summary. */
function activityMeta(kind, summary) {
  const s = String(summary || "").toLowerCase();
  if (s.includes("looked up") || s.startsWith("looked in memory") || kind === "file" || s.includes("searched your files"))
    return {icon: STATUS_SVGS.search, title: "Memory lookup"};
  if (s.startsWith("replied") || s.startsWith("answered") || kind === "chat" || kind === "summary")
    return {icon: STATUS_SVGS.chat, title: "Replied"};
  if (kind === "reminder" || kind === "delivery" || kind === "schedule" || s.startsWith("set a reminder"))
    return {icon: STATUS_SVGS.bell, title: "Reminder"};
  if (kind === "automation" || s.startsWith("set up an automation") || kind === "idea")
    return {icon: STATUS_SVGS.sparkle, title: kind === "idea" ? "Idea" : "Automation"};
  if (s.startsWith("drafted an email"))
    return {icon: STATUS_SVGS.mail, title: "Email drafted"};
  if (s.startsWith("saved to memory"))
    return {icon: STATUS_SVGS.check, title: "Saved to memory"};
  if (kind === "approval" || s.startsWith("updated a goal") || kind === "goal" || s.startsWith("created goal") || s.startsWith("goal #"))
    return {icon: STATUS_SVGS.check, title: "Approval"};
  if (s.startsWith("ran parallel"))
    return {icon: STATUS_SVGS.sparkle, title: "Parallel checks"};
  if (s.startsWith("made an artifact") || kind === "artifact")
    return {icon: STATUS_SVGS.sparkle, title: "Artifact"};
  if (s.startsWith("loaded a skill") || s.startsWith("checked skills") || kind === "skill")
    return {icon: STATUS_SVGS.sparkle, title: "Skill"};
  if (s.startsWith("checked reminders") || s.startsWith("cancelled a reminder"))
    return {icon: STATUS_SVGS.bell, title: "Reminder"};
  if (kind === "feed")
    return {icon: STATUS_SVGS.list, title: "Feed"};
  if (kind === "consolidation" || s.includes("cleaned up memory") || s.includes("consolidation"))
    return {icon: STATUS_SVGS.search, title: "Memory cleanup"};
  if (kind === "checkpoint" || kind === "undo")
    return {icon: STATUS_SVGS.clock, title: "Checkpoint"};
  const cap = String(kind || "activity");
  return {icon: STATUS_SVGS.list, title: cap.charAt(0).toUpperCase() + cap.slice(1)};
}
let isStreaming = false;
let statusTimer = null;
let lastStatus = null;
async function refreshAgentStatus(budget) {
  if (isStreaming) { setAgentStatus("Working…", true); return; }
  try {
    const b = budget || await api("/api/budget");
    if (b.readonly) { setAgentStatus("Read-only — budget spent", false); return; }
    const st = await api("/api/status");
    lastStatus = st;
    setAgentStatus(st.text || "Idle", st.status === "running");
    if (typeof setAvatarStreaming === "function") {
      setAvatarStreaming(false);
      if (st.background_running) setAvatarStreaming(true, "working");
      if (typeof setAvatarApprovals === "function") setAvatarApprovals(st.approvals_waiting || 0);
    }
  } catch (e) { /* keep previous status */ }
  updateInboxBadge();
}
let providerConnected = false;
function setAgentStatus(text, working) {
  $("#agent-status").textContent = text;
  const dot = $("#agent-status-dot");
  if (dot) dot.className = "status-dot" + (working ? " working" : "");
  const heroText = $("#status-hero-status");
  if (heroText) heroText.textContent = working ? "Working…" : (providerConnected ? "Connected" : "Offline mode");
  const heroDot = $("#status-hero-dot");
  if (heroDot) heroDot.className = "status-dot" + (working ? " working" : "");
}
async function updateInboxBadge() {
  try {
    const d = await api("/api/inbox");
    const n = (d.approvals || []).filter((a) => a.status === "pending").length;
    const badge = $("#inbox-badge");
    badge.hidden = n === 0;
    badge.textContent = String(n);
    if (typeof setAvatarApprovals === "function") setAvatarApprovals(n);
  } catch (e) {}
}
$("#agent-header-btn").addEventListener("click", () => {
  $("#status-panel").hidden = false;
  loadStatusHeader();
  loadStatusTab(currentStatusTab);
});
const _shareBtn = $("#status-share");
if (_shareBtn) _shareBtn.addEventListener("click", async () => {
  const shareData = {title: "Little Muse status", text: "Little Muse — " + ($('#status-hero-status') ? $('#status-hero-status').textContent : "Idle"), url: location.href};
  if (navigator.share) { try { await navigator.share(shareData); } catch (e) {} }
  else { try { await navigator.clipboard.writeText(location.href); } catch (e) {} }
});
async function loadStatusHeader() {
  try {
    const h = await api("/api/health");
    const connected = (h.provider === "gateway") && h.gateway_available;
    providerConnected = connected;
    const el = $("#status-hero-status");
    if (el) el.textContent = connected ? "Connected" : "Offline mode";
    const bolt = $("#status-bolt");
    if (bolt) bolt.classList.toggle("offline", !connected);
  } catch (e) {
    const el = $("#status-hero-status");
    if (el && (el.textContent === "Idle" || !el.textContent)) el.textContent = "Offline mode";
  }
  try {
    const sch = await api("/api/schedule");
    const n = ((sch.items || []).filter((i) => i.status === "active")).length;
    const lab = $("#status-tasks-label");
    if (lab) lab.textContent = n + " scheduled task" + (n === 1 ? "" : "s");
  } catch (e) {}
}
$("#status-close").addEventListener("click", () => { $("#status-panel").hidden = true; });
$$("[data-close-status]").forEach((el) => el.addEventListener("click", () => { $("#status-panel").hidden = true; }));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { $("#status-panel").hidden = true; closeDrawer(); }
});
let currentStatusTab = "activity";
let statusTasksExpanded = true;
let statusTodayExpanded = true;
$$("#status-tabs button").forEach((b) => b.addEventListener("click", () => loadStatusTab(b.dataset.stab)));
document.addEventListener("click", (e) => {
  const th = e.target && e.target.closest ? e.target.closest("#status-tasks-head") : null;
  if (th) { statusTasksExpanded = !statusTasksExpanded; th.setAttribute("aria-expanded", String(statusTasksExpanded)); th.querySelector(".chev").style.transform = statusTasksExpanded ? "" : "rotate(180deg)"; loadStatusTab(currentStatusTab); return; }
  const dh = e.target && e.target.closest ? e.target.closest("#status-day-title") : null;
  if (dh) { statusTodayExpanded = !statusTodayExpanded; dh.setAttribute("aria-expanded", String(statusTodayExpanded)); const c = dh.querySelector(".chev"); if (c) c.style.transform = statusTodayExpanded ? "" : "rotate(180deg)"; loadStatusTab(currentStatusTab); }
});
async function loadStatusTab(name) {
  currentStatusTab = name;
  $$("#status-tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.stab === name)));
  const box = $("#status-list");
  box.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  loadStatusHeader();
  let rows = [];
  let taskRows = null;
  if (name === "activity") {
    const tl = await api("/api/timeline");
    rows = (tl.events || []).slice(0, 40).map((e) => {
      const meta = activityMeta(e.kind, e.summary);
      return {icon: meta.icon, title: meta.title, desc: e.summary, time: timeOf(e.ts), ts: e.ts, unread: /fail|refus|late|error/i.test(String(e.summary || ""))};
    });
    try {
      const sch = await api("/api/schedule");
      taskRows = ((sch.items || []).filter((i) => i.status === "active")).map((x) => ({
        icon: STATUS_SVGS.clock, title: x.title, desc: "Scheduled " + (x.kind || ""), time: "",
      }));
    } catch (e) { taskRows = []; }
  } else if (name === "approvals") {
    const d = await api("/api/inbox");
    rows = (d.approvals || []).map((a) => ({
      icon: STATUS_SVGS.shield, title: a.title || a.kind, desc: a.kind + " · " + a.status,
      time: "", unread: a.status === "pending",
      action: a.status === "pending" ? {label: "Review", go: () => { $("#status-panel").hidden = true; showTab("inbox"); }} : null,
    }));
  } else if (name === "connectors") {
    const d = await api("/api/connectors");
    rows = (d.connectors || []).map((c) => ({
      icon: STATUS_SVGS.chat, title: c.name, desc: c.via_gateway ? "Connected via Fly gateway" : (c.enabled ? "Connected" : "Not connected"), time: "",
    }));
  } else if (name === "memory") {
    const files = await api("/api/memory/files");
    const list = (files.files || []).slice(0, 8);
    rows = list.map((f) => ({icon: STATUS_SVGS.finger, title: f, desc: "Memory file", time: "", action: {label: "Open", go: () => { $("#status-panel").hidden = true; showTab("memory"); }}}));
  } else if (name === "inbox") {
    const d = await api("/api/inbox");
    rows = (d.emails || []).map((e) => ({
      icon: STATUS_SVGS.mail, title: e.subject || "(no subject)", desc: e.from_addr + " — " + String(e.body || "").slice(0, 120), time: "",
    }));
  }
  box.innerHTML = "";
  if (taskRows !== null) {
    const head = $("#status-tasks-head");
    if (head) { head.hidden = false; head.setAttribute("aria-expanded", String(statusTasksExpanded)); const c = head.querySelector(".chev"); if (c) c.style.transform = statusTasksExpanded ? "" : "rotate(180deg)"; }
  } else {
    const head = $("#status-tasks-head");
    if (head) head.hidden = true;
  }
  if (taskRows !== null && statusTasksExpanded && taskRows.length) {
    taskRows.forEach((r) => box.appendChild(statusRow(r)));
  }
  const dayTitle = $("#status-day-title");
  if (dayTitle) { dayTitle.hidden = false; dayTitle.setAttribute("aria-expanded", String(statusTodayExpanded)); const c = dayTitle.querySelector(".chev"); if (c) c.style.transform = statusTodayExpanded ? "" : "rotate(180deg)"; }
  if (!rows.length) {
    if (!(taskRows && statusTasksExpanded && taskRows.length)) box.innerHTML = '<div class="empty-state">' + STATUS_SVGS.list.replace("<svg", '<svg aria-hidden="true"') + "<p>Nothing running right now</p></div>";
    return;
  }
  if (!statusTodayExpanded) return;
  rows.forEach((r, idx) => {
    const div = statusRow(r);
    const isRunning = isStreaming && idx === 0 && (name === "activity");
    div.className = "activity-row" + (isRunning ? " running" : "");
    if (isRunning) {
      const stop = document.createElement("button");
      stop.className = "stop-btn";
      stop.innerHTML = "<span></span><small>Stop</small>";
      stop.setAttribute("aria-label", "Stop current work");
      stop.title = "Stop current work";
      stop.addEventListener("click", async () => {
        const sch = await api("/api/schedule");
        const first = (sch.items || []).find((i) => i.status === "active");
        if (first) { const r2 = await post("/api/schedule/" + first.id + "/cancel"); showErr(r2.error || ""); }
        loadStatusTab("activity"); refreshAgentStatus();
      });
      div.appendChild(stop);
    }
    if (r.action) {
      const b2 = document.createElement("button");
      b2.className = "secondary"; b2.textContent = r.action.label;
      b2.addEventListener("click", r.action.go);
      div.appendChild(b2);
    }
    box.appendChild(div);
  });
}
function statusRow(r) {
  const div = document.createElement("div");
  div.className = "activity-row";
  div.innerHTML = '<span class="activity-icon" aria-hidden="true">' + r.icon + '</span>'
    + '<span class="activity-text"><span class="activity-title">' + esc(r.title) + '</span>'
    + '<span class="activity-desc">' + esc(r.desc) + '</span>'
    + (r.time ? '<span class="activity-time">' + esc(r.time) + "</span>" : "") + "</span>"
    + (r.unread ? '<span class="unread-dot" aria-label="Unread"></span>' : "");
  return div;
}
/* auto status polling while the app is open */
if (statusTimer) clearInterval(statusTimer);
statusTimer = setInterval(() => { if (!document.hidden && $("#status-panel").hidden) refreshAgentStatus(); }, 30000);

/* ————— home / feed / ideas / goals (M4) ————— */
async function loadHome() {
  const box = $("#home-briefing");
  box.innerHTML = '<span class="loading"><span class="spinner"></span> Loading today…</span>';
  let d;
  try { d = await api("/api/home"); }
  catch (e) { box.innerHTML = ""; return; }
  box.textContent = ((d.briefing && d.briefing.text) || "A quiet household day.").replace(/\s*\(mock briefing\)/gi, "").trim() || "A quiet household day.";
  const today = $("#home-today");
  const due = d.due_now || d.due_today || [];
  today.innerHTML = due.length
    ? due.map((i) => '<div class="home-row"><span class="home-row-title">' + esc(i.title) + '</span><span class="small">' + esc(i.kind) + "</span></div>").join("")
    : '<div class="empty">Nothing due — enjoy the quiet.</div>';
  $("#home-approvals").innerHTML = d.approvals && d.approvals.pending_count
    ? d.approvals.pending_count + ' waiting in the <a href="#" data-go="inbox">Inbox</a>'
    : '<div class="empty">No approvals waiting.</div>';
  $("#home-feed").innerHTML = (d.feed || []).length
    ? d.feed.slice(0, 3).map((f) => '<div class="home-row"><span class="home-row-title">' + esc(f.title) + "</span></div>").join("")
    : '<div class="empty">No feed yet — generate one in the Feed tab.</div>';
  $("#home-goals").innerHTML = (d.goals || []).length
    ? d.goals.map((g) => '<div class="home-goal-row"><span class="home-goal-name">' + esc(g.title) + '</span><span class="home-goal-pct">' + g.progress + '%</span></div><div class="goalbar"><div style="width:' + g.progress + '%"></div></div>').join("")
    : '<div class="empty">No goals yet.</div>';
  const b = d.budget || {};
  const pct = b.hard_stop ? Math.min(100, 100 * b.spent / b.hard_stop).toFixed(1) : "0";
  $("#home-budget").innerHTML =
    '<div class="home-budget-line">' + fmt(b.spent || 0) + " of " + fmt(b.abs_cap || b.hard_stop || 0) + " used</div>" +
    '<div class="bar"><div style="width:' + pct + '%"></div></div>' +
    '<div class="small">Runway ' + fmtRunway(b.projected_days) + " · Cache " + Number(b.cache_hit_pct || 0).toFixed(0) + "%</div>";
  $$("#tab-home [data-go]").forEach((el) => el.addEventListener("click", (e) => { e.preventDefault(); showTab(el.dataset.go); }));
}
let feedVotes = loadStored("lm-feed-votes");
async function loadFeed() {
  const d = await api("/api/feed");
  const box = $("#feed-list"); box.innerHTML = "";
  const items = d.items || [];
  if (!items.length) { box.innerHTML = '<div class="empty">No feed yet — tap Generate to build today’s digest.</div>'; return; }
  items.forEach((f) => {
    const key = String(f.id || f.title);
    const card = document.createElement("div");
    card.className = "feed-card";
    const head = document.createElement("div");
    head.className = "feed-card-head";
    head.innerHTML = "<strong>" + esc(f.title) + '</strong> <span class="pill">' + esc(f.source) + "</span>";
    const body = document.createElement("div");
    body.className = "small";
    body.textContent = f.body || "";
    const actions = document.createElement("div");
    actions.className = "feed-card-actions";
    const up = document.createElement("button"); up.className = "vote-btn";
    up.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v12H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1h3Zm0 0 4-7c1.5 0 2.5 1.2 2.3 2.7L12.6 9H19a2 2 0 0 1 2 2.4l-1 7.5A2 2 0 0 1 18 21H7"/></svg><span>Helpful</span>';
    up.setAttribute("aria-pressed", String(feedVotes[key] === "up"));
    up.setAttribute("aria-label", "Mark helpful");
    up.addEventListener("click", () => {
      feedVotes[key] = feedVotes[key] === "up" ? null : "up"; storeKey("lm-feed-votes", feedVotes);
      up.setAttribute("aria-pressed", String(feedVotes[key] === "up"));
      if (feedVotes[key] === "up") { down.setAttribute("aria-pressed", "false"); }
    });
    const down = document.createElement("button"); down.className = "vote-btn";
    down.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 14V2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3Zm0 0-4 7c-1.5 0-2.5-1.2-2.3-2.7l.7-3.3H5a2 2 0 0 1-2-2.4l1-7.5A2 2 0 0 1 6 3h11"/></svg><span>Not helpful</span>';
    down.setAttribute("aria-pressed", String(feedVotes[key] === "down"));
    down.setAttribute("aria-label", "Mark not helpful");
    down.addEventListener("click", () => {
      feedVotes[key] = feedVotes[key] === "down" ? null : "down"; storeKey("lm-feed-votes", feedVotes);
      down.setAttribute("aria-pressed", String(feedVotes[key] === "down"));
      if (feedVotes[key] === "down") { up.setAttribute("aria-pressed", "false"); }
    });
    const disc = document.createElement("button");
    disc.className = "vote-btn";
    disc.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-1L3 20l1-5.5A8.5 8.5 0 1 1 21 11.5Z"/></svg><span>Discuss</span>';
    disc.addEventListener("click", () => {
      showTab("chat");
      $("#chat-input").value = "About this feed item — " + f.title + ": ";
      $("#chat-input").focus();
    });
    actions.append(up, down, disc);
    card.append(head, body, actions);
    box.appendChild(card);
  });
  $("#feed-meta").textContent = items.length + " items";
}
$("#feed-gen").addEventListener("click", async (e) => {
  const btn = e.currentTarget; setBusy(btn, true, "Generating…");
  try { await post("/api/feed/generate"); await loadFeed(); }
  finally { setBusy(btn, false); }
});
$("#feed-prompt").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#feed-gen").click(); });
async function loadIdeas() {
  const d = await api("/api/ideas");
  const box = $("#idea-list"); box.innerHTML = "";
  const open = (d.ideas || []).filter((i) => i.status === "open");
  const done = (d.ideas || []).filter((i) => i.status !== "open");
  if (!open.length && !done.length) { box.innerHTML = '<div class="empty">No ideas yet — the agent will suggest some from memory.</div>'; return; }
  if (!open.length) box.innerHTML = '<div class="empty">No open ideas — later ones appear below.</div>';
  open.forEach((i) => {
    const card = document.createElement("div");
    card.className = "idea-row";
    const head = document.createElement("div"); head.className = "idea-head";
    const title = document.createElement("span"); title.className = "idea-title"; title.textContent = i.title;
    const kind = document.createElement("span"); kind.className = "idea-kind"; kind.textContent = i.kind;
    head.append(title, kind);
    const bod = document.createElement("div"); bod.className = "idea-body"; bod.textContent = i.body || "";
    const actions = document.createElement("div"); actions.className = "actions idea-actions";
    const ok = document.createElement("button"); ok.className = "go"; ok.textContent = "Accept";
    ok.addEventListener("click", async () => { const r = await post("/api/ideas/" + i.id + "/accept"); if (r.error) showErr(r.error); loadIdeas(); refreshHeader(); });
    const no = document.createElement("button"); no.className = "secondary"; no.textContent = "Dismiss";
    no.addEventListener("click", async () => { await post("/api/ideas/" + i.id + "/dismiss"); loadIdeas(); });
    actions.append(ok, no); card.append(head, bod, actions);
    box.appendChild(card);
  });
  done.forEach((i) => {
    const div = document.createElement("div"); div.className = "idea-done";
    div.textContent = (i.status === "accepted" ? "✓ " : "✕ ") + i.title;
    box.appendChild(div);
  });
}
$("#idea-add").addEventListener("click", async () => {
  const title = $("#idea-title").value.trim(); if (!title) return;
  const r = await post("/api/ideas", {title, body: $("#idea-body").value.trim(), kind: $("#idea-kind").value, payload: {title}});
  if (r.error) { showErr(r.error); return; }
  $("#idea-title").value = ""; $("#idea-body").value = ""; loadIdeas();
});
$$("[data-idea-tile]").forEach((t) => t.addEventListener("click", () => {
  $("#idea-title").value = t.textContent.trim();
  showTab("ideas");
  $("#idea-title").focus();
}));
let goalsExpanded = false;
let expandedGoalId = null;
async function loadGoals() {
  const d = await api("/api/goals");
  const box = $("#goal-list"); box.innerHTML = "";
  const goals = d.goals || [];
  if (!goals.length) { box.innerHTML = '<div class="empty">No goals yet — set one below.</div>'; return; }
  // Tracking (active) vs Goals sections, Muse style
  const sections = [
    {key: "tracking", dot: "dot-green", label: "Tracking", color: "label-green", items: goals.filter((g) => g.status !== "done")},
    {key: "done", dot: "dot-blue", label: "Goals", color: "label-blue", items: goals.filter((g) => g.status === "done")},
  ];
  sections.forEach((sec) => {
    if (!sec.items.length) return;
    const head = document.createElement("div");
    head.className = "goal-section-head";
    head.innerHTML = '<span class="dot ' + sec.dot + '" aria-hidden="true"></span><span class="' + sec.color + '">' + esc(sec.label) + "</span>";
    box.appendChild(head);
    const VISIBLE = 3;
    const visible = (sec.key === "tracking" && !goalsExpanded) ? sec.items.slice(0, VISIBLE) : sec.items;
    visible.forEach((g) => box.appendChild(goalRow(g)));
    if (sec.key === "tracking" && sec.items.length > VISIBLE) {
      const more = document.createElement("button");
      more.className = "more-row";
      more.innerHTML = "<span aria-hidden=\"true\">⠿</span> Show " + (goalsExpanded ? "fewer" : (sec.items.length - VISIBLE) + " more");
      more.setAttribute("aria-expanded", String(goalsExpanded));
      more.addEventListener("click", () => { goalsExpanded = !goalsExpanded; loadGoals(); });
      box.appendChild(more);
    }
  });
}
function goalRow(g) {
  const wrap = document.createElement("div");
  const row = document.createElement("div");
  row.className = "goal-row";
  const done = g.progress >= 100;
  const check = document.createElement("button");
  check.className = "goal-check";
  check.setAttribute("role", "checkbox");
  check.setAttribute("aria-checked", String(done));
  check.setAttribute("aria-label", (done ? "Reopen " : "Complete ") + g.title);
  check.textContent = done ? "✓" : "";
  check.addEventListener("click", async () => {
    await post("/api/goals/" + g.id + "/progress", {progress: done ? 0 : 100});
    loadGoals();
  });
  const main = document.createElement("div");
  main.className = "goal-main";
  const title = document.createElement("div");
  title.className = "goal-title";
  title.textContent = g.title;
  const desc = document.createElement("div");
  desc.className = "goal-desc";
  const nextMilestone = (g.milestones || []).find((m) => !m.done);
  desc.textContent = nextMilestone ? "Next: " + nextMilestone.title
    : (g.description || (g.progress + "% complete"));
  const bar = document.createElement("div");
  bar.className = "goalbar"; bar.innerHTML = '<div style="width:' + g.progress + '%"></div>';
  main.append(title, desc, bar);
  const kebab = document.createElement("button");
  kebab.className = "kebab"; kebab.textContent = "⋯"; kebab.setAttribute("aria-label", "Goal options");
  kebab.addEventListener("click", async () => {
    const choice = prompt("Goal options — type one: 'complete' (100%), 'reset' (0%), or 'add milestone':");
    if (!choice) return;
    const c = choice.trim().toLowerCase();
    if (c === "complete") await post("/api/goals/" + g.id + "/progress", {progress: 100});
    else if (c === "reset") await post("/api/goals/" + g.id + "/progress", {progress: 0});
    else if (c.startsWith("add")) {
      const m = prompt("Milestone title:");
      if (m) await post("/api/goals/" + g.id + "/milestones", {title: m.trim()});
    } else { alert("Unknown option — use complete, reset, or add milestone."); return; }
    loadGoals();
  });
  row.append(check, main, kebab);
  row.addEventListener("click", (e) => {
    if (e.target.closest(".goal-check") || e.target.closest(".kebab") || e.target.closest(".milestone-list") || e.target.closest("input")) return;
    expandedGoalId = expandedGoalId === g.id ? null : g.id;
    loadGoals();
  });
  wrap.appendChild(row);
  if (expandedGoalId === g.id) {
    const list = document.createElement("div");
    list.className = "milestone-list";
    (g.milestones || []).forEach((m) => {
      const item = document.createElement("div");
      item.className = "milestone-item" + (m.done ? " done" : "");
      const cb = document.createElement("button");
      cb.className = "milestone-check";
      cb.setAttribute("role", "checkbox");
      cb.setAttribute("aria-checked", String(!!m.done));
      cb.setAttribute("aria-label", (m.done ? "Reopen " : "Complete ") + m.title);
      cb.textContent = m.done ? "✓" : "";
      cb.addEventListener("click", async () => {
        if (m.done) await post("/api/goals/" + g.id + "/milestones/" + m.id + "/reopen");
        else await post("/api/goals/" + g.id + "/milestones/" + m.id + "/done");
        loadGoals();
      });
      const lab = document.createElement("span");
      lab.className = "milestone-label";
      lab.textContent = m.title;
      item.append(cb, lab); list.appendChild(item);
    });
    const addRow = document.createElement("div"); addRow.className = "row";
    const inp = document.createElement("input"); inp.type = "text"; inp.placeholder = "Milestone…";
    inp.setAttribute("aria-label", "New milestone for " + g.title);
    const btn = document.createElement("button"); btn.className = "secondary"; btn.textContent = "Add";
    btn.addEventListener("click", async () => { if (!inp.value.trim()) return; await post("/api/goals/" + g.id + "/milestones", {title: inp.value.trim()}); loadGoals(); });
    addRow.append(inp, btn); list.appendChild(addRow);
    wrap.appendChild(list);
  }
  return wrap;
}
$("#goal-new-toggle").addEventListener("click", () => {
  const form = $("#goal-new-form");
  form.hidden = !form.hidden;
  $("#goal-new-toggle").setAttribute("aria-expanded", String(!form.hidden));
  if (!form.hidden) $("#goal-title").focus();
});
$("#goal-add").addEventListener("click", async () => {
  const title = $("#goal-title").value.trim(); if (!title) return;
  const r = await post("/api/goals", {title, description: $("#goal-desc").value.trim(), progress: 0});
  if (r.error) { showErr(r.error); return; }
  $("#goal-title").value = ""; $("#goal-desc").value = "";
  $("#goal-new-form").hidden = true;
  $("#goal-new-toggle").setAttribute("aria-expanded", "false");
  loadGoals();
});

/* ————— chats ————— */
let currentChat = null;
let chatMenuEl = null;
async function loadChats() {
  const data = await api("/api/chats");
  const ul = $("#chat-list"); ul.innerHTML = "";
  (data.chats || []).forEach((c) => {
    const li = document.createElement("li");
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    li.setAttribute("aria-label", "Open chat " + c.name);
    const name = document.createElement("span");
    name.className = "chat-name";
    name.textContent = c.name + (c.is_main ? " (main)" : "");
    const keb = document.createElement("button");
    keb.className = "chat-kebab";
    keb.setAttribute("aria-label", "Chat options for " + c.name);
    keb.setAttribute("aria-haspopup", "menu");
    keb.textContent = "…";
    li.append(name, keb);
    if (c.id === currentChat) li.className = "active";
    li.addEventListener("click", (e) => { if (e.target === keb) return; currentChat = c.id; loadChats(); loadChatMessages(); });
    li.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === li) { currentChat = c.id; loadChats(); loadChatMessages(); } });
    keb.addEventListener("click", (e) => { e.stopPropagation(); openChatMenu(keb, c); });
    ul.appendChild(li);
  });
  if (currentChat == null && data.chats && data.chats.length) {
    currentChat = data.chats[0].id;
    loadChatMessages();
  }
}
const SUGGESTIONS = [
  "What should we cook this week?",
  "Remind me about daycare pickup",
  "Plan Mia's birthday",
];
function showWelcome() {
  const log = $("#chat-log");
  if (log.querySelector(".welcome")) return;
  const w = document.createElement("div");
  w.className = "welcome";
  const av = document.createElement("span");
  av.className = "welcome-avatar js-avatar avatar-holder-lg";
  av.innerHTML = '<span class="av-badge" hidden></span>';
  const h = document.createElement("h1");
  h.textContent = "Hi, I'm " + ((typeof profile !== "undefined" && profile.name) || "Little Muse");
  if (typeof renderAvatars === "function") renderAvatars();
  const sub = document.createElement("p");
  sub.className = "welcome-sub";
  sub.textContent = "Your household sidekick — ask about Mia, daycare, meals, or anything at home.";
  const chips = document.createElement("div");
  chips.className = "suggest-chips";
  SUGGESTIONS.forEach((text) => {
    const chip = document.createElement("button");
    chip.className = "suggest-chip";
    chip.type = "button";
    chip.textContent = text;
    chip.addEventListener("click", () => { $("#chat-input").value = text; sendChat(); });
    chips.appendChild(chip);
  });
  w.append(av, h, sub, chips);
  log.appendChild(w);
}
async function loadChatMessages() {
  if (currentChat == null) return;
  const d = await api("/api/chats/" + currentChat);
  const log = $("#chat-log"); log.innerHTML = "";
  lastChatTs = null;
  (d.messages || []).forEach((m) => addMsg(m.content, m.role === "user" ? "user" : "bot", null, m.ts));
  if (d.chat && d.chat.summary) {
    const s = document.createElement("div"); s.className = "small";
    s.textContent = "Earlier turns summarized: " + d.chat.summary;
    log.appendChild(s);
  }
  if (!d.messages || !d.messages.length) showWelcome();
}
function closeChatMenu() { if (chatMenuEl) { chatMenuEl.remove(); chatMenuEl = null; } }
function openChatMenu(anchor, c) {
  closeChatMenu();
  chatMenuEl = document.createElement("div");
  chatMenuEl.className = "chat-menu";
  chatMenuEl.setAttribute("role", "menu");
  const ren = document.createElement("button"); ren.textContent = "Rename";
  ren.addEventListener("click", async () => {
    closeChatMenu();
    const name = prompt("New name for this chat:");
    if (!name || !name.trim()) return;
    await post("/api/chats/" + c.id + "/rename", {name: name.trim()});
    loadChats();
  });
  const arc = document.createElement("button"); arc.textContent = "Archive";
  arc.addEventListener("click", async () => {
    closeChatMenu();
    await post("/api/chats/" + c.id + "/archive");
    if (currentChat === c.id) { currentChat = null; $("#chat-log").innerHTML = ""; }
    loadChats();
  });
  chatMenuEl.append(ren, arc);
  document.body.appendChild(chatMenuEl);
  const r = anchor.getBoundingClientRect();
  chatMenuEl.style.top = (r.bottom + 4) + "px";
  chatMenuEl.style.left = Math.min(r.left, window.innerWidth - 180) + "px";
}
document.addEventListener("click", (e) => { if (chatMenuEl && !chatMenuEl.contains(e.target)) closeChatMenu(); });
function closeChatCreate() {
  $("#chat-create").hidden = true;
  $("#chat-new-name").value = "";
  $("#chat-add-toggle").setAttribute("aria-expanded", "false");
}
$("#chat-add-toggle").addEventListener("click", () => {
  const row = $("#chat-create");
  row.hidden = !row.hidden;
  $("#chat-add-toggle").setAttribute("aria-expanded", String(!row.hidden));
  if (!row.hidden) $("#chat-new-name").focus();
});
$("#chat-new-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#chat-add").click();
  if (e.key === "Escape") { e.preventDefault(); closeChatCreate(); $("#chat-add-toggle").focus(); }
});
$("#chat-create").addEventListener("focusout", (e) => {
  const row = $("#chat-create");
  if (!row.contains(e.relatedTarget)) closeChatCreate();
});
$("#chat-add").addEventListener("click", async () => {
  const name = $("#chat-new-name").value.trim() || "Untitled chat";
  const c = await post("/api/chats", {name});
  currentChat = c.id; closeChatCreate();
  loadChats(); loadChatMessages();
});
let lastChatTs = null;
function addMsg(text, who, receipt, ts) {
  const log = $("#chat-log");
  const welcome = log.querySelector(".welcome");
  if (welcome && who === "user") welcome.remove();
  // Time separator only when the gap is >5 minutes.
  const nowTs = typeof ts === "number" ? ts : Date.now() / 1000;
  if (lastChatTs != null && nowTs - lastChatTs > 300) {
    const t = document.createElement("div");
    t.className = "chat-time";
    t.textContent = new Date(nowTs * 1000).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
    log.appendChild(t);
  }
  lastChatTs = nowTs;
  const div = document.createElement("div");
  div.className = "msg " + who;
  if (who === "bot") {
    const inner = document.createElement("div");
    inner.className = "md";
    inner.innerHTML = md(text || "...");
    div.appendChild(inner);
  } else {
    div.textContent = text;
  }
  log.appendChild(div);
  if (receipt) {
    const r = document.createElement("div");
    r.className = "receipt";
    r.textContent = receipt;
    log.appendChild(r);
  }
  scrollChat();
  return div;
}
function scrollChat() {
  const sc = $(".chat-scroll");
  if (sc) sc.scrollTop = sc.scrollHeight;
  const log = $("#chat-log");
  if (log) log.scrollTop = log.scrollHeight;
}
let pendingImage = null;
function openImagePicker() { $("#chat-image").click(); }
$("#chat-attach").addEventListener("click", openImagePicker);
$("#chat-image").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    pendingImage = reader.result;
    $("#chat-image-note").textContent = "Attached: " + f.name + " (will be downscaled before sending).";
    $("#composer-note-wrap").hidden = false;
  };
  reader.readAsDataURL(f);
});
/* Voice dictation: browser Web Speech API (free, no server cost). */
let recognition = null;
const MIC_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
function setMicIdle(btn) { btn.innerHTML = MIC_SVG; btn.style.color = ""; }
$("#chat-mic").addEventListener("click", () => {
  const btn = $("#chat-mic");
  if (recognition) { recognition.stop(); recognition = null; setMicIdle(btn); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { alert("Voice dictation is not supported in this browser — type instead."); return; }
  recognition = new SR();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.onresult = (event) => {
    $("#chat-input").value = event.results[0][0].transcript;
  };
  recognition.onend = () => { recognition = null; setMicIdle(btn); };
  btn.innerHTML = MIC_SVG; btn.style.color = "var(--red)";
  recognition.start();
});
async function sendChat() {
  const input = $("#chat-input"), btn = $("#chat-send");
  const message = input.value.trim();
  if ((!message && !pendingImage) || btn.disabled) return;
  if (currentChat == null) { await loadChats(); }
  if (currentChat == null) { addMsg("Create a chat first.", "bot"); return; }
  input.value = ""; updateSendState(); btn.disabled = true;
  isStreaming = true; setAgentStatus("Working…", true);
  if (typeof setAvatarStreaming === "function") setAvatarStreaming(true, "thinking");
  scrollChat();
  addMsg(message + (pendingImage ? " + image" : ""), "user");
  const workersDiv = document.createElement("div");
  $("#chat-log").appendChild(workersDiv);
  const botDiv = addMsg("", "bot");
  const botMd = botDiv.querySelector(".md");
  botMd.innerHTML = '<span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span>';
  const thinkingEl = document.createElement("div");
  thinkingEl.className = "thinking-line";
  thinkingEl.style.display = "none";
  botDiv.insertBefore(thinkingEl, botMd);
  let streamText = "";
  let thinkingText = "";
  let sawFinalDelta = false;
  const image = pendingImage;
  pendingImage = null;
  $("#chat-image-note").textContent = "";
  $("#composer-note-wrap").hidden = true;
  const controller = new AbortController();
  let reader = null;
  try {
    const res = await fetch("/api/chats/" + currentChat + "/stream", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({message, image}), signal: controller.signal
    });
    if (!res.body) throw new Error("No response body");
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      let read;
      try { read = await reader.read(); }
      catch (e) { if (e && e.name === "AbortError") break; throw e; }
      const {done, value} = read;
      if (done) break;
      buf += decoder.decode(value);
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 2);
        if (!line.startsWith("data:")) continue;
        let evt;
        try { evt = JSON.parse(line.slice(5)); } catch (e) { continue; }
        if (evt.type === "thinking") {
          if (typeof setAvatarStreaming === "function") setAvatarStreaming(true, "thinking");
          thinkingText += evt.text || "";
          thinkingEl.textContent = thinkingText;
          thinkingEl.style.display = thinkingText ? "block" : "none";
          if (!sawFinalDelta) botMd.innerHTML = '<span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span>';
        } else if (evt.type === "delta") {
          if (!sawFinalDelta && thinkingText) { thinkingText = ""; thinkingEl.style.display = "none"; thinkingEl.textContent = ""; }
          sawFinalDelta = true;
          streamText += evt.text;
          botMd.innerHTML = streamText ? md(streamText) : '<span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span>';
          scrollChat();
        } else if (evt.type === "worker") {
          if (typeof setAvatarStreaming === "function") setAvatarStreaming(true, "working");
          const chip = document.createElement("div");
          chip.className = "worker-chip";
          chip.textContent = "Worker " + evt.index + ": " + evt.status + (evt.task ? " — " + evt.task : "");
          workersDiv.appendChild(chip);
          scrollChat();
        } else if (evt.type === "error") {
          if (thinkingText) { thinkingText = ""; thinkingEl.style.display = "none"; }
          streamText = evt.message;
          sawFinalDelta = true;
          botMd.textContent = evt.message;
        } else if (evt.type === "done" && evt.result) {
          if (typeof triggerHappy === "function") triggerHappy();
          if (thinkingText) { thinkingEl.style.display = "none"; }
          const d = evt.result;
          const pct = d.cache_hit_pct != null ? d.cache_hit_pct : 0;
          const receipt = fmt(d.cost_usd) + " · " + pct.toFixed(0) + "% cached";
          const r = document.createElement("div"); r.className = "receipt"; r.textContent = receipt;
          $("#chat-log").appendChild(r);
          scrollChat();
        }
      }
    }
    // If the stream closed without a final delta (e.g. error truncated),
    // ensure the bubble does not stay empty.
    if (!sawFinalDelta && thinkingText) {
      botMd.textContent = thinkingText;
    } else if (!sawFinalDelta && !streamText) {
      // No text streamed (empty answer) — keep typing dots cleared.
      botMd.innerHTML = md(streamText || "");
    }
  } catch (e) {
    if (!e || e.name !== "AbortError") {
      if (thinkingText) { thinkingEl.style.display = "none"; }
      botMd.textContent = "Network error: " + e;
    }
  } finally {
    if (reader) {
      try { reader.cancel(); } catch (e) {}
      try { reader.releaseLock(); } catch (e) {}
    }
    btn.disabled = false;
    isStreaming = false;
    if (typeof setAvatarStreaming === "function") setAvatarStreaming(false);
    if (thinkingEl.parentNode) thinkingEl.remove();
    setAgentStatus("Idle", false);
    updateSendState();
    refreshHeader();
    setTimeout(() => refreshAgentStatus(), 400);
    setTimeout(() => refreshAgentStatus(), 900);
  }
}
$("#chat-send").addEventListener("click", sendChat);
$("#chat-input").addEventListener("keydown", (e) => { if (e.key === "Enter") sendChat(); });
function updateSendState() {
  const inp = $("#chat-input"), sb = $("#chat-send");
  if (!inp || !sb) return;
  sb.classList.toggle("has-text", inp.value.trim().length > 0);
}
$("#chat-input").addEventListener("input", updateSendState);

/* ————— timeline ————— */
async function loadTimeline() {
  const d = await api("/api/timeline");
  const box = $("#tl-events"); box.innerHTML = "";
  (d.events || []).forEach((e) => {
    const div = document.createElement("div");
    div.textContent = new Date(e.ts * 1000).toISOString().slice(0, 19).replace("T", " ")
      + " · " + e.kind + " · " + e.summary;
    box.appendChild(div);
  });
  const c = d.checkpoint;
  $("#tl-status").textContent = c
    ? "Latest checkpoint #" + c.id + ": " + c.label + " (" + new Date(c.ts * 1000).toISOString().slice(0,19) + ")"
    : "No checkpoints yet.";
}
$("#tl-checkpoint").addEventListener("click", async () => {
  await post("/api/timeline/checkpoint"); loadTimeline();
});
$("#tl-undo").addEventListener("click", async () => {
  const d = await post("/api/timeline/undo");
  $("#tl-status").textContent = d.error ? d.error : "Restored checkpoint #" + d.restored.id + ".";
  loadTimeline();
});

/* ————— reminders ————— */
async function loadReminders() {
  await post("/api/schedule/tick");
  const d = await api("/api/reminders");
  const box = $("#rem-list"); box.innerHTML = "";
  const rows = (await api("/api/schedule")).items || [];
  if (!rows.length) { box.innerHTML = '<div class="empty">No reminders yet — create one above.</div>'; }
  rows.forEach((i) => {
    const div = document.createElement("div");
    div.className = "rem-row";
    div.innerHTML = esc("#" + i.id + " [" + i.kind + "/" + i.schedule_kind + "] " + i.title)
      + '<span class="pill">' + esc(i.status) + '</span>'
      + '<span class="pill">next ' + new Date(i.next_run * 1000).toISOString().slice(0,16).replace("T"," ") + "</span>";
    if (i.status === "active") {
      const b = document.createElement("button");
      b.className = "secondary"; b.textContent = "Cancel";
      b.addEventListener("click", async () => { await post("/api/schedule/" + i.id + "/cancel"); loadReminders(); });
      div.appendChild(b);
    }
    box.appendChild(div);
  });
  const db = $("#rem-deliveries"); db.innerHTML = "";
  (d.deliveries || []).forEach((x) => {
    const div = document.createElement("div");
    div.textContent = new Date(x.ts * 1000).toISOString().slice(0,19).replace("T"," ") + " · " + x.kind + " · " + x.title + " · " + (x.note || "");
    if (x.late) { const p = document.createElement("span"); p.className = "pill late"; p.textContent = "late"; div.appendChild(p); }
    db.appendChild(div);
  });
}
$("#rem-create").addEventListener("click", async () => {
  const sched = $("#rem-sched").value;
  const when = $("#rem-when").value;
  const body = {
    kind: $("#rem-kind").value,
    title: $("#rem-title").value.trim(),
    body: $("#rem-body").value.trim(),
    schedule_kind: sched,
    run_at: sched === "once" && when ? new Date(when).toISOString() : null,
    time_of_day: $("#rem-time").value.trim() || null,
    weekday: $("#rem-weekday").value.trim() ? Number($("#rem-weekday").value) : null,
    cron: $("#rem-cron").value.trim() || null,
  };
  if (!body.title) return;
  const r = await post("/api/schedule", body);
  if (r.error) alert(r.error); else loadReminders();
});

/* ————— inbox + approvals ————— */
async function loadInbox() {
  const d = await api("/api/inbox");
  const inbox = $("#inbox-list"); inbox.innerHTML = "";
  (d.emails || []).forEach((e) => {
    const card = document.createElement("div");
    card.className = "card inbox-card";
    const subj = document.createElement("div");
    subj.className = "inbox-subject";
    subj.textContent = e.subject || "(no subject)";
    const meta = document.createElement("div");
    meta.className = "inbox-meta small";
    meta.textContent = (e.from_addr || "") + (e.ts ? " · " + timeOf(e.ts) : "");
    const body = document.createElement("div");
    body.className = "inbox-body small";
    body.textContent = e.body || "";
    const actions = document.createElement("div");
    actions.className = "actions inbox-actions";
    const draft = document.createElement("button");
    draft.className = "secondary pill-btn"; draft.textContent = "Draft reply";
    draft.addEventListener("click", () => {
      showTab("chat");
      $("#chat-input").value = "Re: " + (e.subject || "message") + " — ";
      $("#chat-input").focus();
      updateSendState();
    });
    const rem = document.createElement("button");
    rem.className = "secondary pill-btn"; rem.textContent = "Remind me";
    rem.addEventListener("click", async () => {
      const r = await post("/api/schedule", {kind: "reminder", title: "Reply: " + (e.subject || "message"), body: String(e.body || "").slice(0, 500), schedule_kind: "once"});
      rem.textContent = r.error ? "Failed" : "Reminder set";
    });
    actions.append(draft, rem);
    card.append(subj, meta, body, actions);
    inbox.appendChild(card);
  });
  if (!(d.emails || []).length) inbox.innerHTML = '<div class="empty">No messages.</div>';
  const list = $("#approval-list"); list.innerHTML = "";
  (d.approvals || []).forEach((a) => {
    const card = document.createElement("div");
    card.className = "approval-card";
    card.innerHTML = "<strong>#" + a.id + " " + esc(a.kind) + ": " + esc(a.title) + '</strong> <span class="pill pending">' + esc(a.status) + "</span>";
    const payload = document.createElement("pre");
    payload.textContent = JSON.stringify(a.payload);
    card.appendChild(payload);
    if (a.status === "pending") {
      const edit = document.createElement("button");
      edit.className = "secondary"; edit.textContent = "Edit";
      edit.addEventListener("click", async () => {
        const raw = prompt("Payload JSON:", JSON.stringify(a.payload));
        if (!raw) return;
        let parsed; try { parsed = JSON.parse(raw); } catch (e) { alert("Invalid JSON"); return; }
        await post("/api/approvals/" + a.id + "/edit", {payload: parsed});
        loadInbox();
      });
      const ok = document.createElement("button");
      ok.className = "go"; ok.textContent = "Accept";
      ok.addEventListener("click", async () => { await post("/api/approvals/" + a.id + "/approve"); if (typeof triggerHappy === "function") triggerHappy(); loadInbox(); refreshHeader(); });
      const no = document.createElement("button");
      no.className = "secondary"; no.textContent = "Decline";
      no.addEventListener("click", async () => { await post("/api/approvals/" + a.id + "/decline"); loadInbox(); });
      const actions = document.createElement("div"); actions.className = "actions";
      actions.append(edit, ok, no); card.appendChild(actions);
    } else if (a.note) {
      const n = document.createElement("div"); n.className = "small"; n.textContent = a.note;
      card.appendChild(n);
    }
    list.appendChild(card);
  });
  if (!(d.approvals || []).length) list.innerHTML = '<div class="empty">No approvals yet.</div>';
  const ob = $("#outbox-list"); ob.innerHTML = "";
  (d.outbox || []).forEach((m) => {
    const div = document.createElement("div");
    div.className = "outbox-row";
    div.textContent = "To " + m.to + " — " + m.subject + " (via " + m.via + ")";
    ob.appendChild(div);
  });
  if (!(d.outbox || []).length) ob.textContent = "Nothing sent yet.";
}
$("#ap-propose").addEventListener("click", async () => {
  let payload = {};
  const raw = $("#ap-payload").value.trim();
  if (raw) { try { payload = JSON.parse(raw); } catch (e) { alert("Invalid JSON payload"); return; } }
  const r = await post("/api/approvals", {kind: $("#ap-kind").value, title: $("#ap-title").value.trim(), payload});
  if (r.error) alert(r.error); else loadInbox();
});

/* ————— memory (M1) ————— */
async function loadFiles() {
  const data = await api("/api/memory/files");
  const ul = $("#file-list"); ul.innerHTML = "";
  data.files.forEach((f) => {
    const li = document.createElement("li");
    li.textContent = f;
    li.addEventListener("click", async () => {
      const d = await (await fetch("/api/memory/file?path=" + encodeURIComponent(f))).json();
      $("#mem-view").textContent = d.content || d.error || "";
    });
    ul.appendChild(li);
  });
}
$("#mem-search").addEventListener("click", async () => {
  const q = $("#mem-q").value.trim(); if (!q) return;
  const data = await api("/api/memory/search?q=" + encodeURIComponent(q));
  const box = $("#mem-results"); box.innerHTML = "";
  (data.results || []).forEach((r) => {
    const div = document.createElement("div");
    div.textContent = "[" + r.path + "] " + r.snippet;
    box.appendChild(div);
  });
  if (!data.results || !data.results.length) box.textContent = "No matches.";
});
$("#fact-save").addEventListener("click", async () => {
  const fact = $("#fact-input").value.trim(); if (!fact) return;
  await post("/api/memory/remember", {fact});
  $("#fact-input").value = ""; loadFiles();
});
$("#wf-save").addEventListener("click", async () => {
  const path = $("#wf-path").value.trim(), content = $("#wf-content").value;
  if (!path) return;
  await post("/api/memory/write", {path, content});
  $("#wf-content").value = ""; loadFiles();
});

/* ————— budget (M1) ————— */
function table(rows, headers) {
  if (!rows.length) return "<div>No calls yet.</div>";
  let h = "<table><thead><tr>" + headers.map((x) => "<th>" + x + "</th>").join("") + "</tr></thead><tbody>";
  rows.forEach((r) => { h += "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>"; });
  return h + "</tbody></table>";
}
async function loadBudget() {
  const b = await refreshHeader();
  $("#b-spent").textContent = fmt(b.spent) + " spent";
  $("#b-remain").textContent = fmt(b.remaining) + " left to the " + fmt(b.hard_stop) + " hard stop (" + fmt(b.abs_cap) + " product cap)";
  const pct = Math.min(100, 100 * b.spent / b.hard_stop);
  const bar = $("#b-bar");
  bar.style.width = pct + "%";
  bar.className = b.readonly ? "full" : b.terse ? "warn" : "";
  $("#b-detail").innerHTML =
    "<div>Mode: <span class='mode " + b.mode + "'>" + b.mode + "</span>"
    + " · Cache hit: " + b.cache_hit_pct.toFixed(1) + "%"
    + " · Today: " + fmt(b.today_spent) + " / " + fmt(b.daily_cap)
    + " · Per-turn cap: " + fmt(b.per_turn_cap)
    + " · Calls: " + b.calls
    + (b.projected_days != null ? " · Projected runway: " + Math.round(b.projected_days) + " days" : "")
    + " · Provider: " + b.provider + " (" + b.model + ")</div>";
  $("#b-features").innerHTML = table(
    Object.entries(b.per_feature).map(([k, v]) => [k, fmt(v.spent), v.calls]),
    ["Feature", "Spent", "Calls"]);
  $("#b-buckets").innerHTML = table(
    Object.entries(b.per_bucket).map(([k, v]) => [k, fmt(v.spent), v.calls]),
    ["Bucket", "Spent", "Calls"]);
  const ledger = await api("/api/ledger?limit=15");
  $("#b-recent").innerHTML = table(
    (ledger.calls || []).map((c) => [c.ts_iso.slice(0, 19).replace("T", " "), c.feature, fmt(c.cost_usd), c.status]),
    ["Time (UTC)", "Feature", "Cost", "Status"]);
}
$("#b-reset").addEventListener("click", async () => {
  await post("/api/budget/reset");
  loadBudget();
});

/* ————— skills (M3) ————— */
async function loadSkills() {
  const d = await api("/api/skills");
  const box = $("#skill-list"); box.innerHTML = "";
  (d.skills || []).forEach((s) => {
    const div = document.createElement("div");
    div.className = "skill-row";
    div.innerHTML = "<strong>" + esc(s.name) + "</strong> — " + esc(s.description)
      + " <span class='pill'>" + esc((s.triggers || []).join(", ")) + "</span>";
    const open = document.createElement("button");
    open.className = "secondary"; open.textContent = "Open";
    open.addEventListener("click", async () => {
      const full = await api("/api/skills/" + encodeURIComponent(s.name));
      $("#skill-editor").value = full.body ? "---\nname: " + full.name + "\ndescription: " + full.description + "\ntriggers: [" + (full.triggers || []).join(", ") + "]\n---\n\n" + full.body : "";
    });
    div.appendChild(open);
    box.appendChild(div);
  });
}
$("#skill-save").addEventListener("click", async () => {
  const content = $("#skill-editor").value;
  const r = await post("/api/skills", {content});
  $("#skill-msg").textContent = r.error ? r.error : "Saved skill " + r.name;
  loadSkills();
});
$("#skill-delete").addEventListener("click", async () => {
  const m = $("#skill-editor").value.match(/name:\s*([a-z0-9\-]+)/);
  if (!m) { $("#skill-msg").textContent = "Name the skill in front matter first."; return; }
  const r = await fetch("/api/skills/" + encodeURIComponent(m[1]), {method: "DELETE"});
  $("#skill-msg").textContent = r.ok ? "Deleted" : "Not found";
  loadSkills();
});

/* ————— artifacts (M3) ————— */
async function loadArtifacts() {
  const d = await api("/api/artifacts");
  const box = $("#art-list"); box.innerHTML = "";
  (d.artifacts || []).forEach((a) => {
    const div = document.createElement("div");
    div.className = "lib-row";
    const meta = a.created_at ? new Date(a.created_at * 1000).toLocaleDateString() : "";
    const name = document.createElement("span");
    name.className = "lib-name";
    name.textContent = a.title || ("Artifact #" + a.id);
    const sub = document.createElement("span");
    sub.className = "lib-sub small";
    sub.textContent = (a.kind || "").toUpperCase() + (meta ? " · " + meta : "") + (a.public ? " · public" : " · private");
    const main = document.createElement("span");
    main.className = "lib-main";
    main.append(name, sub);
    const ico = document.createElement("span");
    ico.className = "file-type-icon";
    ico.setAttribute("aria-hidden", "true");
    ico.textContent = {"pdf": "PDF", "docx": "DOC", "xlsx": "XLS", "pptx": "PPT", "html": "HTML"}[a.kind] || "DOC";
    const chev = document.createElement("span");
    chev.className = "lib-chev";
    chev.setAttribute("aria-hidden", "true");
    chev.innerHTML = '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>';
    const head = document.createElement("button");
    head.className = "lib-head";
    head.setAttribute("aria-expanded", "false");
    head.append(ico, main, chev);
    const detail = document.createElement("div");
    detail.className = "lib-detail";
    detail.hidden = true;
    const pv = document.createElement("button");
    pv.className = "secondary"; pv.textContent = "Preview";
    pv.addEventListener("click", async () => {
      const p = $("#art-preview");
      if (a.kind === "html" || a.kind === "pdf") {
        p.innerHTML = "<iframe src='/api/artifacts/" + a.id + "/preview' style='width:100%;height:480px;border:1px solid var(--line);border-radius:12px'></iframe>";
      } else {
        const j = await api("/api/artifacts/" + a.id + "/preview");
        p.textContent = JSON.stringify(j.outline, null, 2);
      }
    });
    const dl = document.createElement("a");
    dl.className = "go"; dl.textContent = "Download";
    dl.href = "/api/artifacts/" + a.id + "/download"; dl.download = "";
    const sh = document.createElement("button");
    sh.className = "secondary"; sh.textContent = a.public ? "Make private" : "Share publicly…";
    sh.addEventListener("click", async () => {
      const r = await post("/api/artifacts/" + a.id + "/share", {public: !a.public});
      alert(r.shared ? "Shared" : "Sharing needs an approval card (see Inbox tab).");
      loadArtifacts();
    });
    const actions = document.createElement("div"); actions.className = "actions";
    actions.append(pv, dl, sh); detail.appendChild(actions);
    head.addEventListener("click", () => { detail.hidden = !detail.hidden; head.setAttribute("aria-expanded", String(!detail.hidden)); });
    div.append(head, detail);
    box.appendChild(div);
  });
  if (!(d.artifacts || []).length) box.innerHTML = '<div class="lib-empty">Nothing created yet — Documents, dashboards, and other creations will appear here.</div>';
}
$("#art-create").addEventListener("click", async () => {
  const r = await post("/api/artifacts", {
    title: $("#art-title").value.trim(), kind: $("#art-kind").value,
    prompt: $("#art-prompt").value.trim(),
  });
  if (r.error) alert(r.error); else loadArtifacts();
});

/* ————— files (M3) ————— */
async function loadFilesTab() {
  const d = await api("/api/files");
  const box = $("#file-lib-list"); box.innerHTML = "";
  (d.files || []).forEach((f) => {
    const div = document.createElement("div");
    div.className = "lib-row file-row";
    const ico = document.createElement("span");
    ico.className = "file-type-icon";
    ico.setAttribute("aria-hidden", "true");
    ico.textContent = "FILE";
    const name = document.createElement("span");
    name.className = "lib-name";
    name.textContent = f.name;
    const sub = document.createElement("span");
    sub.className = "lib-sub small";
    sub.textContent = f.chunks + " chunk(s) · " + f.size + " bytes";
    const main = document.createElement("span");
    main.className = "lib-main";
    main.append(name, sub);
    div.append(ico, main);
    box.appendChild(div);
  });
  if (!(d.files || []).length) box.innerHTML = '<div class="lib-empty">Nothing uploaded yet — PDFs, docs, and notes you add will appear here.</div>';
}
$("#file-upload-btn").addEventListener("click", async () => {
  const f = $("#file-upload").files[0];
  if (!f) return;
  const form = new FormData();
  form.append("file", f);
  const res = await fetch("/api/files", {method: "POST", body: form});
  const j = await res.json();
  $("#file-msg").textContent = j.error ? j.error : "Uploaded " + j.name + " (" + j.chunks + " chunks)";
  loadFilesTab();
});
$("#file-search-btn").addEventListener("click", async () => {
  const q = $("#file-q").value.trim(); if (!q) return;
  const d = await api("/api/files/search?q=" + encodeURIComponent(q));
  const box = $("#file-results"); box.innerHTML = "";
  (d.results || []).forEach((r) => {
    const div = document.createElement("div");
    div.innerHTML = "<strong>[" + esc(r.citation) + "]</strong> " + esc(r.snippet);
    box.appendChild(div);
  });
  if (!(d.results || []).length) box.textContent = "No matches.";
});

/* ————— settings / connectors (M3) ————— */
const CONN_META = {
  pinecone: {label: "Pinecone", sub: "Memory recall", mono: "P"},
  box: {label: "Box", sub: "Files", mono: "B"},
  exa: {label: "Exa", sub: "Web search", mono: "E"},
  browserbase: {label: "Browserbase", sub: "Hosted browser", mono: "B"},
  "vocal-bridge": {label: "Vocal Bridge", sub: "Voice", mono: "V"},
  agentmail: {label: "AgentMail", sub: "Email", mono: "A"},
};
function checkpointNow() { return post("/api/timeline/checkpoint"); }
function undoNow() { return post("/api/timeline/undo"); }
async function loadSettingsTab() {
  const b = await refreshHeader();
  const pct = b.abs_cap ? Math.min(100, 100 * b.spent / b.abs_cap) : 0;
  $("#set-budget").innerHTML =
    '<div class="set-budget-line">' + fmt(b.spent) + " of " + fmt(b.abs_cap) + ' used</div>' +
    '<div class="bar"><div class="' + (b.readonly ? "full" : b.terse ? "warn" : "") + '" style="width:' + pct + '%"></div></div>' +
    '<button class="ios-row details-row" id="set-budget-details"><span class="ios-label">Details</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>';
  $("#set-budget-details").addEventListener("click", () => showTab("budget"));
  $("#set-budget-detail").innerHTML =
    "Cache hit " + Number(b.cache_hit_pct || 0).toFixed(1) + "% · Calls " + b.calls
    + (b.projected_days != null ? " · Runway " + Math.round(b.projected_days) + " days" : "")
    + " · Provider " + esc(b.provider_display || b.provider || "") + " (" + esc(b.model || "") + ")";
  const d = await api("/api/connectors");
  const box = $("#conn-list"); box.innerHTML = "";
  (d.connectors || []).forEach((c) => {
    const meta = CONN_META[c.name] || {label: c.name, sub: "", mono: "?"};
    const row = document.createElement("button");
    row.className = "ios-row";
    row.setAttribute("aria-expanded", "false");
    row.innerHTML = '<span class="conn-tile" data-conn="' + esc(c.name) + '" aria-hidden="true">' + esc(meta.mono) + "</span>"
      + '<span class="ios-label"><strong>' + esc(meta.label) + "</strong>"
      + (meta.sub ? '<span class="ios-sub">' + esc(meta.sub) + "</span>" : "")
      + "</span>"
      + (c.via_gateway || c.enabled ? '<span class="pill pill-connected">Connected</span>' : '<span class="pill pill-off">Off</span>')
      + '<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
    const detail = document.createElement("div");
    detail.className = "conn-detail";
    detail.hidden = true;
    detail.innerHTML = (c.via_gateway ? "Connected via Fly gateway" : (c.enabled ? "Connected" : "Not connected"))
      + ' · Key from <code>' + esc(c.key_env) + "</code> · " + (c.key_present ? "key present" : "no key")
      + (c.gateway_base_url ? "<br>Gateway: <code>" + esc(c.gateway_base_url) + "</code>" : "");
    const out = document.createElement("div");
    out.className = "conn-out small";
    const act = (label, fn) => {
      const btn = document.createElement("button");
      btn.className = "secondary"; btn.textContent = label;
      btn.addEventListener("click", async () => { out.textContent = (await fn()) || ""; });
      return btn;
    };
    const actions = document.createElement("div"); actions.className = "actions";
    if (c.name === "pinecone" && c.enabled) {
      actions.append(act("Create index (approval)", async () => {
        const r = await post("/api/pinecone/create-index");
        return r.error ? r.error : "Proposed create-index approval — see Inbox.";
      }));
    }
    if (c.name === "box" && c.enabled) {
      actions.append(act("List files", async () => {
        const r = await api("/api/box/files");
        return r.error ? r.error : ((r.files || []).length ? (r.files || []).map((f) => f.name || f.title || f.id).join(", ") : "Root folder is empty.");
      }));
      actions.append(act("Upload an artifact (approval)", async () => {
        const list = await api("/api/artifacts");
        const first = (list.artifacts || [])[0];
        if (!first) return "No artifacts to upload yet.";
        const r = await post("/api/box/upload-artifact/" + first.id);
        return r.error ? r.error : "Proposed Box upload approval — see Inbox.";
      }));
    }
    if (c.name === "agentmail" && c.enabled) {
      actions.append(act("List inboxes", async () => {
        const r = await api("/api/agentmail/inboxes");
        return r.error ? r.error : ((r.inboxes || []).length ? (r.inboxes || []).map((i) => i.email || i.id).join(", ") : "No inboxes.");
      }));
    }
    if (c.name === "browserbase" && c.enabled) {
      const urlIn = document.createElement("input");
      urlIn.type = "text"; urlIn.placeholder = "https://example.com";
      actions.append(urlIn, act("Fetch (approval)", async () => {
        const url = urlIn.value.trim();
        if (!url) return "Enter a public URL first.";
        const r = await post("/api/browserbase/fetch", {payload: {url}});
        return r.error ? r.error : "Proposed fetch approval — see Inbox.";
      }));
    }
    if (c.name === "vocal-bridge" && c.enabled) {
      actions.append(act("Status", async () => {
        const r = await api("/api/vocal/status");
        return r.error ? r.error : "Status: " + (r.status || "ok");
      }));
      actions.append(act("Request start-call token (approval)", async () => {
        const r = await post("/api/vocal/call-token");
        return r.error ? r.error : "Proposed call-token approval — see Inbox.";
      }));
    }
    if (actions.children.length) detail.append(actions, out);
    row.addEventListener("click", () => {
      detail.hidden = !detail.hidden;
      row.setAttribute("aria-expanded", String(!detail.hidden));
    });
    box.append(row, detail);
  });
  if (!(d.connectors || []).length) box.innerHTML = '<div class="empty">No connectors configured.</div>';
}
$("#conn-refresh").addEventListener("click", async (e) => {
  const btn = e.currentTarget, msg = $("#conn-refresh-msg");
  setBusy(btn, true, "Refreshing…");
  try {
    await post("/api/connectors/refresh");
    msg.textContent = "Connections refreshed.";
    loadSettingsTab();
  } finally { setBusy(btn, false); }
});
$("#set-consol").addEventListener("click", async (e) => {
  const btn = e.currentTarget, msg = $("#set-consol-msg");
  setBusy(btn, true, "Reviewing…"); msg.textContent = "";
  try {
    const r = await post("/api/memory/consolidation/run");
    msg.textContent = r.error ? r.error : "Proposed " + (r.approval_ids || []).length + " edit(s) as approvals — review them in the Inbox.";
  } finally { setBusy(btn, false); }
});
$("#set-checkpoint").addEventListener("click", async () => {
  const r = await checkpointNow();
  $("#set-tl-status").textContent = r.error ? r.error : "Checkpoint #" + r.id + " saved.";
});
$("#set-undo").addEventListener("click", async () => {
  const d = await undoNow();
  $("#set-tl-status").textContent = d.error ? d.error : "Restored checkpoint #" + d.restored.id + ".";
});

/* ————— boot: Chat is the default screen ————— */
$("#chat-send").dataset.label = "Send";
refreshHeader();
showTab("chat");




