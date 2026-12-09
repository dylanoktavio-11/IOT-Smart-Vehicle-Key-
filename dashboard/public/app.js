// Smart Vehicle Key Cockpit Client
// Streams live MQTT telemetry and SmartVehicleKey.sol state from /events (SSE).

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

const SVG_NS = "http://www.w3.org/2000/svg";
const POSITIONS = ["FL", "FR", "RL", "RR"];
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

let latestState = null;
let searchQuery = "";
let tapFilter = "all";
let alertFilter = "all";
let activeTab = "taps";

const nf = (n, d = 0) =>
  Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

const clock = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "--" : d.toLocaleTimeString("en-GB");
};

const shortHex = (h) => (h && h.length > 14 ? `${h.slice(0, 8)}...${h.slice(-6)}` : h || "--");

const humanVehicleState = (raw) => {
  if (raw === "IGNITION_ON") return "Ignition On (Driving)";
  if (raw === "IGNITION_OFF") return "Ignition Off (Parked)";
  return raw || "Unknown";
};

function setText(sel, value) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (el && el.textContent !== String(value)) el.textContent = String(value);
}

function setHtml(sel, html) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (el && el._html !== html) {
    el._html = html;
    el.innerHTML = html;
  }
}

function setBadge(sel, text, tone) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (!el) return;
  setText(el, text);
  el.dataset.tone = tone || "neutral";
}

// ---------- Theme Toggle ----------
function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  const btn = $("#theme-toggle");
  if (btn) {
    btn.setAttribute("aria-pressed", String(next === "dark"));
    btn.setAttribute(
      "aria-label",
      next === "dark" ? "Switch to Day Lagoon light theme" : "Switch to Night Lagoon dark theme"
    );
  }
  setText("#theme-label", next === "dark" ? "Night" : "Day");
  try {
    localStorage.setItem("svk_theme", next);
  } catch {
    // ignore storage errors
  }
}

try {
  const saved = localStorage.getItem("svk_theme");
  if (saved === "dark" || saved === "light") applyTheme(saved);
} catch {
  // ignore
}

$("#theme-toggle")?.addEventListener("click", () => {
  const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  applyTheme(current === "dark" ? "light" : "dark");
});

// ---------- Top Navigation Active State ----------
function syncNavFromHash() {
  const hash = (window.location.hash || "#cockpit").replace("#", "");
  for (const el of $$("[data-nav]")) {
    if (el.dataset.nav === hash) el.setAttribute("aria-current", "true");
    else el.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", syncNavFromHash);
syncNavFromHash();

for (const el of $$("[data-nav]")) {
  el.addEventListener("click", () => {
    for (const item of $$("[data-nav]")) item.removeAttribute("aria-current");
    el.setAttribute("aria-current", "true");
  });
}

// ---------- Tabs & Quick-Tile Switching ----------
const tabButtons = $$('[role="tab"]');

function activateTab(tabName, { scrollToInspector = false, focusTab = false } = {}) {
  const target = tabButtons.find((b) => b.dataset.tab === tabName) || tabButtons[0];
  if (!target) return;
  activeTab = target.dataset.tab;

  for (const btn of tabButtons) {
    const selected = btn === target;
    btn.setAttribute("aria-selected", String(selected));
    btn.tabIndex = selected ? 0 : -1;
    const panel = document.getElementById(btn.getAttribute("aria-controls"));
    if (panel) panel.hidden = !selected;
  }

  for (const tile of $$(".quick-tile")) {
    tile.dataset.active = String(tile.dataset.jumpTab === activeTab);
  }

  if (focusTab) target.focus();
  if (scrollToInspector) {
    $("#inspector")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  btn.addEventListener("keydown", (e) => {
    const idx = tabButtons.indexOf(btn);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      activateTab(tabButtons[(idx + 1) % tabButtons.length].dataset.tab, { focusTab: true });
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      activateTab(
        tabButtons[(idx - 1 + tabButtons.length) % tabButtons.length].dataset.tab,
        { focusTab: true }
      );
    } else if (e.key === "Home") {
      e.preventDefault();
      activateTab(tabButtons[0].dataset.tab, { focusTab: true });
    } else if (e.key === "End") {
      e.preventDefault();
      activateTab(tabButtons[tabButtons.length - 1].dataset.tab, { focusTab: true });
    }
  });
}

document.addEventListener("click", (e) => {
  const trigger = e.target.closest("[data-jump-tab]");
  if (!trigger) return;
  activateTab(trigger.dataset.jumpTab, { scrollToInspector: true });
});

// ---------- Search & Filters ----------
const matchesQuery = (...parts) => {
  if (!searchQuery) return true;
  return parts.some((p) => String(p ?? "").toLowerCase().includes(searchQuery));
};

$("#global-search")?.addEventListener("input", (e) => {
  searchQuery = e.target.value.trim().toLowerCase();
  const clearBtn = $("#clear-search");
  if (clearBtn) clearBtn.hidden = !searchQuery;
  if (latestState) renderAll(latestState);
});

$("#clear-search")?.addEventListener("click", () => {
  const input = $("#global-search");
  if (input) {
    input.value = "";
    input.focus();
  }
  searchQuery = "";
  $("#clear-search").hidden = true;
  if (latestState) renderAll(latestState);
});

for (const btn of $$("[data-tap-filter]")) {
  btn.addEventListener("click", () => {
    tapFilter = btn.dataset.tapFilter;
    for (const b of $$("[data-tap-filter]")) {
      b.setAttribute("aria-pressed", String(b === btn));
    }
    if (latestState) renderInspector(latestState);
  });
}

for (const btn of $$("[data-alert-filter]")) {
  btn.addEventListener("click", () => {
    alertFilter = btn.dataset.alertFilter;
    for (const b of $$("[data-alert-filter]")) {
      b.setAttribute("aria-pressed", String(b === btn));
    }
    if (latestState) renderInspector(latestState);
  });
}

// ---------- SVG Visuals: GPS Map, G-Force Sparkline, Speedometer Gauge ----------
function drawMap(track, heading) {
  const svg = $("#map");
  if (!svg) return;
  svg.replaceChildren();
  const W = 440;
  const H = 220;
  const pad = 34;

  const add = (tag, attrs, text) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text !== undefined) el.textContent = text;
    svg.appendChild(el);
    return el;
  };

  // Lagoon gradient for route trail
  const defs = add("defs", {});
  const grad = document.createElementNS(SVG_NS, "linearGradient");
  grad.setAttribute("id", "lagoon-route");
  grad.setAttribute("x1", "0%");
  grad.setAttribute("y1", "0%");
  grad.setAttribute("x2", "100%");
  grad.setAttribute("y2", "100%");
  for (const [offset, color] of [
    ["0%", "#03045e"],
    ["55%", "#0077b6"],
    ["100%", "#00b4d8"],
  ]) {
    const stop = document.createElementNS(SVG_NS, "stop");
    stop.setAttribute("offset", offset);
    stop.setAttribute("stop-color", color);
    grad.appendChild(stop);
  }
  defs.appendChild(grad);

  // Subtle geometric map blocks (non-grid cartographic backdrop)
  add("rect", { class: "map-block", x: 18, y: 18, width: 112, height: 64, rx: 10 });
  add("rect", { class: "map-block", x: 162, y: 24, width: 140, height: 52, rx: 10 });
  add("rect", { class: "map-block", x: 320, y: 38, width: 96, height: 84, rx: 10 });
  add("rect", { class: "map-block", x: 34, y: 112, width: 120, height: 78, rx: 10 });
  add("rect", { class: "map-block", x: 186, y: 106, width: 112, height: 82, rx: 10 });
  add("path", { class: "map-road", d: "M0 95H440 M148 0V220 M312 0V220" });
  add("text", { class: "north-label", x: W - 18, y: 22, "text-anchor": "middle" }, "N");

  if (!track || track.length === 0) {
    add(
      "text",
      { class: "empty", x: W / 2, y: H / 2 + 4, "text-anchor": "middle" },
      "Waiting for live GPS coordinates..."
    );
    return;
  }

  const [lat0, lon0] = track[track.length - 1];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const pts = track.map(([la, lo]) => [(lo - lon0) * kx, (la - lat0) * 111320]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 180);
  const scale = (Math.min(W, H) - 2 * pad) / span;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const sx = (m) => W / 2 + (m - cx) * scale;
  const sy = (m) => H / 2 - (m - cy) * scale;

  if (pts.length > 1) {
    const d = pts.map((p, i) => `${i ? "L" : "M"}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(" ");
    add("path", { class: "trail", d });
  }
  add("circle", { class: "start", cx: sx(pts[0][0]), cy: sy(pts[0][1]), r: 4.5 });

  const px = sx(pts[pts.length - 1][0]);
  const py = sy(pts[pts.length - 1][1]);
  add("circle", { class: "pos-ring", cx: px, cy: py, r: 15 });
  add("circle", { class: "pos-dot", cx: px, cy: py, r: 6 });
  add("path", {
    class: "arrow",
    d: "M0 -17 L5 -8 L-5 -8 Z",
    transform: `translate(${px},${py}) rotate(${heading || 0})`,
  });

  const nice = [20, 50, 100, 200, 500, 1000, 2000, 5000].filter((m) => m * scale <= 90).pop() || 20;
  const len = nice * scale;
  add("line", { class: "scale", x1: 16, x2: 16 + len, y1: H - 14, y2: H - 14 });
  add("text", { class: "scale-label", x: 16, y: H - 22 }, nice >= 1000 ? `${nice / 1000} km` : `${nice} m`);
}

function drawSpark(svg, data, { min, max, base, width = 380, height = 56 } = {}) {
  if (!svg) return;
  svg.replaceChildren();

  const add = (tag, attrs, text) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text !== undefined) el.textContent = text;
    svg.appendChild(el);
  };

  if (!data || data.length < 2) {
    add(
      "text",
      { class: "empty", x: width / 2, y: height / 2 + 4, "text-anchor": "middle" },
      "Collecting MPU6050 vibration samples..."
    );
    return;
  }

  const lo = min ?? Math.min(...data);
  const hi = Math.max(max ?? Math.max(...data), lo + 1e-6);
  const pad = 6;
  const x = (i) => (i / (data.length - 1)) * width;
  const y = (v) => height - pad - ((v - lo) / (hi - lo)) * (height - 2 * pad);
  const pts = data.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);

  if (base !== undefined && base >= lo && base <= hi) {
    add("line", { class: "base", x1: 0, x2: width, y1: y(base), y2: y(base) });
  }
  add("path", { class: "area", d: `M0,${height} L${pts.join(" L")} L${width},${height} Z` });
  add("path", { class: "line", d: `M${pts.join(" L")}` });
}

function drawSpeedGauge(speed) {
  const svg = $("#speed-gauge");
  if (!svg) return;
  svg.replaceChildren();

  const cx = 120;
  const cy = 118;
  const r = 84;
  const maxSpeed = 100;
  const ratio = Math.max(0, Math.min(1, Number(speed || 0) / maxSpeed));
  const arcLen = Math.PI * r;

  const add = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.appendChild(el);
    return el;
  };

  const defs = add("defs", {});
  const grad = document.createElementNS(SVG_NS, "linearGradient");
  grad.setAttribute("id", "lagoon-gauge");
  grad.setAttribute("x1", "0%");
  grad.setAttribute("y1", "100%");
  grad.setAttribute("x2", "100%");
  grad.setAttribute("y2", "0%");
  for (const [offset, color] of [
    ["0%", "#03045e"],
    ["55%", "#0077b6"],
    ["100%", "#00b4d8"],
  ]) {
    const stop = document.createElementNS(SVG_NS, "stop");
    stop.setAttribute("offset", offset);
    stop.setAttribute("stop-color", color);
    grad.appendChild(stop);
  }
  defs.appendChild(grad);

  const arcPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  add("path", {
    d: arcPath,
    fill: "none",
    stroke: "var(--gauge-track)",
    "stroke-width": 16,
    "stroke-linecap": "round",
  });

  if (ratio > 0) {
    add("path", {
      d: arcPath,
      fill: "none",
      stroke: "url(#lagoon-gauge)",
      "stroke-width": 16,
      "stroke-linecap": "round",
      "stroke-dasharray": `${(arcLen * ratio).toFixed(1)} ${arcLen.toFixed(1)}`,
    });
  }

  // Needle pointing along the semicircle (-180 deg at 0 km/h to 0 deg at 100 km/h)
  const angleRad = Math.PI * (1 - ratio);
  const nx = cx + Math.cos(angleRad) * (r - 18);
  const ny = cy - Math.sin(angleRad) * (r - 18);
  add("line", {
    x1: cx,
    y1: cy,
    x2: nx.toFixed(1),
    y2: ny.toFixed(1),
    stroke: "var(--ink)",
    "stroke-width": 3,
    "stroke-linecap": "round",
  });
  add("circle", { cx, cy, r: 6, fill: "var(--lagoon-700)" });
}

// ---------- Markup Helpers ----------
const tagHtml = (text, tone) => `<span class="tag" data-tone="${esc(tone || "")}">${esc(text)}</span>`;

const copyBtnHtml = (value, label) =>
  value
    ? `<button type="button" class="copy-btn" data-copy="${esc(value)}" aria-label="${esc(label)}: ${esc(value)}">Copy ${esc(shortHex(value))}</button>`
    : "--";

// ---------- Section Renderers ----------
function renderSystemBanner(s) {
  const banner = $("#system-banner");
  const c = s.chain;

  if (!s.mqtt.connected) {
    banner.hidden = false;
    banner.dataset.tone = "bad";
    setText("#banner-title", "MQTT broker disconnected");
    setText("#banner-detail", "Reconnecting to broker.hivemq.com to receive live vehicle telemetry.");
    return;
  }

  if (s.feed === "waiting" || s.feed === "stale") {
    banner.hidden = false;
    banner.dataset.tone = "neutral";
    setText(
      "#banner-title",
      s.feed === "waiting" ? "Waiting for sensor publisher" : "Sensor stream paused"
    );
    setText(
      "#banner-detail",
      "Run node sensor.js in a terminal to stream GPS, tire pressure, NFC taps, and odometer checkpoints."
    );
    return;
  }

  if (c.status !== "online") {
    banner.hidden = false;
    banner.dataset.tone = "bad";
    setText("#banner-title", "Blockchain ledger offline");
    setText(
      "#banner-detail",
      c.error ||
        "Run npx hardhat node, deploy SmartVehicleKey.sol, and start node processor.js to store records on-chain."
    );
    return;
  }

  banner.hidden = true;
}

function renderLocationAndMotion(s) {
  const v = s.vehicle;
  const hasFix = v.lat !== null && v.lon !== null;

  const liveEl = $("#loc-live");
  if (liveEl) {
    const label = s.feed === "live" ? "live" : s.feed;
    setText(liveEl, label);
    liveEl.dataset.state = s.feed;
  }

  setText("#sats", v.satellites ?? "--");
  setText(
    "#heading",
    hasFix ? `${Math.round(v.heading)}° ${COMPASS[Math.round(v.heading / 45) % 8]}` : "--"
  );

  const copyCoordsBtn = $("#copy-coords");
  const mapsTop = $("#maps-link-top");
  const mapsOverlay = $("#maps-link");
  const jumpBtn = $("#jump-ledger-btn");

  if (hasFix) {
    const coords = `${v.lat.toFixed(6)}, ${v.lon.toFixed(6)}`;
    const url = `https://maps.google.com/?q=${encodeURIComponent(`${v.lat},${v.lon}`)}`;
    setText("#coord-line", coords);
    setText("#coord-meta", `${s.history.track.length} route point${s.history.track.length === 1 ? "" : "s"} tracked`);
    if (copyCoordsBtn) {
      copyCoordsBtn.disabled = false;
      copyCoordsBtn.dataset.copy = coords;
    }
    if (mapsTop) {
      mapsTop.hidden = false;
      mapsTop.href = url;
    }
    if (mapsOverlay) {
      mapsOverlay.hidden = false;
      mapsOverlay.href = url;
    }
    if (jumpBtn) jumpBtn.hidden = true;
  } else {
    setText("#coord-line", "Waiting for first GNSS fix...");
    setText("#coord-meta", "Run node sensor.js to stream coordinates");
    if (copyCoordsBtn) copyCoordsBtn.disabled = true;
    if (mapsTop) mapsTop.hidden = true;
    if (mapsOverlay) mapsOverlay.hidden = true;
    if (jumpBtn) jumpBtn.hidden = false;
  }

  drawMap(s.history.track, v.heading);

  // Motion & Tilt
  setText("#g", v.accelG.toFixed(2));
  setText("#tilt", `${v.pitch.toFixed(1)}°`);
  setText(
    "#imu-mode",
    s.armed ? "Armed 0.2 g sensitivity (30s guard)" : "Standard 0.4 g parked guard"
  );

  const limit = s.armed ? 0.2 : 0.4;
  const shock =
    v.accelG >= 4
      ? ["Crash", "bad"]
      : v.accelG >= 2
        ? ["Shock", "warn"]
        : !v.ignition && Math.abs(v.accelG - 1) > limit
          ? ["Vibration", "warn"]
          : ["Steady", "ok"];
  setBadge("#imu-chip", shock[0], shock[1]);

  const pct = Math.max(5, Math.min(100, (v.accelG / 4.0) * 100));
  const bar = $("#g-bar");
  if (bar) {
    bar.style.width = `${pct.toFixed(1)}%`;
    bar.dataset.alert = String(shock[1] !== "ok");
  }

  const maxG = Math.max(2.5, ...(s.history.g || [1]));
  drawSpark($("#spark-g"), s.history.g, { min: 0, max: maxG, base: 1 });
}

function renderKeyTilesAndGuard(s) {
  const c = s.chain;
  const online = c.status === "online";
  const lastTap = s.taps[s.taps.length - 1];

  if (!lastTap) {
    setText("#latest-uid", "No tap recorded yet");
    setText("#latest-tap-sub", "Waiting for parked NFC tap");
    setBadge("#tap-chip", "Standby", "neutral");
    $("#step-hash").dataset.done = "false";
    $("#step-anchor").dataset.done = "false";
    $("#copy-latest-hash").disabled = true;
  } else {
    setText("#latest-uid", lastTap.uid);
    setText("#latest-tap-sub", `${clock(lastTap.at)} | ${humanVehicleState(lastTap.state)}`);
    if (!lastTap.verified) setBadge("#tap-chip", "Integrity Failed", "bad");
    else if (lastTap.granted) setBadge("#tap-chip", "Access Granted", "ok");
    else setBadge("#tap-chip", "Access Denied", "bad");

    $("#step-hash").dataset.done = String(Boolean(lastTap.verified));
    $("#step-anchor").dataset.done = String(Boolean(lastTap.anchored));
    const copyBtn = $("#copy-latest-hash");
    copyBtn.disabled = false;
    copyBtn.dataset.copy = lastTap.hash;
  }

  // 2x3 quick tiles
  setText("#qt-taps", `${s.taps.length} tap${s.taps.length === 1 ? "" : "s"}`);
  setText("#qt-odo", s.vehicle.odometerKm === null ? "-- km" : `${nf(s.vehicle.odometerKm, 1)} km`);
  const critAlerts = (s.alerts || []).filter((a) => a.level === "danger").length;
  setText(
    "#qt-alerts",
    critAlerts ? `${critAlerts} critical` : `${(s.alerts || []).length} logged`
  );
  setText("#qt-achain", !online ? "Offline" : c.accessValid ? `Valid (${c.accessCount})` : "Broken");
  setText("#qt-ochain", !online ? "Offline" : c.odoValid ? `Valid (${c.odoCount})` : "Broken");
  setText("#qt-block", !online ? c.status : `Block ${c.block}`);

  // Guard card
  const guardCard = $("#guard-card");
  const recentDanger = (s.alerts || []).find(
    (a) => a.level === "danger" && s.now - Date.parse(a.at) < 120000
  );
  if (s.vehicle.towing) {
    guardCard.dataset.tone = "bad";
    setText("#guard-sub", `Towing suspected: moving ${nf(s.vehicle.speed, 1)} km/h with ignition off`);
  } else if (s.armed) {
    guardCard.dataset.tone = "bad";
    setText("#guard-sub", "Denied NFC key triggered 30 s high-sensitivity guard");
  } else if (recentDanger) {
    guardCard.dataset.tone = "bad";
    setText("#guard-sub", `${recentDanger.title}: ${recentDanger.detail}`);
  } else {
    guardCard.dataset.tone = "ok";
    setText("#guard-sub", "No active tamper or towing alerts");
  }
}

function renderVehicleAndSpeed(s) {
  const v = s.vehicle;
  const c = s.chain;

  // Top-right 3-item status strip
  setText("#strip-feed", s.feed === "live" ? "Live" : s.feed);
  setText("#strip-time", s.mqtt.lastMessageAt ? clock(s.mqtt.lastMessageAt) : "--:--:--");
  setText(
    "#strip-ledger",
    c.status === "online" ? `Block ${c.block}` : c.status === "connecting" ? "Connecting" : "Offline"
  );

  // Vehicle pills
  setText("#veh-odo", v.odometerKm === null ? "-- km" : `${nf(v.odometerKm, 3)} km`);

  let worst = null;
  for (const pos of POSITIONS) {
    const t = v.tires[pos];
    const svgTire = $(`#svg-tire-${pos}`);
    const chip = $(`#chip-${pos}`);
    if (!t) {
      if (svgTire) svgTire.dataset.level = "none";
      if (chip) chip.dataset.level = "none";
      setText(`#tl-${pos}`, "--");
      continue;
    }
    if (svgTire) svgTire.dataset.level = t.level;
    if (chip) chip.dataset.level = t.level;
    setText(`#tl-${pos}`, t.psi.toFixed(1));
    if (t.level !== "ok" && (!worst || t.level === "critical")) worst = { pos, ...t };
  }

  const tpmsPill = $("#veh-tpms-pill");
  if (!Object.keys(v.tires).length) {
    setText("#veh-tires", "Waiting");
    if (tpmsPill) tpmsPill.dataset.tone = "neutral";
  } else if (worst) {
    setText("#veh-tires", `${worst.pos} ${worst.psi.toFixed(1)} psi`);
    if (tpmsPill) tpmsPill.dataset.tone = "bad";
  } else {
    setText("#veh-tires", "All Normal");
    if (tpmsPill) tpmsPill.dataset.tone = "ok";
  }

  $("#car-svg").dataset.ign = v.ignition ? "on" : "off";
  setText("#speed", nf(v.speed, 0));
  drawSpeedGauge(v.speed);

  const activeMode = s.armed ? "ARMED" : v.towing ? "TOW" : v.ignition ? "DRIVE" : "PARK";
  for (const mode of ["PARK", "DRIVE", "TOW", "ARMED"]) {
    const el = $(`#mode-${mode}`);
    if (el) el.dataset.active = String(mode === activeMode);
  }
}

function renderInspector(s) {
  const c = s.chain;
  const online = c.status === "online";

  // 1. Taps
  const allTaps = s.taps.slice().reverse();
  const tapFiltered = allTaps.filter((t) => {
    if (tapFilter === "granted" && !(t.verified && t.granted)) return false;
    if (tapFilter === "denied" && (t.verified && t.granted)) return false;
    return matchesQuery(t.uid, t.state, t.hash, t.reason, t.granted ? "granted" : "denied");
  });
  setText("#tc-taps", tapFiltered.length);
  setText(
    "#tap-summary",
    allTaps.length
      ? `Showing ${tapFiltered.length} of ${allTaps.length} recent NFC taps`
      : "No key taps recorded yet"
  );
  setHtml(
    "#tap-list",
    tapFiltered.length
      ? tapFiltered
          .map((t) => {
            const bad = !t.verified || !t.granted;
            return `<li class="event-card" data-tone="${bad ? "bad" : "ok"}">
              <div class="event-top">
                <span class="event-title">Key UID: <code>${esc(t.uid)}</code></span>
                <time class="event-time" datetime="${esc(t.at)}">${esc(clock(t.at))}</time>
              </div>
              <p class="event-detail">${esc(humanVehicleState(t.state))}${t.reason ? " (" + esc(t.reason) + ")" : ""}</p>
              <div class="event-foot">
                <div class="tag-row">
                  ${tagHtml(t.granted ? "Granted" : "Denied", t.granted ? "ok" : "bad")}
                  ${tagHtml(t.verified ? "SHA-256 Verified" : "Integrity Failed", t.verified ? "ok" : "bad")}
                  ${tagHtml(t.anchored ? "On-Chain" : "Pending", t.anchored ? "ok" : "warn")}
                </div>
                ${copyBtnHtml(t.hash, "Copy access log hash")}
              </div>
            </li>`;
          })
          .join("")
      : `<li class="empty-state"><strong>${
          searchQuery ? "No matching NFC taps" : "No NFC key taps recorded yet"
        }</strong>${
          searchQuery
            ? `No key taps match "${esc(searchQuery)}". Clear search or switch filter.`
            : "Run node sensor.js; NFC backup taps trigger automatically while parked."
        }</li>`
  );

  // 2. Odometer
  const allOdos = s.odometer.slice().reverse();
  const odoFiltered = allOdos.filter((r) => matchesQuery(r.km, r.hash, r.reason, "odometer"));
  setText("#tc-odo", odoFiltered.length);
  const badOdo = s.odometer.some((r) => !r.verified && s.now - Date.parse(r.at) < 120000);
  setBadge(
    "#odo-chip",
    !s.odometer.length ? "Waiting" : badOdo ? "Tamper Alert" : "Chain Verified",
    !s.odometer.length ? "neutral" : badOdo ? "bad" : "ok"
  );
  setText(
    "#odo-summary",
    allOdos.length
      ? `Showing ${odoFiltered.length} of ${allOdos.length} recent odometer proofs`
      : "Waiting for 10-second SHA-256 odometer checkpoints"
  );
  setHtml(
    "#odo-list",
    odoFiltered.length
      ? odoFiltered
          .map(
            (r) => `<li class="event-card" data-tone="${r.verified ? "ok" : "bad"}">
              <div class="event-top">
                <span class="event-title">${nf(r.km, 3)} km</span>
                <time class="event-time" datetime="${esc(r.at)}">${esc(clock(r.at))}</time>
              </div>
              ${r.reason ? `<p class="event-detail">${esc(r.reason)}</p>` : ""}
              <div class="event-foot">
                <div class="tag-row">
                  ${tagHtml(r.verified ? "Chain Verified" : "Tamper Rejected", r.verified ? "ok" : "bad")}
                  ${tagHtml(r.anchored ? "On-Chain" : "Pending", r.anchored ? "ok" : "warn")}
                </div>
                ${copyBtnHtml(r.hash, "Copy odometer hash")}
              </div>
            </li>`
          )
          .join("")
      : `<li class="empty-state"><strong>${
          searchQuery ? "No matching odometer checkpoints" : "No odometer checkpoints yet"
        }</strong>${
          searchQuery
            ? `No odometer checkpoints match "${esc(searchQuery)}".`
            : "sensor.js emits a SHA-256 chained odometer record every 10 seconds."
        }</li>`
  );

  // 3. Alerts
  const allAlerts = s.alerts || [];
  const alertFiltered = allAlerts.filter((a) => {
    if (alertFilter === "danger" && a.level !== "danger") return false;
    return matchesQuery(a.title, a.detail, a.level);
  });
  setText("#tc-alerts", alertFiltered.length);
  setText(
    "#alert-summary",
    allAlerts.length
      ? `Showing ${alertFiltered.length} of ${allAlerts.length} logged events`
      : "All systems clear"
  );
  setHtml(
    "#alert-list",
    alertFiltered.length
      ? alertFiltered
          .map((a) => {
            const crit = a.level === "danger";
            const ok = a.level === "ok";
            return `<li class="event-card" data-tone="${crit ? "bad" : "ok"}">
              <div class="event-top">
                <div class="tag-row">
                  ${tagHtml(crit ? "Critical" : ok ? "Resolved" : "Warning", crit ? "bad" : ok ? "ok" : "warn")}
                  <span class="event-title">${esc(a.title)}</span>
                </div>
                <time class="event-time" datetime="${esc(a.at)}">${esc(clock(a.at))}</time>
              </div>
              ${a.detail ? `<p class="event-detail">${esc(a.detail)}</p>` : ""}
            </li>`;
          })
          .join("")
      : `<li class="empty-state"><strong>${
          searchQuery ? "No matching alerts" : "No alerts triggered"
        }</strong>${
          searchQuery
            ? `No security or safety alerts match "${esc(searchQuery)}".`
            : "Towing, impact shock, denied NFC taps, tire drops, and integrity errors appear here."
        }</li>`
  );

  // 4. On-Chain Access Logs
  const chainAccess = (online ? c.recentAccess || [] : []).filter((r) =>
    matchesQuery(r.uid, r.state, r.hash, r.granted ? "granted" : "denied")
  );
  setText("#tc-caccess", online ? (searchQuery ? chainAccess.length : c.accessCount) : 0);
  setHtml(
    "#t-access",
    chainAccess.length
      ? chainAccess
          .map(
            (r) => `<tr>
              <td>#${r.index}</td>
              <td>${esc(clock(r.blockTime * 1000))}</td>
              <td><code>${esc(r.uid)}</code></td>
              <td>${esc(humanVehicleState(r.state))}</td>
              <td>${tagHtml(r.granted ? "Granted" : "Denied", r.granted ? "ok" : "bad")}</td>
              <td>${copyBtnHtml(r.hash, `Copy access log #${r.index} hash`)}</td>
            </tr>`
          )
          .join("")
      : `<tr><td class="empty-cell" colspan="6">${
          !online
            ? "Blockchain ledger offline. Start npx hardhat node and node processor.js."
            : searchQuery
              ? `No on-chain access logs match "${esc(searchQuery)}".`
              : "No access logs stored on-chain yet."
        }</td></tr>`
  );

  // 5. On-Chain Odometer
  const chainOdo = (online ? c.recentOdo || [] : []).filter((r) =>
    matchesQuery(r.vin, r.km, r.hash)
  );
  setText("#tc-codo", online ? (searchQuery ? chainOdo.length : c.odoCount) : 0);
  setHtml(
    "#t-odo",
    chainOdo.length
      ? chainOdo
          .map(
            (r) => `<tr>
              <td>#${r.index}</td>
              <td>${esc(clock(r.blockTime * 1000))}</td>
              <td><code>${esc(r.vin)}</code></td>
              <td><strong>${nf(r.km, 3)} km</strong> (${nf(Math.round(r.km * 1000))} m)</td>
              <td>${copyBtnHtml(r.hash, `Copy odometer record #${r.index} hash`)}</td>
            </tr>`
          )
          .join("")
      : `<tr><td class="empty-cell" colspan="5">${
          !online
            ? "Blockchain ledger offline. Start npx hardhat node and node processor.js."
            : searchQuery
              ? `No on-chain odometer records match "${esc(searchQuery)}".`
              : "No odometer records stored on-chain yet."
        }</td></tr>`
  );

  // 6. Contract Diagnostics
  const notice = $("#ledger-notice");
  notice.hidden = online || !c.error;
  if (!online && c.error) setText(notice, c.error);

  setText("#l-chain", c.chainId ?? "--");
  setText("#l-block", c.block ?? "--");
  setText("#l-addr", c.address ? shortHex(c.address) : "Not connected");
  const copyAddr = $("#copy-contract");
  if (copyAddr) {
    copyAddr.hidden = !c.address;
    if (c.address) copyAddr.dataset.copy = c.address;
  }
  setText("#l-access", online ? c.accessCount : 0);
  setText("#l-odo", online ? c.odoCount : 0);

  const setIntegrity = (sel, valid, brokenAt) => {
    const el = $(sel);
    if (!online) {
      setText(el, "--");
      el.dataset.tone = "";
      return;
    }
    setText(el, valid ? "Valid" : `Broken at #${brokenAt}`);
    el.dataset.tone = valid ? "ok" : "bad";
  };
  setIntegrity("#l-access-ok", c.accessValid, c.accessBrokenAt);
  setIntegrity("#l-odo-ok", c.odoValid, c.odoBrokenAt);

  // Search counter summary
  const totalMatches =
    tapFiltered.length +
    odoFiltered.length +
    alertFiltered.length +
    chainAccess.length +
    chainOdo.length;
  const searchBadge = $("#search-count");
  if (searchBadge) {
    searchBadge.hidden = !searchQuery;
    if (searchQuery) setText(searchBadge, `${totalMatches} match${totalMatches === 1 ? "" : "es"}`);
  }
  setText(
    "#inspector-sub",
    searchQuery
      ? `${totalMatches} matching record${totalMatches === 1 ? "" : "s"} across all tabs for "${searchQuery}"`
      : "Live MQTT records and verified SmartVehicleKey.sol state"
  );
}

function renderAll(s) {
  latestState = s;
  setText("#vin", s.vehicle.vin);
  renderSystemBanner(s);
  renderLocationAndMotion(s);
  renderKeyTilesAndGuard(s);
  renderVehicleAndSpeed(s);
  renderInspector(s);
}

// ---------- Clipboard Copy & Toast ----------
let toastTimer;
function showToast(text) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const area = document.createElement("textarea");
  area.value = value;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  document.execCommand("copy");
  area.remove();
}

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-copy]");
  if (!btn || btn.disabled) return;
  const value = btn.dataset.copy;
  if (!value) return;
  try {
    await copyText(value);
    showToast(`Copied ${shortHex(value)}`);
  } catch {
    showToast("Clipboard copy blocked by browser");
  }
});

// ---------- SSE Connection ----------
const source = new EventSource("/events");
source.onmessage = (e) => {
  try {
    renderAll(JSON.parse(e.data));
  } catch (err) {
    console.error("Dashboard render error:", err);
  }
};
source.onerror = () => {
  setText("#strip-feed", "Offline");
  setText("#strip-ledger", "Unknown");
  const banner = $("#system-banner");
  if (banner) {
    banner.hidden = false;
    banner.dataset.tone = "bad";
    setText("#banner-title", "Dashboard server connection lost");
    setText("#banner-detail", "Ensure npm run dashboard (node dashboard/server.js) is running on port 3000.");
  }
};
