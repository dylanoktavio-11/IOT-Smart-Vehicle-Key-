// ==========================================================================
// Smart Vehicle Key Dashboard — 3-Page Lagoon SPA Client
// Persistent SSE (/events), Hash Router (#cockpit | #security | #ledger),
// Anti-Flicker DOM Updates, Live Block Flash & Full Cockpit View.
// ==========================================================================

(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ROUTES = ["cockpit", "security", "ledger"];
  const WHEELS = ["FL", "FR", "RL", "RR"];

  // ---------- Application State ----------
  let activeRoute = "cockpit";
  let chartMode = "speed"; // "speed" | "g"
  let tapFilter = "all"; // "all" | "granted" | "denied"
  let alertFilter = "all"; // "all" | "critical"
  let ledgerTab = "access"; // "access" | "odo"
  let searchQuery = "";
  let latestState = null;

  // Anti-flicker & live blockchain animation trackers
  let isHydrated = false;
  let prevBlock = null;
  let prevAccessCount = null;
  let prevOdoCount = null;
  const seenChainHashes = new Set();
  const flashUntilByHash = new Map();
  const prevAnchoredByHash = new Map();
  const secSeenTapKeys = new Set();
  const secTapFlashUntil = new Map();
  const secPrevAnchoredByHash = new Map();
  const secAnchorPulseUntil = new Map();
  const secSeenAlertIds = new Set();
  const secAlertFlashUntil = new Map();
  const ledgerSeenPohKeys = new Set();
  const ledgerPohFlashUntil = new Map();
  const ledgerPrevPohAnchoredByHash = new Map();
  const ledgerPohAnchorPulseUntil = new Map();
  let toastTimer = null;

  // ---------- Formatting & Escaping ----------
  const esc = (val) =>
    String(val ?? "").replace(
      /[&<>"']/g,
      (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
    );

  const fmtNum = (n, decimals = 0) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return "--";
    return v.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  };

  const fmtClock = (input) => {
    if (!input) return "--:--:--";
    const ms = typeof input === "number" && input < 1e12 ? input * 1000 : input;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? "--:--:--" : d.toLocaleTimeString("en-GB");
  };

  const shortHash = (h) => {
    const s = String(h ?? "");
    return s.length > 16 ? `${s.slice(0, 8)}...${s.slice(-6)}` : s || "--";
  };

  const formatVehicleState = (st) => {
    if (st === "IGNITION_ON") return "Ignition On";
    if (st === "IGNITION_OFF") return "Ignition Off";
    return st || "Unknown";
  };

  // ---------- Anti-Flicker DOM Mutators ----------
  function setText(target, value) {
    const el = typeof target === "string" ? $(target) : target;
    if (!el) return;
    const next = String(value ?? "");
    if (el.textContent !== next) el.textContent = next;
  }

  function setHtml(target, html) {
    const el = typeof target === "string" ? $(target) : target;
    if (!el) return;
    if (el._cachedHtml !== html) {
      el._cachedHtml = html;
      el.innerHTML = html;
    }
  }

  function setData(target, key, value) {
    const el = typeof target === "string" ? $(target) : target;
    if (!el) return;
    const next = String(value ?? "");
    if (el.dataset[key] !== next) el.dataset[key] = next;
  }

  function setHidden(target, hidden) {
    const el = typeof target === "string" ? $(target) : target;
    if (!el) return;
    const next = Boolean(hidden);
    if (el.hidden !== next) el.hidden = next;
  }

  function setBadge(target, text, tone = "neutral") {
    const el = typeof target === "string" ? $(target) : target;
    if (!el) return;
    setText(el, text);
    setData(el, "tone", tone);
  }

  function triggerAnimClass(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    // Force reflow so rapid consecutive events re-trigger cleanly
    void el.offsetWidth;
    el.classList.add(cls);
  }

  // ---------- Hero Car JPEG Background Cutout ----------
  // Isolates the top-down white sedan from its outer #FFFFFF JPEG background
  // so it floats cleanly above the Lagoon 4-stop gradient without a white box.
  function initHeroCarCutout() {
    const img = $("#hero-car-img");
    if (!img) return;

    const processImage = () => {
      if (img.dataset.cutout === "true") return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) return;

      try {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;

        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        const total = w * h;
        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        const isOuterBg = (idx, y) => {
          if (y < 4 || y >= h - 4) return true;
          const p = idx * 4;
          return data[p] >= 250 && data[p + 1] >= 250 && data[p + 2] >= 250;
        };

        const enqueue = (x, y) => {
          if (x < 0 || x >= w || y < 0 || y >= h) return;
          const idx = y * w + x;
          if (visited[idx] || !isOuterBg(idx, y)) return;
          visited[idx] = 1;
          queue[tail++] = idx;
        };

        enqueue(6, 6);
        enqueue(w - 7, 6);
        enqueue(6, h - 7);
        enqueue(w - 7, h - 7);

        while (head < tail) {
          const idx = queue[head++];
          const x = idx % w;
          const y = (idx - x) / w;
          if (x > 0) enqueue(x - 1, y);
          if (x + 1 < w) enqueue(x + 1, y);
          if (y > 0) enqueue(x, y - 1);
          if (y + 1 < h) enqueue(x, y + 1);
        }

        // Clear background pixels & feather 1px edge halo
        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            const p = idx * 4;
            if (visited[idx]) {
              data[p + 3] = 0;
              continue;
            }
            const touchesBg =
              (x > 0 && visited[idx - 1]) ||
              (x + 1 < w && visited[idx + 1]) ||
              (y > 0 && visited[idx - w]) ||
              (y + 1 < h && visited[idx + w]);

            if (touchesBg) {
              const avg = (data[p] + data[p + 1] + data[p + 2]) / 3;
              if (avg >= 242) {
                data[p + 3] = Math.max(0, Math.min(255, Math.round(((255 - avg) / 14) * 255)));
              }
            }

            if (data[p + 3] > 12) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (maxX <= minX || maxY <= minY) return;
        ctx.putImageData(imgData, 0, 0);

        const pad = 4;
        const cx = Math.max(0, minX - pad);
        const cy = Math.max(0, minY - pad);
        const cw = Math.min(w - cx, maxX - minX + 1 + pad * 2);
        const ch = Math.min(h - cy, maxY - minY + 1 + pad * 2);

        const out = document.createElement("canvas");
        out.width = cw;
        out.height = ch;
        const outCtx = out.getContext("2d");
        outCtx.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);

        img.dataset.cutout = "true";
        img.src = out.toDataURL("image/png");
      } catch {
        // Fallback gracefully to original JPEG asset
      }
    };

    if (img.complete && img.naturalWidth > 0) processImage();
    else img.addEventListener("load", processImage, { once: true });
  }

  // ---------- Mobile Drawer Sidebar ----------
  function openSidebar() {
    $("#sidebar")?.classList.add("is-open");
    $("#sidebar-toggle")?.setAttribute("aria-expanded", "true");
    setHidden("#sidebar-backdrop", false);
  }

  function closeSidebar() {
    $("#sidebar")?.classList.remove("is-open");
    $("#sidebar-toggle")?.setAttribute("aria-expanded", "false");
    setHidden("#sidebar-backdrop", true);
  }

  $("#sidebar-toggle")?.addEventListener("click", () => {
    const isOpen = $("#sidebar")?.classList.contains("is-open");
    if (isOpen) closeSidebar();
    else openSidebar();
  });

  $("#sidebar-close")?.addEventListener("click", closeSidebar);
  $("#sidebar-backdrop")?.addEventListener("click", closeSidebar);

  // Auto-close mobile drawer on Escape or desktop breakpoint resize
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("#sidebar")?.classList.contains("is-open")) {
      closeSidebar();
    }
  });

  const desktopMq = window.matchMedia?.("(min-width: 1024px)");
  if (desktopMq?.addEventListener) {
    desktopMq.addEventListener("change", (ev) => {
      if (ev.matches) closeSidebar();
    });
  }

  // ---------- SPA Hash Router ----------
  function parseHashRoute() {
    const raw = (window.location.hash || "#cockpit").replace(/^#/, "").trim().toLowerCase();
    return ROUTES.includes(raw) ? raw : "cockpit";
  }

  function syncRoute() {
    const next = parseHashRoute();
    const changed = next !== activeRoute;
    activeRoute = next;

    for (const id of ROUTES) {
      const section = document.getElementById(id);
      if (section) section.hidden = id !== activeRoute;
    }

    for (const link of $$(".nav-link[data-route]")) {
      const active = link.dataset.route === activeRoute;
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }

    closeSidebar();
    if (changed) window.scrollTo({ top: 0, behavior: "auto" });
    if (latestState) renderSearchStatus(latestState);
  }

  window.addEventListener("hashchange", syncRoute);

  // Ensure initial URL has a valid SPA hash without triggering page reload
  if (!window.location.hash || !ROUTES.includes(window.location.hash.replace(/^#/, ""))) {
    history.replaceState(null, "", "#cockpit");
  }
  syncRoute();

  // Alert Bell jumps straight to #security
  $("#alert-bell")?.addEventListener("click", () => {
    window.location.hash = "#security";
  });

  // ---------- Clipboard Toast ----------
  function showToast(message) {
    const toast = $("#toast");
    if (!toast) return;
    setText(toast, message);
    setHidden(toast, false);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      setHidden(toast, true);
    }, 1800);
  }

  async function copyToClipboard(value) {
    if (!value) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      const preview = value.length > 26 ? shortHash(value) : value;
      showToast(`Copied to clipboard: ${preview}`);
    } catch {
      showToast("Unable to access clipboard");
    }
  }

  document.addEventListener("click", (e) => {
    const switchTabBtn = e.target.closest("[data-switch-ledger-tab]");
    if (switchTabBtn) {
      setLedgerTab(switchTabBtn.dataset.switchLedgerTab);
      return;
    }

    const copyTrigger = e.target.closest("[data-copy]");
    if (!copyTrigger || copyTrigger.disabled) return;
    const val = copyTrigger.dataset.copy;
    if (val) {
      copyToClipboard(val);
      if (copyTrigger.classList.contains("mini-copy-btn")) {
        copyTrigger.classList.add("is-copied");
        setTimeout(() => copyTrigger.classList.remove("is-copied"), 900);
      }
    }
  });

  // ---------- Global Search ----------
  function matchesSearch(...fields) {
    if (!searchQuery) return true;
    return fields.some((f) => String(f ?? "").toLowerCase().includes(searchQuery));
  }

  function clearGlobalSearch(refocus = false) {
    const input = $("#global-search");
    if (input) {
      input.value = "";
      if (refocus) input.focus();
    }
    searchQuery = "";
    setHidden("#search-clear", true);
    if (latestState) renderAll(latestState);
  }

  $("#global-search")?.addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    setHidden("#search-clear", !searchQuery);
    if (latestState) renderAll(latestState);
  });

  $("#global-search")?.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && searchQuery) {
      e.preventDefault();
      clearGlobalSearch(true);
    }
  });

  $("#search-clear")?.addEventListener("click", () => clearGlobalSearch(true));

  // ---------- Telemetry Chart Toggle ----------
  for (const btn of $$(".chart-tab[data-chart]")) {
    btn.addEventListener("click", () => {
      chartMode = btn.dataset.chart === "g" ? "g" : "speed";
      for (const tab of $$(".chart-tab[data-chart]")) {
        const active = tab === btn;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", String(active));
      }
      if (latestState) renderTelemetryActivity(latestState);
    });
  }

  // ---------- Smooth SVG Lagoon Area-Fill Chart ----------
  function buildSmoothSvgPath(pts, minYClamp, maxYClamp) {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    if (pts.length === 2) {
      return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} L ${pts[1][0].toFixed(1)} ${pts[1][1].toFixed(1)}`;
    }

    const clampY = (y) => Math.max(minYClamp, Math.min(maxYClamp, y));
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i === 0 ? 0 : i - 1];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];

      const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
      const cp1y = clampY(p1[1] + (p2[1] - p0[1]) / 6);
      const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
      const cp2y = clampY(p2[1] - (p3[1] - p1[1]) / 6);

      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
  }

  function renderTelemetryActivity(s) {
    const v = s.vehicle || {};
    const hist = s.history || {};
    const isSpeed = chartMode === "speed";

    if (isSpeed) {
      setText("#telemetry-caption", "Live GNSS velocity curve (up to 60 recent packets)");
      setText("#telemetry-stat-label", "Current Speed");
      setText("#telemetry-stat-val", `${fmtNum(v.speed ?? 0, 1)} km/h`);
    } else {
      setText("#telemetry-caption", "MPU6050 resultant G-force stream (1.00 g parked baseline)");
      setText("#telemetry-stat-label", "Resultant Force");
      setText("#telemetry-stat-val", `${fmtNum(v.accelG ?? 1, 2)} g`);
    }

    const svg = $("#telemetry-svg");
    if (!svg) return;

    const rawSeries = isSpeed ? hist.speed || [] : hist.g || [];
    const sig = `${chartMode}|${s.feed}|${rawSeries.map((n) => Number(n).toFixed(2)).join(",")}`;
    if (svg._chartSig === sig) return;
    svg._chartSig = sig;

    svg.replaceChildren();

    const W = 680;
    const H = 210;
    const left = 46;
    const right = W - 20;
    const top = 20;
    const bottom = H - 30;
    const plotW = right - left;
    const plotH = bottom - top;

    const add = (tag, attrs = {}, text) => {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, String(val));
      if (text !== undefined) el.textContent = text;
      svg.appendChild(el);
      return el;
    };

    // Gradients
    const defs = add("defs");
    const areaGrad = document.createElementNS(SVG_NS, "linearGradient");
    areaGrad.setAttribute("id", "lagoon-area-fill");
    areaGrad.setAttribute("x1", "0");
    areaGrad.setAttribute("y1", "0");
    areaGrad.setAttribute("x2", "0");
    areaGrad.setAttribute("y2", "1");
    for (const [offset, color, opacity] of [
      ["0%", "#00B4D8", "0.34"],
      ["65%", "#CAF0F8", "0.16"],
      ["100%", "#CAF0F8", "0.0"],
    ]) {
      const st = document.createElementNS(SVG_NS, "stop");
      st.setAttribute("offset", offset);
      st.setAttribute("stop-color", color);
      st.setAttribute("stop-opacity", opacity);
      areaGrad.appendChild(st);
    }
    defs.appendChild(areaGrad);

    const colGrad = document.createElementNS(SVG_NS, "linearGradient");
    colGrad.setAttribute("id", "lagoon-focus-col");
    colGrad.setAttribute("x1", "0");
    colGrad.setAttribute("y1", "0");
    colGrad.setAttribute("x2", "0");
    colGrad.setAttribute("y2", "1");
    for (const [offset, color, opacity] of [
      ["0%", "#0077B6", "0.20"],
      ["60%", "#00B4D8", "0.14"],
      ["100%", "#CAF0F8", "0.02"],
    ]) {
      const st = document.createElementNS(SVG_NS, "stop");
      st.setAttribute("offset", offset);
      st.setAttribute("stop-color", color);
      st.setAttribute("stop-opacity", opacity);
      colGrad.appendChild(st);
    }
    defs.appendChild(colGrad);

    // Compute Y domain
    const maxVal = rawSeries.length
      ? isSpeed
        ? Math.max(60, Math.ceil(Math.max(...rawSeries) / 20) * 20)
        : Math.max(2.0, Math.ceil(Math.max(...rawSeries) * 2) / 2)
      : isSpeed
        ? 80
        : 2.0;
    const minVal = 0;

    const yFor = (val) => bottom - ((val - minVal) / (maxVal - minVal)) * plotH;

    // Horizontal guide lines & Y labels
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const val = minVal + ((maxVal - minVal) * i) / ticks;
      const y = yFor(val);
      add("line", { class: "chart-grid-line", x1: left, x2: right, y1: y.toFixed(1), y2: y.toFixed(1) });
      add(
        "text",
        { class: "chart-axis-text", x: left - 8, y: (y + 4).toFixed(1), "text-anchor": "end" },
        isSpeed ? `${Math.round(val)}` : val.toFixed(1)
      );
    }

    // 1.0 g resting gravity reference line in G-Force mode
    if (!isSpeed && maxVal >= 1.0) {
      const y1g = yFor(1.0);
      add("line", { class: "chart-base-line", x1: left, x2: right, y1: y1g.toFixed(1), y2: y1g.toFixed(1) });
    }

    // X-axis relative markers
    const xLabels = isSpeed ? ["-60s", "-45s", "-30s", "-15s", "Now"] : ["-90s", "-65s", "-40s", "-15s", "Now"];
    xLabels.forEach((lbl, idx) => {
      const x = left + (idx / (xLabels.length - 1)) * plotW;
      add("text", { class: "chart-axis-text", x: x.toFixed(1), y: H - 8, "text-anchor": "middle" }, lbl);
    });

    if (rawSeries.length === 0) {
      add(
        "text",
        { class: "chart-empty-text", x: (left + right) / 2, y: (top + bottom) / 2, "text-anchor": "middle" },
        "Waiting for live MQTT telemetry samples (run node sensor.js)..."
      );
      return;
    }

    const series = rawSeries.length === 1 ? [rawSeries[0], rawSeries[0]] : rawSeries;
    const pts = series.map((val, idx) => {
      const x = left + (idx / (series.length - 1)) * plotW;
      const clamped = Math.max(minVal, Math.min(maxVal, Number(val) || 0));
      return [x, yFor(clamped)];
    });

    const linePath = buildSmoothSvgPath(pts, top, bottom);
    const firstPt = pts[0];
    const lastPt = pts[pts.length - 1];
    const areaPath = `${linePath} L ${lastPt[0].toFixed(1)} ${bottom.toFixed(1)} L ${firstPt[0].toFixed(1)} ${bottom.toFixed(1)} Z`;

    // Area fill
    add("path", { d: areaPath, fill: "url(#lagoon-area-fill)" });

    // Reference-style vertical highlight column at the latest data point
    const colW = 26;
    const colX = Math.min(right - colW / 2, Math.max(left, lastPt[0] - colW / 2));
    add("rect", {
      x: colX.toFixed(1),
      y: top,
      width: colW,
      height: plotH,
      rx: 12,
      fill: "url(#lagoon-focus-col)",
    });

    add("line", {
      x1: lastPt[0].toFixed(1),
      x2: lastPt[0].toFixed(1),
      y1: top + 4,
      y2: bottom,
      stroke: "#00B4D8",
      "stroke-width": "1.3",
      "stroke-dasharray": "3 3",
    });

    // Smooth Lagoon trend stroke
    add("path", {
      d: linePath,
      fill: "none",
      stroke: "#0077B6",
      "stroke-width": "2.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });

    // Active point marker
    add("circle", {
      cx: lastPt[0].toFixed(1),
      cy: lastPt[1].toFixed(1),
      r: "8.5",
      fill: "rgba(0, 180, 216, 0.22)",
    });
    add("circle", {
      cx: lastPt[0].toFixed(1),
      cy: lastPt[1].toFixed(1),
      r: "4.8",
      fill: "#FFFFFF",
      stroke: "#0077B6",
      "stroke-width": "2.8",
    });
  }

  // ---------- Global Persistent Shell Renderers ----------
  function renderGlobalShell(s) {
    const mqttOk = Boolean(s.mqtt?.connected);
    const chain = s.chain || {};
    const chainOnline = chain.status === "online";
    const vin = s.vehicle?.vin || "SVK1234567890ABCD";

    // Sidebar Bottom Status Widget
    setData("#dot-mqtt", "state", mqttOk ? "online" : "offline");
    setText("#state-mqtt", mqttOk ? "Online" : "Offline");

    const evmDotState = chainOnline ? "online" : chain.status === "no-contract" || chain.status === "connecting" ? "warn" : "offline";
    const evmLabel = chainOnline
      ? "Online"
      : chain.status === "no-contract"
        ? "No Contract"
        : chain.status === "connecting"
          ? "Connecting"
          : "Offline";
    setData("#dot-evm", "state", evmDotState);
    setText("#state-evm", evmLabel);

    // Topbar Feed Pill
    const feed = s.feed || "offline";
    const feedMap = { live: "Live", waiting: "Waiting", stale: "Stale", offline: "Offline" };
    setData("#feed-pill", "feed", feed);
    setText("#feed-text", feedMap[feed] || "Waiting");

    // Topbar Block Height Pill (flash triggered centrally in trackRealtimeBlockchainChanges)
    const blockPill = $("#block-pill");
    setData(blockPill, "online", chainOnline);
    if (chainOnline && Number.isFinite(chain.block)) {
      setText("#block-text", `Block #${fmtNum(chain.block)}`);
    } else if (chain.status === "no-contract" && Number.isFinite(chain.block)) {
      setText("#block-text", `Block #${fmtNum(chain.block)} (No Contract)`);
    } else {
      setText("#block-text", "Block #--");
    }

    // VIN Chip
    setText("#header-vin", vin);
    const vinChip = $("#vin-chip");
    if (vinChip && vinChip.dataset.copy !== vin) vinChip.dataset.copy = vin;
    if (vinChip) {
      vinChip.classList.toggle("is-search-match", Boolean(searchQuery && matchesSearch(vin)));
    }

    // Danger Alert Bell & Sidebar Security Badge
    const dangerCount = (s.alerts || []).filter((a) => a.level === "danger").length;
    setHidden("#bell-badge", dangerCount === 0);
    setText("#bell-badge", dangerCount);
    setHidden("#nav-security-badge", dangerCount === 0);
    setText("#nav-security-badge", dangerCount);

    // Automatic System Diagnostic Banner
    const banner = $("#diagnostic-banner");
    if (!mqttOk) {
      setHidden(banner, false);
      setData(banner, "tone", "danger");
      setText("#diag-title", "MQTT Broker Offline");
      setText("#diag-detail", "Reconnecting to MQTT broker (broker.hivemq.com) to receive Quectel EG915U sensor packets.");
      setText("#diag-pill", "MQTT Offline");
    } else if (feed === "waiting" || feed === "stale" || feed === "offline") {
      setHidden(banner, false);
      setData(banner, "tone", "warning");
      setText(
        "#diag-title",
        feed === "waiting" ? "Waiting for Live Vehicle Sensor Stream" : "Vehicle Telemetry Stream Stale"
      );
      setText(
        "#diag-detail",
        `Run "node sensor.js" in a terminal to publish live GPS, TPMS, MPU6050, PN532 NFC, and odometer packets.${
          !chainOnline ? ' Also start "npx hardhat node" for on-chain anchoring.' : ""
        }`
      );
      setText("#diag-pill", feed === "waiting" ? "Feed Waiting" : "Feed Stale");
    } else if (!chainOnline) {
      setHidden(banner, false);
      setData(banner, "tone", "danger");
      setText(
        "#diag-title",
        chain.status === "no-contract" ? "SmartVehicleKey.sol Not Deployed" : "Hardhat EVM Node Offline"
      );
      setText(
        "#diag-detail",
        chain.error ||
          'Start "npx hardhat node", deploy with "npx hardhat run scripts/deploy.js --network localhost", and run "node processor.js".'
      );
      setText("#diag-pill", chain.status === "no-contract" ? "No Contract" : "EVM Offline");
    } else {
      setHidden(banner, true);
    }
  }

  // ---------- Live Blockchain Flash Tracker (Block + On-Chain Records) ----------
  function trackRealtimeBlockchainChanges(s) {
    const c = s.chain || {};
    const now = Date.now();

    if (Number.isFinite(c.block)) {
      if (isHydrated && prevBlock !== null && c.block > prevBlock) {
        triggerAnimClass($("#block-pill"), "flash-new");
        triggerAnimClass($("#ledger-kpi-block-card"), "flash-new");
        triggerAnimClass($("#diag-tile-block"), "flash-new");
      }
      prevBlock = c.block;
    }

    if (c.status === "online") {
      const accessIncreased =
        isHydrated && prevAccessCount !== null && Number.isFinite(c.accessCount) && c.accessCount > prevAccessCount;
      const odoIncreased =
        isHydrated && prevOdoCount !== null && Number.isFinite(c.odoCount) && c.odoCount > prevOdoCount;

      const recentAccess = Array.isArray(c.recentAccess) ? c.recentAccess : [];
      const recentOdo = Array.isArray(c.recentOdo) ? c.recentOdo : [];

      recentAccess.forEach((r, idx) => {
        if (!r?.hash) return;
        if (isHydrated && (!seenChainHashes.has(r.hash) || (accessIncreased && idx === 0))) {
          flashUntilByHash.set(r.hash, now + 1250);
        }
        seenChainHashes.add(r.hash);
      });

      recentOdo.forEach((r, idx) => {
        if (!r?.hash) return;
        if (isHydrated && (!seenChainHashes.has(r.hash) || (odoIncreased && idx === 0))) {
          flashUntilByHash.set(r.hash, now + 1250);
        }
        seenChainHashes.add(r.hash);
      });

      if (Number.isFinite(c.accessCount)) prevAccessCount = c.accessCount;
      if (Number.isFinite(c.odoCount)) prevOdoCount = c.odoCount;
    }
  }

  // ---------- Active-Page Search Match Counter ----------
  function renderSearchStatus(s) {
    const badge = $("#search-count");
    if (!badge) return;
    if (!searchQuery) {
      setHidden(badge, true);
      return;
    }

    const v = s.vehicle || {};
    const c = s.chain || {};
    const taps = Array.isArray(s.taps) ? s.taps : [];
    const odo = Array.isArray(s.odometer) ? s.odometer : [];
    const alerts = Array.isArray(s.alerts) ? s.alerts : [];
    const recentAccess = Array.isArray(c.recentAccess) ? c.recentAccess : [];
    const recentOdo = Array.isArray(c.recentOdo) ? c.recentOdo : [];
    let pageHits = 0;

    if (activeRoute === "cockpit") {
      if (matchesSearch(v.vin)) pageHits++;
      const lastTap = taps.length ? taps[taps.length - 1] : null;
      if (lastTap && matchesSearch(lastTap.uid, lastTap.state, lastTap.hash, lastTap.granted ? "granted" : "denied")) {
        pageHits++;
      }
      if (alerts.some((a) => matchesSearch(a.title, a.detail, a.level))) pageHits++;
      for (const r of recentAccess) {
        if (matchesSearch(`access #${r.index}`, r.uid, r.state, r.vin, r.hash, r.granted ? "granted" : "denied")) {
          pageHits++;
        }
      }
      for (const r of recentOdo) {
        if (matchesSearch(`odometer odo #${r.index}`, r.km, r.vin, r.hash, "anchored")) {
          pageHits++;
        }
      }
    } else if (activeRoute === "security") {
      if (v.lat !== null && v.lat !== undefined && v.lon !== null && v.lon !== undefined) {
        const coordStr = `${Number(v.lat).toFixed(6)}, ${Number(v.lon).toFixed(6)}`;
        if (matchesSearch(coordStr)) pageHits++;
      }
      for (const t of taps) {
        if (tapFilter === "granted" && !t.granted) continue;
        if (tapFilter === "denied" && t.granted) continue;
        if (matchesSearch(t.uid, t.state, formatVehicleState(t.state), t.hash, t.reason, t.granted ? "granted" : "denied")) {
          pageHits++;
        }
      }
      for (const a of alerts) {
        if (alertFilter === "critical" && a.level !== "danger") continue;
        if (matchesSearch(a.title, a.detail, a.level)) pageHits++;
      }
    } else if (activeRoute === "ledger") {
      for (const item of odo) {
        const meters = Number.isFinite(Number(item.km)) ? Math.round(Number(item.km) * 1000) : "";
        if (
          matchesSearch(
            item.km,
            meters,
            item.hash,
            item.reason,
            item.verified ? "chain verified" : "tamper rejected",
            item.anchored ? "on-chain anchored" : "pending"
          )
        ) {
          pageHits++;
        }
      }
      for (const r of recentAccess) {
        if (matchesSearch(`#${r.index}`, r.uid, r.vin, r.state, formatVehicleState(r.state), r.hash, r.granted ? "granted" : "denied")) {
          pageHits++;
        }
      }
      for (const r of recentOdo) {
        const meters = Number.isFinite(Number(r.km)) ? Math.round(Number(r.km) * 1000) : "";
        if (matchesSearch(`#${r.index}`, r.vin, r.km, meters, r.hash, "odometer")) {
          pageHits++;
        }
      }
      if (
        matchesSearch(
          c.address,
          c.chainId,
          c.block,
          "smart-vehicle-key-demo/vehicle-001/#",
          v.vin
        )
      ) {
        pageHits++;
      }
    }

    const pageName =
      activeRoute === "cockpit" ? "Cockpit" : activeRoute === "security" ? "Security" : "Ledger";
    setHidden(badge, false);
    setText(badge, `${pageHits} in ${pageName}`);
  }

  // ---------- Page 1 (#cockpit) Renderers ----------
  function renderHeroVehicleCard(s) {
    const v = s.vehicle || {};
    const hasGnss = v.lat !== null && v.lat !== undefined && v.lon !== null && v.lon !== undefined;

    setText(
      "#last-sync-time",
      s.mqtt?.lastMessageAt ? `Last packet: ${fmtClock(s.mqtt.lastMessageAt)}` : "Waiting for packets"
    );

    // 2x2 KPIs
    setText("#hero-speed", fmtNum(v.speed ?? 0, 1));
    setText("#hero-odometer", v.odometerKm === null || v.odometerKm === undefined ? "--" : fmtNum(v.odometerKm, 1));

    const mode = s.armed ? "ARMED" : v.towing ? "TOW" : v.ignition ? "DRIVE" : "PARK";
    setText("#hero-mode", mode);
    setData("#hero-mode", "mode", mode);

    if (hasGnss || v.satellites !== null) {
      const sats = v.satellites ?? 0;
      const hdg = Math.round(Number(v.heading ?? 0));
      setText("#hero-gnss", `${sats} Sats • ${hdg}°`);
    } else {
      setText("#hero-gnss", "-- Sats • --°");
    }

    // 4 Floating TPMS Wheel Chips
    const tires = v.tires || {};
    for (const pos of WHEELS) {
      const tire = tires[pos];
      const chip = $(`#tpms-${pos}`);
      if (!tire || !Number.isFinite(Number(tire.psi))) {
        setData(chip, "level", "none");
        setText(`#psi-${pos}`, "--");
      } else {
        setData(chip, "level", tire.level || "ok");
        setText(`#psi-${pos}`, Number(tire.psi).toFixed(1));
      }
    }
  }

  function renderQuickSecurityAndSensors(s) {
    const v = s.vehicle || {};
    const c = s.chain || {};
    const taps = s.taps || [];
    const alerts = s.alerts || [];
    const lastTap = taps.length ? taps[taps.length - 1] : null;

    // Track Pending -> On-Chain anchor transitions across taps & odometer
    let latestTapJustAnchored = false;
    for (const item of [...taps, ...(s.odometer || [])]) {
      if (!item?.hash) continue;
      const wasAnchored = prevAnchoredByHash.get(item.hash);
      const nowAnchored = Boolean(item.anchored);
      if (isHydrated && wasAnchored === false && nowAnchored === true && lastTap && item.hash === lastTap.hash) {
        latestTapJustAnchored = true;
      }
      prevAnchoredByHash.set(item.hash, nowAnchored);
    }

    // 1. Latest NFC Key Tap Summary
    const copyBtn = $("#cockpit-tap-copy");
    const anchorBadge = $("#cockpit-tap-anchor");
    const nfcPanel = $("#cockpit-nfc-panel");

    if (!lastTap) {
      setText("#cockpit-tap-uid", "No tap recorded yet");
      setBadge("#cockpit-tap-status", "Standby", "neutral");
      setText("#cockpit-tap-detail", "Waiting for parked PN532 NFC key authentication");
      setBadge(anchorBadge, "No Proof", "neutral");
      setHidden(copyBtn, true);
      nfcPanel?.classList.remove("is-search-match");
    } else {
      setText("#cockpit-tap-uid", lastTap.uid);
      if (!lastTap.verified) {
        setBadge("#cockpit-tap-status", "Tamper Rejected", "danger");
      } else if (lastTap.granted) {
        setBadge("#cockpit-tap-status", "Granted", "safe");
      } else {
        setBadge("#cockpit-tap-status", "Denied", "danger");
      }

      const detailParts = [fmtClock(lastTap.at), formatVehicleState(lastTap.state)];
      if (lastTap.reason) detailParts.push(lastTap.reason);
      setText("#cockpit-tap-detail", detailParts.join(" • "));

      setBadge(
        anchorBadge,
        lastTap.anchored ? "On-Chain" : "Pending",
        lastTap.anchored ? "safe" : "warn"
      );
      if (latestTapJustAnchored) triggerAnimClass(anchorBadge, "pulse-anchored");

      if (copyBtn) {
        setHidden(copyBtn, !lastTap.hash);
        if (lastTap.hash && copyBtn.dataset.copy !== lastTap.hash) {
          copyBtn.dataset.copy = lastTap.hash;
        }
      }

      nfcPanel?.classList.toggle(
        "is-search-match",
        Boolean(
          searchQuery &&
            matchesSearch(lastTap.uid, lastTap.state, lastTap.hash, lastTap.granted ? "granted" : "denied")
        )
      );
    }

    // 2. Security Guard Posture
    const guardPanel = $("#cockpit-guard-panel");
    const recentDanger = alerts.find((a) => a.level === "danger" && (s.now || Date.now()) - Date.parse(a.at) < 120000);
    const recentWarn = alerts.find((a) => a.level === "warn" && (s.now || Date.now()) - Date.parse(a.at) < 90000);

    if (v.towing) {
      setData(guardPanel, "tone", "danger");
      setText("#cockpit-guard-title", "Towing Alert Active");
      setBadge("#cockpit-guard-badge", "Danger", "danger");
      setText("#cockpit-guard-detail", `Moving ${fmtNum(v.speed, 1)} km/h with ignition OFF • Pitch ${fmtNum(v.pitch, 1)}°`);
    } else if (s.armed) {
      setData(guardPanel, "tone", "danger");
      setText("#cockpit-guard-title", "High-Sensitivity Guard Armed");
      setBadge("#cockpit-guard-badge", "Armed 30s", "danger");
      setText("#cockpit-guard-detail", "Unauthorized NFC tap detected • 0.2 g parked motion threshold active");
    } else if (recentDanger) {
      setData(guardPanel, "tone", "danger");
      setText("#cockpit-guard-title", recentDanger.title);
      setBadge("#cockpit-guard-badge", "Critical", "danger");
      setText("#cockpit-guard-detail", recentDanger.detail || "Inspect incident log in Location & Security");
    } else if (recentWarn) {
      setData(guardPanel, "tone", "warn");
      setText("#cockpit-guard-title", recentWarn.title);
      setBadge("#cockpit-guard-badge", "Warning", "warn");
      setText("#cockpit-guard-detail", recentWarn.detail || "Elevated sensor threshold observed");
    } else {
      setData(guardPanel, "tone", "safe");
      setText("#cockpit-guard-title", "All Systems Protected");
      setBadge("#cockpit-guard-badge", "Clear", "safe");
      setText("#cockpit-guard-detail", "Standard 0.4 g parked guard • No active tamper or towing alerts");
    }

    guardPanel?.classList.toggle(
      "is-search-match",
      Boolean(searchQuery && alerts.some((a) => matchesSearch(a.title, a.detail)))
    );

    // 3. Live Hardware Sensors (6 Subsystems)
    let onlineCount = 0;
    const feedLive = s.feed === "live";
    const hasGnss = v.lat !== null && v.lat !== undefined && v.lon !== null && v.lon !== undefined;

    // (1) GNSS/GPS
    if (hasGnss && feedLive) {
      onlineCount++;
      setData("#sub-gnss", "state", "ok");
      setText("#sub-val-gnss", `${v.satellites ?? 0} sats • ${Number(v.lat).toFixed(3)}, ${Number(v.lon).toFixed(3)}`);
    } else if (hasGnss) {
      setData("#sub-gnss", "state", "warn");
      setText("#sub-val-gnss", `Stale • ${Number(v.lat).toFixed(3)}, ${Number(v.lon).toFixed(3)}`);
    } else {
      setData("#sub-gnss", "state", "waiting");
      setText("#sub-val-gnss", "Waiting fix");
    }

    // (2) PN532 NFC
    if (lastTap) {
      onlineCount++;
      const okTap = lastTap.verified && lastTap.granted;
      setData("#sub-nfc", "state", okTap ? "ok" : "danger");
      setText("#sub-val-nfc", `${lastTap.uid} (${lastTap.granted ? "Granted" : "Denied"})`);
    } else if (feedLive) {
      onlineCount++;
      setData("#sub-nfc", "state", "ok");
      setText("#sub-val-nfc", "Ready • 0 taps");
    } else {
      setData("#sub-nfc", "state", "waiting");
      setText("#sub-val-nfc", "Standby");
    }

    // (3) MPU6050 IMU
    const accelG = Number(v.accelG ?? 1);
    const pitch = Number(v.pitch ?? 0);
    if (feedLive || (s.history?.g && s.history.g.length > 0)) {
      if (feedLive) onlineCount++;
      const imuTone = accelG >= 4 ? "danger" : accelG >= 2 ? "warn" : feedLive ? "ok" : "warn";
      setData("#sub-imu", "state", imuTone);
      setText("#sub-val-imu", `${accelG.toFixed(2)} g • Pitch ${pitch.toFixed(1)}°`);
    } else {
      setData("#sub-imu", "state", "waiting");
      setText("#sub-val-imu", "Waiting IMU");
    }

    // (4) TPMS CAN Bus
    const tireEntries = WHEELS.map((p) => [p, v.tires?.[p]]).filter(([, t]) => t && Number.isFinite(Number(t.psi)));
    if (tireEntries.length > 0) {
      if (feedLive) onlineCount++;
      const badTire = tireEntries.find(([, t]) => t.level === "critical" || t.level === "low");
      if (badTire) {
        setData("#sub-tpms", "state", "danger");
        setText("#sub-val-tpms", `${badTire[0]} ${Number(badTire[1].psi).toFixed(1)} psi (${badTire[1].level.toUpperCase()})`);
      } else {
        const avgPsi = tireEntries.reduce((acc, [, t]) => acc + Number(t.psi), 0) / tireEntries.length;
        setData("#sub-tpms", "state", feedLive ? "ok" : "warn");
        setText("#sub-val-tpms", `${tireEntries.length}/4 OK • ~${avgPsi.toFixed(1)} psi`);
      }
    } else {
      setData("#sub-tpms", "state", "waiting");
      setText("#sub-val-tpms", "Waiting CAN");
    }

    // (5) MQTT TLS
    if (s.mqtt?.connected) {
      onlineCount++;
      setData("#sub-mqtt", "state", feedLive ? "ok" : "warn");
      setText("#sub-val-mqtt", feedLive ? "Connected • Live" : `Connected • ${s.feed}`);
    } else {
      setData("#sub-mqtt", "state", "offline");
      setText("#sub-val-mqtt", "Disconnected");
    }

    // (6) EVM Contract
    if (c.status === "online") {
      onlineCount++;
      const chainsOk = c.accessValid !== false && c.odoValid !== false;
      setData("#sub-evm", "state", chainsOk ? "ok" : "danger");
      setText("#sub-val-evm", `Online • Block #${fmtNum(c.block)}`);
    } else if (c.status === "no-contract") {
      setData("#sub-evm", "state", "warn");
      setText("#sub-val-evm", "No Contract Deployed");
    } else if (c.status === "connecting") {
      setData("#sub-evm", "state", "warn");
      setText("#sub-val-evm", "Connecting...");
    } else {
      setData("#sub-evm", "state", "offline");
      setText("#sub-val-evm", "Node Offline");
    }

    const summaryTone = onlineCount === 6 ? "safe" : onlineCount >= 3 ? "lagoon" : "warn";
    setBadge("#sensors-summary-badge", `${onlineCount}/6 Active`, summaryTone);
  }

  function renderRecentOnChainActivity(s) {
    const c = s.chain || {};
    const online = c.status === "online";
    const now = Date.now();

    // Integrity badges
    if (!online) {
      setBadge("#cockpit-access-chain", "Access Chain: Offline", "neutral");
      setBadge("#cockpit-odo-chain", "Odometer Chain: Offline", "neutral");
    } else {
      setBadge(
        "#cockpit-access-chain",
        c.accessValid ? `Access Chain: Valid (${c.accessCount ?? 0})` : `Access Chain: Broken #${c.accessBrokenAt}`,
        c.accessValid ? "safe" : "danger"
      );
      setBadge(
        "#cockpit-odo-chain",
        c.odoValid ? `Odometer Chain: Valid (${c.odoCount ?? 0})` : `Odometer Chain: Broken #${c.odoBrokenAt}`,
        c.odoValid ? "safe" : "danger"
      );
    }

    if (!online) {
      const msg =
        c.status === "no-contract"
          ? 'SmartVehicleKey.sol is not deployed on localhost:8545. Run "npx hardhat run scripts/deploy.js --network localhost".'
          : 'EVM ledger offline. Start "npx hardhat node" and "node processor.js" to anchor SHA-256 proofs on-chain.';
      setHtml("#cockpit-recent-tbody", `<tr><td colspan="5" class="table-empty-cell">${esc(msg)}</td></tr>`);
      return;
    }

    // Merge recentAccess and recentOdo, track new hashes for flash animation, and show latest 4
    const accessRows = (c.recentAccess || []).map((r) => ({
      kind: "access",
      index: r.index,
      blockTime: Number(r.blockTime) || 0,
      summary: `Key ${r.uid} • ${formatVehicleState(r.state)}`,
      statusText: r.granted ? "Granted" : "Denied",
      statusTone: r.granted ? "safe" : "danger",
      hash: r.hash,
      searchText: `access #${r.index} ${r.uid} ${r.state} ${r.vin} ${r.hash} ${r.granted ? "granted" : "denied"}`,
    }));

    const odoRows = (c.recentOdo || []).map((r) => ({
      kind: "odo",
      index: r.index,
      blockTime: Number(r.blockTime) || 0,
      summary: `${fmtNum(r.km, 3)} km • VIN ${r.vin || "SVK"}`,
      statusText: "Anchored",
      statusTone: "lagoon",
      hash: r.hash,
      searchText: `odometer odo #${r.index} ${r.km} ${r.vin} ${r.hash} anchored`,
    }));

    const combined = [...accessRows, ...odoRows].sort((a, b) => {
      if (b.blockTime !== a.blockTime) return b.blockTime - a.blockTime;
      return b.index - a.index;
    });

    const filtered = searchQuery
      ? combined.filter((item) => item.searchText.toLowerCase().includes(searchQuery))
      : combined;

    const topFour = filtered.slice(0, 4);

    if (topFour.length === 0) {
      const emptyMsg = searchQuery
        ? `No on-chain records match "${searchQuery}".`
        : 'Smart contract connected (0 anchored records). Run "node sensor.js" and "node processor.js" to write proofs.';
      setHtml("#cockpit-recent-tbody", `<tr><td colspan="5" class="table-empty-cell">${esc(emptyMsg)}</td></tr>`);
      return;
    }

    const rowsHtml = topFour
      .map((item) => {
        const isFlashing = (flashUntilByHash.get(item.hash) || 0) > now;
        const typeLabel = item.kind === "access" ? `Access #${item.index}` : `Odo #${item.index}`;
        return `<tr class="${isFlashing ? "flash-new" : ""}">
          <td><span class="record-type-chip tabular">${esc(typeLabel)}</span></td>
          <td class="tabular">${esc(fmtClock(item.blockTime))}</td>
          <td>${esc(item.summary)}</td>
          <td><span class="status-badge" data-tone="${esc(item.statusTone)}">${esc(item.statusText)}</span></td>
          <td>
            <span class="hash-cell">
              <code class="hash-code">${esc(shortHash(item.hash))}</code>
              <button type="button" class="mini-copy-btn" data-copy="${esc(item.hash)}" aria-label="Copy SHA-256 hash">Copy</button>
            </span>
          </td>
        </tr>`;
      })
      .join("");

    setHtml("#cockpit-recent-tbody", rowsHtml);
  }

  // ---------- Page 2 (#security) Filter Controls & Renderers ----------
  for (const btn of $$("[data-tap-filter]")) {
    btn.addEventListener("click", () => {
      tapFilter = btn.dataset.tapFilter || "all";
      for (const tab of $$("[data-tap-filter]")) {
        const active = tab === btn;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", String(active));
      }
      if (latestState) renderSecurityNfcFeed(latestState);
    });
  }

  for (const btn of $$("[data-alert-filter]")) {
    btn.addEventListener("click", () => {
      alertFilter = btn.dataset.alertFilter === "critical" ? "critical" : "all";
      for (const tab of $$("[data-alert-filter]")) {
        const active = tab === btn;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", String(active));
      }
      if (latestState) renderSecurityAlerts(latestState);
    });
  }

  function compassCardinal(deg) {
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const norm = ((Number(deg) % 360) + 360) % 360;
    return dirs[Math.round(norm / 45) % 8];
  }

  function chooseNiceScaleMeters(metersPerPx, targetPx = 64) {
    const raw = Math.max(10, metersPerPx * targetPx);
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    let best = steps[0];
    for (const s of steps) {
      best = s;
      if (s >= raw * 0.75) break;
    }
    const barPx = Math.max(38, Math.min(96, Math.round(best / metersPerPx)));
    const label = best >= 1000 ? `${best / 1000} km` : `${best} m`;
    return { label, barPx };
  }

  function renderSecurityGpsMap(s) {
    const v = s.vehicle || {};
    const rawTrack = Array.isArray(s.history?.track) ? s.history.track : [];
    const hasLatLon =
      v.lat !== null &&
      v.lat !== undefined &&
      v.lon !== null &&
      v.lon !== undefined &&
      Number.isFinite(Number(v.lat)) &&
      Number.isFinite(Number(v.lon));

    const validTrack = rawTrack.filter(
      (pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))
    );
    const points =
      validTrack.length > 0
        ? validTrack.map((pt) => [Number(pt[0]), Number(pt[1])])
        : hasLatLon
          ? [[Number(v.lat), Number(v.lon)]]
          : [];

    const hasFix = points.length > 0;
    const curLat = hasLatLon ? Number(v.lat) : hasFix ? points[points.length - 1][0] : null;
    const curLon = hasLatLon ? Number(v.lon) : hasFix ? points[points.length - 1][1] : null;
    const heading = Number.isFinite(Number(v.heading)) ? Number(v.heading) : 0;
    const sats = v.satellites;

    setText("#sec-last-sync", `Track: ${points.length} ${points.length === 1 ? "pt" : "pts"}`);

    // Header badge & floating HUD
    if (v.towing) {
      setBadge("#sec-gps-fix-badge", "Towing Alert", "danger");
    } else if (hasFix && s.feed === "live") {
      setBadge("#sec-gps-fix-badge", `${sats ?? 0} Sats • 3D Fix`, "safe");
    } else if (hasFix) {
      setBadge("#sec-gps-fix-badge", "Last Known Fix", "warn");
    } else {
      setBadge("#sec-gps-fix-badge", "Waiting Fix", "neutral");
    }

    setText("#sec-gps-sats", sats !== null && sats !== undefined ? `${sats} Sats` : "-- Sats");
    setText("#sec-gps-heading", hasFix ? `${Math.round(heading)}° ${compassCardinal(heading)}` : "--°");
    setText("#sec-gps-speed", `${fmtNum(v.speed ?? 0, 1)} km/h`);

    // Coordinates footer, Copy Coords & Google Maps link
    const copyBtn = $("#sec-copy-coords");
    const gmapsLink = $("#sec-gmaps-link");
    const coordsEl = $("#sec-gps-coords");

    if (hasFix && curLat !== null && curLon !== null) {
      const latFixed = curLat.toFixed(6);
      const lonFixed = curLon.toFixed(6);
      const coordStr = `${latFixed}, ${lonFixed}`;
      setText(coordsEl, `${latFixed}°, ${lonFixed}°`);

      if (copyBtn) {
        copyBtn.disabled = false;
        if (copyBtn.dataset.copy !== coordStr) copyBtn.dataset.copy = coordStr;
      }

      if (gmapsLink) {
        const nextHref = `https://www.google.com/maps?q=${encodeURIComponent(coordStr)}`;
        if (gmapsLink.getAttribute("href") !== nextHref) gmapsLink.setAttribute("href", nextHref);
        gmapsLink.classList.remove("is-disabled");
        gmapsLink.setAttribute("aria-disabled", "false");
      }

      coordsEl?.classList.toggle("is-search-match", Boolean(searchQuery && matchesSearch(coordStr)));
    } else {
      setText(coordsEl, "Waiting for GNSS fix...");
      if (copyBtn) {
        copyBtn.disabled = true;
        delete copyBtn.dataset.copy;
      }
      if (gmapsLink) {
        gmapsLink.classList.add("is-disabled");
        gmapsLink.setAttribute("aria-disabled", "true");
      }
      coordsEl?.classList.remove("is-search-match");
    }

    // Route SVG Canvas
    const svg = $("#sec-route-svg");
    if (!svg) return;

    const lastTwo = points.slice(-2).map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join("|");
    const firstPtSig = points.length ? `${points[0][0].toFixed(6)},${points[0][1].toFixed(6)}` : "";
    const sig = `${points.length}|${firstPtSig}|${lastTwo}|${Math.round(heading)}|${Boolean(v.towing)}|${s.feed}`;
    if (svg._mapSig === sig) return;
    svg._mapSig = sig;

    svg.replaceChildren();

    const W = 640;
    const H = 340;
    const padX = 58;
    const padY = 52;
    const innerW = W - padX * 2;
    const innerH = H - padY * 2;

    const add = (tag, attrs = {}, text, parent = svg) => {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, String(val));
      if (text !== undefined) el.textContent = text;
      parent.appendChild(el);
      return el;
    };

    const defs = add("defs");
    const trailGrad = add(
      "linearGradient",
      { id: "sec-lagoon-trail", x1: "0%", y1: "100%", x2: "100%", y2: "0%" },
      undefined,
      defs
    );
    for (const [offset, color, opacity] of [
      ["0%", "#9AD4E6", "0.55"],
      ["42%", "#00B4D8", "0.88"],
      ["78%", "#0077B6", "0.96"],
      ["100%", "#03045E", "1"],
    ]) {
      add("stop", { offset, "stop-color": color, "stop-opacity": opacity }, undefined, trailGrad);
    }

    const coneGrad = add(
      "radialGradient",
      { id: "sec-heading-cone", cx: "50%", cy: "85%", r: "80%" },
      undefined,
      defs
    );
    add("stop", { offset: "0%", "stop-color": v.towing ? "#C1121F" : "#00B4D8", "stop-opacity": "0.34" }, undefined, coneGrad);
    add("stop", { offset: "100%", "stop-color": v.towing ? "#C1121F" : "#00B4D8", "stop-opacity": "0" }, undefined, coneGrad);

    // Subtle cartographic contour rings & meridian crosshairs (clean, airy, no heavy grid)
    add("circle", {
      cx: (W / 2).toFixed(1),
      cy: (H / 2).toFixed(1),
      r: "118",
      fill: "none",
      stroke: "#D5ECF5",
      "stroke-width": "1",
      "stroke-dasharray": "4 6",
    });
    add("circle", {
      cx: (W / 2).toFixed(1),
      cy: (H / 2).toFixed(1),
      r: "62",
      fill: "none",
      stroke: "#DCEFF7",
      "stroke-width": "1",
    });
    add("line", {
      x1: "36",
      y1: (H / 2).toFixed(1),
      x2: String(W - 36),
      y2: (H / 2).toFixed(1),
      stroke: "#E1F1F7",
      "stroke-width": "1",
    });
    add("line", {
      x1: (W / 2).toFixed(1),
      y1: "28",
      x2: (W / 2).toFixed(1),
      y2: String(H - 28),
      stroke: "#E1F1F7",
      "stroke-width": "1",
    });

    // North Compass Rose Indicator (Bottom Right)
    const rose = add("g", { transform: `translate(${W - 36}, ${H - 34})` });
    add("circle", { cx: "0", cy: "0", r: "17", fill: "rgba(255,255,255,0.88)", stroke: "#9AD4E6", "stroke-width": "1" }, undefined, rose);
    add("path", { d: "M 0 -11 L 4 -1 L 0 -3.5 L -4 -1 Z", fill: "#0077B6" }, undefined, rose);
    add("text", { x: "0", y: "10", "text-anchor": "middle", fill: "#03045E", "font-size": "9.5", "font-weight": "800" }, "N", rose);

    if (!hasFix) {
      setText("#sec-map-scale-label", "100 m");
      const scaleBarEl = $(".gps-scale-bar");
      if (scaleBarEl) scaleBarEl.style.width = "64px";

      add(
        "text",
        {
          x: W / 2,
          y: H / 2 - 4,
          "text-anchor": "middle",
          fill: "#03045E",
          "font-size": "13.5",
          "font-weight": "700",
        },
        "Awaiting Live GNSS Coordinates"
      );
      add(
        "text",
        {
          x: W / 2,
          y: H / 2 + 16,
          "text-anchor": "middle",
          fill: "#5C728A",
          "font-size": "12",
          "font-weight": "500",
        },
        'Start "node sensor.js" to stream real-time route trail & heading'
      );
      return;
    }

    // Project WGS84 lat/lon to local meters around bounding-box center
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const [la, lo] of points) {
      if (la < minLat) minLat = la;
      if (la > maxLat) maxLat = la;
      if (lo < minLon) minLon = lo;
      if (lo > maxLon) maxLon = lo;
    }

    const midLat = (minLat + maxLat) / 2;
    const midLon = (minLon + maxLon) / 2;
    const mPerDegLat = 110540;
    const mPerDegLon = 111320 * Math.max(0.2, Math.cos((midLat * Math.PI) / 180));

    const spanX = Math.max(140, (maxLon - minLon) * mPerDegLon);
    const spanY = Math.max(90, (maxLat - minLat) * mPerDegLat);
    const pxPerMeter = Math.min(innerW / spanX, innerH / spanY);
    const metersPerPx = 1 / pxPerMeter;

    // Update dynamic cartographic scale bar
    const scaleInfo = chooseNiceScaleMeters(metersPerPx, 64);
    setText("#sec-map-scale-label", scaleInfo.label);
    const scaleBarEl = $(".gps-scale-bar");
    if (scaleBarEl) scaleBarEl.style.width = `${scaleInfo.barPx}px`;

    const projected = points.map(([la, lo]) => {
      const dx = (lo - midLon) * mPerDegLon;
      const dy = (la - midLat) * mPerDegLat;
      return [W / 2 + dx * pxPerMeter, H / 2 - dy * pxPerMeter];
    });

    // Draw trail glow + Lagoon gradient polyline
    if (projected.length > 1) {
      const trailPath = buildSmoothSvgPath(projected, 16, H - 16);
      add("path", {
        d: trailPath,
        fill: "none",
        stroke: "rgba(0, 180, 216, 0.22)",
        "stroke-width": "9",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      add("path", {
        d: trailPath,
        fill: "none",
        stroke: "url(#sec-lagoon-trail)",
        "stroke-width": "3.6",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });

      // Sampled breadcrumb waypoints along trail
      const step = Math.max(1, Math.floor(projected.length / 8));
      for (let i = step; i < projected.length - 1; i += step) {
        add("circle", {
          cx: projected[i][0].toFixed(1),
          cy: projected[i][1].toFixed(1),
          r: "2.6",
          fill: "#FFFFFF",
          stroke: "#0077B6",
          "stroke-width": "1.6",
        });
      }

      // Origin start marker
      const [sx, sy] = projected[0];
      add("circle", {
        cx: sx.toFixed(1),
        cy: sy.toFixed(1),
        r: "5.5",
        fill: "#CAF0F8",
        stroke: "#0077B6",
        "stroke-width": "2.2",
      });
    }

    // Current vehicle position + heading directional cone & navigation arrow
    const [vx, vy] = projected[projected.length - 1];
    const markerColor = v.towing ? "#C1121F" : "#03045E";
    const ringColor = v.towing ? "rgba(193, 18, 31, 0.18)" : "rgba(0, 180, 216, 0.20)";

    const markerGroup = add("g", {
      transform: `translate(${vx.toFixed(1)}, ${vy.toFixed(1)}) rotate(${heading.toFixed(1)})`,
    });

    // Heading field-of-view cone (pointing North at 0 deg)
    add("path", { d: "M 0 0 L -20 -46 A 48 48 0 0 1 20 -46 Z", fill: "url(#sec-heading-cone)" }, undefined, markerGroup);
    add("circle", { cx: "0", cy: "0", r: "16", fill: ringColor }, undefined, markerGroup);
    add(
      "circle",
      { cx: "0", cy: "0", r: "10.5", fill: "#FFFFFF", stroke: v.towing ? "#C1121F" : "#0077B6", "stroke-width": "2.4" },
      undefined,
      markerGroup
    );
    // Crisp directional vehicle arrow inside puck
    add(
      "path",
      {
        d: "M 0 -6.8 L 5.2 4.8 L 0 2.2 L -5.2 4.8 Z",
        fill: markerColor,
      },
      undefined,
      markerGroup
    );
  }

  function renderSecurityImuMonitor(s) {
    const v = s.vehicle || {};
    const accel = v.accel || { x: 0, y: 0, z: 1 };
    const accelG = Number.isFinite(Number(v.accelG)) ? Number(v.accelG) : 1.0;
    const pitch = Number.isFinite(Number(v.pitch)) ? Number(v.pitch) : 0.0;
    const armed = Boolean(s.armed);
    const parkedLimit = armed ? 0.2 : 0.4;

    setText("#sec-imu-g", fmtNum(accelG, 2));
    setText(
      "#sec-imu-axes",
      `X ${fmtNum(accel.x ?? 0, 2)} • Y ${fmtNum(accel.y ?? 0, 2)} • Z ${fmtNum(accel.z ?? 1, 2)} g`
    );

    const pitchPrefix = pitch > 0.04 ? "+" : "";
    setText("#sec-imu-pitch", `${pitchPrefix}${fmtNum(pitch, 1)}°`);

    if (v.towing) {
      setText("#sec-imu-tow-hint", `TOWING • ${fmtNum(v.speed, 1)} km/h with ignition off`);
    } else if (Math.abs(pitch) > 10) {
      setText("#sec-imu-tow-hint", "Tilt exceeds 10° towing threshold");
    } else {
      setText("#sec-imu-tow-hint", "Tow tilt threshold > 10°");
    }

    // Condition Badge: Steady | Vibration | Shock | Crash
    let condText = "Steady";
    let condTone = "safe";
    if (accelG >= 4.0) {
      condText = "Crash";
      condTone = "danger";
    } else if (accelG >= 2.0) {
      condText = "Shock";
      condTone = "warn";
    } else if (Math.abs(accelG - 1.0) > parkedLimit) {
      condText = "Vibration";
      condTone = "warn";
    }
    setBadge("#sec-imu-status", condText, condTone);

    // Capsule Meter (0.0 g -> 4.0 g crash)
    const pct = Math.max(2, Math.min(100, (accelG / 4.0) * 100));
    const fillEl = $("#sec-imu-meter-fill");
    const capsuleEl = $("#sec-imu-capsule");
    if (fillEl) {
      const nextWidth = `${pct.toFixed(1)}%`;
      if (fillEl.style.width !== nextWidth) fillEl.style.width = nextWidth;
    }
    if (capsuleEl) {
      setData(capsuleEl, "tone", condTone);
      const valStr = accelG.toFixed(2);
      if (capsuleEl.getAttribute("aria-valuenow") !== valStr) {
        capsuleEl.setAttribute("aria-valuenow", valStr);
      }
    }

    // Sensitivity Mode (Standard 0.4 g vs Armed 0.2 g)
    const sensBox = $("#sec-imu-sens-box");
    setData(sensBox, "armed", armed);
    if (armed) {
      const remSec = Math.max(1, Math.ceil(((v.armedUntil || 0) - (s.now || Date.now())) / 1000));
      setText("#sec-imu-sens-title", `Armed 0.2 g • High-Sensitivity (${remSec}s)`);
      setText("#sec-imu-sens-desc", "Unauthorized NFC tap • ±0.2 g parked vibration alarm active");
      setBadge("#sec-imu-sens-badge", "Armed 0.2 g", "danger");
      setBadge("#sec-guard-posture-pill", `Guard: Armed 0.2 g (${remSec}s)`, "danger");
    } else {
      setText("#sec-imu-sens-title", "Standard Guard • 0.4 g Sensitivity");
      setText("#sec-imu-sens-desc", "Normal parked tamper threshold (±0.4 g from 1.0 g baseline)");
      setBadge("#sec-imu-sens-badge", "Standard 0.4 g", "lagoon");
      if (v.towing) {
        setBadge("#sec-guard-posture-pill", "Guard: Towing Suspected", "danger");
      } else {
        setBadge("#sec-guard-posture-pill", "Guard: Standard 0.4 g", "safe");
      }
    }

    // 90-Second Sparkline
    const rawG = (s.history?.g || []).slice(-90);
    const peakVal = rawG.length ? Math.max(...rawG.map((n) => Number(n) || 0)) : accelG;
    setText("#sec-imu-peak", `Peak: ${fmtNum(peakVal, 2)} g`);

    const svg = $("#sec-imu-sparkline");
    if (!svg) return;

    const sig = `${s.feed}|${armed}|${rawG.map((n) => Number(n).toFixed(2)).join(",")}`;
    if (svg._sparkSig === sig) return;
    svg._sparkSig = sig;

    svg.replaceChildren();

    const W = 460;
    const H = 104;
    const left = 32;
    const right = W - 12;
    const top = 12;
    const bottom = H - 20;
    const plotW = right - left;
    const plotH = bottom - top;

    const add = (tag, attrs = {}, text) => {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, String(val));
      if (text !== undefined) el.textContent = text;
      svg.appendChild(el);
      return el;
    };

    const defs = add("defs");
    const grad = document.createElementNS(SVG_NS, "linearGradient");
    grad.setAttribute("id", "sec-imu-spark-fill");
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "0");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "1");
    for (const [offset, color, opacity] of [
      ["0%", "#00B4D8", "0.32"],
      ["100%", "#CAF0F8", "0.02"],
    ]) {
      const st = document.createElementNS(SVG_NS, "stop");
      st.setAttribute("offset", offset);
      st.setAttribute("stop-color", color);
      st.setAttribute("stop-opacity", opacity);
      grad.appendChild(st);
    }
    defs.appendChild(grad);

    const maxVal = rawG.length ? Math.max(2.0, Math.min(5.0, Math.ceil(Math.max(...rawG, 2.0) * 2) / 2)) : 2.0;
    const minVal = 0;
    const yFor = (val) => bottom - ((val - minVal) / (maxVal - minVal)) * plotH;

    // Reference lines: 0, 1.0 g rest, and maxVal
    for (const ref of [0, 1.0, maxVal]) {
      const y = yFor(ref);
      add("line", {
        class: ref === 1.0 ? "chart-base-line" : "chart-grid-line",
        x1: left,
        x2: right,
        y1: y.toFixed(1),
        y2: y.toFixed(1),
      });
      add(
        "text",
        { class: "chart-axis-text", x: left - 6, y: (y + 3.5).toFixed(1), "text-anchor": "end" },
        ref.toFixed(1)
      );
    }

    // X-axis 90s labels
    [
      [left, "-90s"],
      [left + plotW / 2, "-45s"],
      [right, "Now"],
    ].forEach(([x, lbl]) => {
      add("text", { class: "chart-axis-text", x: Number(x).toFixed(1), y: H - 4, "text-anchor": "middle" }, String(lbl));
    });

    if (rawG.length === 0) {
      add(
        "text",
        { class: "chart-empty-text", x: (left + right) / 2, y: (top + bottom) / 2 + 3, "text-anchor": "middle" },
        "Waiting for 1 Hz MPU6050 IMU stream..."
      );
      return;
    }

    const series = rawG.length === 1 ? [rawG[0], rawG[0]] : rawG;
    const pts = series.map((val, idx) => {
      const x = left + (idx / (series.length - 1)) * plotW;
      const clamped = Math.max(minVal, Math.min(maxVal, Number(val) || 0));
      return [x, yFor(clamped)];
    });

    const linePath = buildSmoothSvgPath(pts, top, bottom);
    const lastPt = pts[pts.length - 1];
    const areaPath = `${linePath} L ${lastPt[0].toFixed(1)} ${bottom.toFixed(1)} L ${pts[0][0].toFixed(1)} ${bottom.toFixed(1)} Z`;

    add("path", { d: areaPath, fill: "url(#sec-imu-spark-fill)" });
    add("path", {
      d: linePath,
      fill: "none",
      stroke: "#0077B6",
      "stroke-width": "2.3",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });

    const dotStroke = condTone === "danger" ? "#C1121F" : condTone === "warn" ? "#D97706" : "#0077B6";
    add("circle", {
      cx: lastPt[0].toFixed(1),
      cy: lastPt[1].toFixed(1),
      r: "4.2",
      fill: "#FFFFFF",
      stroke: dotStroke,
      "stroke-width": "2.4",
    });
  }

  function renderSecurityNfcFeed(s) {
    const taps = Array.isArray(s.taps) ? s.taps : [];
    const now = Date.now();

    // Update filter tab counts
    const grantedCount = taps.filter((t) => t.granted).length;
    const deniedCount = taps.length - grantedCount;
    setText("#tap-count-all", taps.length);
    setText("#tap-count-granted", grantedCount);
    setText("#tap-count-denied", deniedCount);

    // Track newly seen taps & Pending -> On-Chain anchor transitions
    for (const tap of taps) {
      const key = tap.hash || `${tap.at}|${tap.uid}`;
      if (isHydrated && !secSeenTapKeys.has(key)) {
        secTapFlashUntil.set(key, now + 1250);
      }
      secSeenTapKeys.add(key);

      if (tap.hash) {
        const wasAnchored = secPrevAnchoredByHash.get(tap.hash);
        const nowAnchored = Boolean(tap.anchored);
        if (isHydrated && wasAnchored === false && nowAnchored === true) {
          secAnchorPulseUntil.set(tap.hash, now + 950);
        }
        secPrevAnchoredByHash.set(tap.hash, nowAnchored);
      }
    }

    // 1. Latest Tap Spotlight + 3-Step Progress Stepper
    const lastTap = taps.length > 0 ? taps[taps.length - 1] : null;
    const spotlight = $("#sec-nfc-spotlight");
    const hashBox = $("#sec-spot-hash-box");
    const copyBtn = $("#sec-spot-copy");

    const step1 = $("#sec-step-detected");
    const step2 = $("#sec-step-verified");
    const step3 = $("#sec-step-anchored");

    if (!lastTap) {
      setData(spotlight, "tone", "neutral");
      setText("#sec-spot-uid", "Waiting for PN532 key tap...");
      setBadge("#sec-spot-auth", "Standby", "neutral");
      setText("#sec-spot-meta", "Tap an NFC card or run node sensor.js");
      setHidden(hashBox, true);

      setData(step1, "step", "idle");
      setText($(".nfc-step-node", step1), "1");
      setText("#sec-step-detected-sub", "Awaiting PN532 reader event");

      setData(step2, "step", "idle");
      setText($(".nfc-step-node", step2), "2");
      setText("#sec-step-verified-sub", "Chained payload hash check");

      setData(step3, "step", "idle");
      setText($(".nfc-step-node", step3), "3");
      setText("#sec-step-anchored-sub", "SmartVehicleKey.sol proof");
    } else {
      const isDanger = !lastTap.verified || !lastTap.granted;
      setData(spotlight, "tone", isDanger ? "danger" : "safe");
      setText("#sec-spot-uid", lastTap.uid);

      if (!lastTap.verified) {
        setBadge("#sec-spot-auth", "Tamper Rejected", "danger");
      } else if (lastTap.granted) {
        setBadge("#sec-spot-auth", "Access Granted", "safe");
      } else {
        setBadge("#sec-spot-auth", "Access Denied", "danger");
      }

      const metaParts = [fmtClock(lastTap.at), formatVehicleState(lastTap.state)];
      if (lastTap.reason) metaParts.push(lastTap.reason);
      setText("#sec-spot-meta", metaParts.join(" • "));

      if (lastTap.hash) {
        setHidden(hashBox, false);
        setText("#sec-spot-hash", shortHash(lastTap.hash));
        if (copyBtn && copyBtn.dataset.copy !== lastTap.hash) {
          copyBtn.dataset.copy = lastTap.hash;
        }
      } else {
        setHidden(hashBox, true);
      }

      // Step 1: Tap Detected
      setData(step1, "step", "done");
      setText($(".nfc-step-node", step1), "✓");
      setText("#sec-step-detected-sub", `${lastTap.uid} • ${fmtClock(lastTap.at)}`);

      // Step 2: SHA-256 Verified
      if (lastTap.verified) {
        setData(step2, "step", "done");
        setText($(".nfc-step-node", step2), "✓");
        setText("#sec-step-verified-sub", `Chain hash valid (${shortHash(lastTap.hash)})`);
      } else {
        setData(step2, "step", "error");
        setText($(".nfc-step-node", step2), "!");
        setText("#sec-step-verified-sub", lastTap.reason || "Hash mismatch rejected");
      }

      // Step 3: Anchored On-Chain
      if (!lastTap.verified) {
        setData(step3, "step", "error");
        setText($(".nfc-step-node", step3), "✕");
        setText("#sec-step-anchored-sub", "Blocked before on-chain write");
      } else if (lastTap.anchored) {
        setData(step3, "step", "done");
        setText($(".nfc-step-node", step3), "✓");
        setText("#sec-step-anchored-sub", "Anchored in SmartVehicleKey.sol");
      } else {
        setData(step3, "step", "pending");
        setText($(".nfc-step-node", step3), "3");
        setText("#sec-step-anchored-sub", "Pending processor.js anchor...");
      }
    }

    // 2. Tap History List (Newest First + Filter: All | Granted | Denied + Global Search)
    const ordered = [...taps].reverse();
    const filtered = ordered.filter((t) => {
      if (tapFilter === "granted" && !t.granted) return false;
      if (tapFilter === "denied" && t.granted) return false;
      if (searchQuery && !matchesSearch(t.uid, t.state, t.hash, t.reason, t.granted ? "granted" : "denied")) {
        return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      const emptyMsg =
        taps.length === 0
          ? "No NFC key taps recorded yet. Tap an NFC card or run node sensor.js."
          : searchQuery
            ? `No NFC key taps match "${searchQuery}" under the "${tapFilter}" filter.`
            : `No ${tapFilter} NFC key taps recorded in this session.`;
      setHtml("#sec-taps-list", `<div class="empty-feed-state">${esc(emptyMsg)}</div>`);
      return;
    }

    const listHtml = filtered
      .map((t) => {
        const key = t.hash || `${t.at}|${t.uid}`;
        const flashing = (secTapFlashUntil.get(key) || 0) > now;
        const pulsingAnchor = t.hash && (secAnchorPulseUntil.get(t.hash) || 0) > now;
        const searchHit =
          searchQuery && matchesSearch(t.uid, t.state, t.hash, t.reason, t.granted ? "granted" : "denied");

        const authLabel = t.granted ? "Granted" : "Denied";
        const authTone = t.granted ? "safe" : "danger";
        const verifyLabel = t.verified ? "SHA-256 Verified" : "Tamper Rejected";
        const verifyTone = t.verified ? "lagoon" : "danger";
        const anchorLabel = !t.verified ? "Unanchored" : t.anchored ? "On-Chain" : "Pending";
        const anchorTone = !t.verified ? "danger" : t.anchored ? "safe" : "warn";

        return `<div class="nfc-tap-row${flashing ? " flash-new" : ""}${searchHit ? " is-search-match" : ""}" role="listitem">
          <div class="nfc-tap-left">
            <code class="nfc-tap-uid">${esc(t.uid)}</code>
            <span class="nfc-tap-time tabular">${esc(fmtClock(t.at))}</span>
            <span class="nfc-tap-state">${esc(formatVehicleState(t.state))}</span>
            ${t.reason ? `<span class="nfc-tap-reason">&bull; ${esc(t.reason)}</span>` : ""}
          </div>
          <div class="nfc-tap-right">
            <span class="status-badge" data-tone="${verifyTone}">${verifyLabel}</span>
            <span class="status-badge" data-tone="${authTone}">${authLabel}</span>
            <span class="status-badge${pulsingAnchor ? " pulse-anchored" : ""}" data-tone="${anchorTone}">${anchorLabel}</span>
            ${
              t.hash
                ? `<span class="hash-cell">
                    <code class="hash-code">${esc(shortHash(t.hash))}</code>
                    <button type="button" class="mini-copy-btn" data-copy="${esc(t.hash)}" aria-label="Copy tap SHA-256 hash">Copy Hash</button>
                  </span>`
                : ""
            }
          </div>
        </div>`;
      })
      .join("");

    setHtml("#sec-taps-list", listHtml);
  }

  function renderSecurityAlerts(s) {
    const alerts = Array.isArray(s.alerts) ? s.alerts : [];
    const now = Date.now();

    const criticalCount = alerts.filter((a) => a.level === "danger").length;
    setText("#alert-count-all", alerts.length);
    setText("#alert-count-critical", criticalCount);

    for (const a of alerts) {
      if (a.id === undefined || a.id === null) continue;
      if (isHydrated && !secSeenAlertIds.has(a.id)) {
        secAlertFlashUntil.set(a.id, now + 1250);
      }
      secSeenAlertIds.add(a.id);
    }

    const filtered = alerts.filter((a) => {
      if (alertFilter === "critical" && a.level !== "danger") return false;
      if (searchQuery && !matchesSearch(a.title, a.detail, a.level)) return false;
      return true;
    });

    if (filtered.length === 0) {
      const emptyMsg =
        alerts.length === 0
          ? "No security or safety alerts triggered in this session. All vehicle guards nominal."
          : searchQuery
            ? `No alerts match "${searchQuery}"${alertFilter === "critical" ? " in Critical alerts" : ""}.`
            : "No critical (danger-level) alerts recorded.";
      setHtml("#sec-alerts-list", `<div class="empty-feed-state">${esc(emptyMsg)}</div>`);
      return;
    }

    const rowsHtml = filtered
      .map((a) => {
        const level = a.level || "warn";
        const badgeLabel = level === "danger" ? "Critical" : level === "warn" ? "Warning" : "Normal";
        const badgeTone = level === "danger" ? "danger" : level === "warn" ? "warn" : "safe";
        const flashing = (secAlertFlashUntil.get(a.id) || 0) > now;
        const searchHit = searchQuery && matchesSearch(a.title, a.detail, a.level);

        return `<article class="alert-row${flashing ? " flash-new" : ""}${searchHit ? " is-search-match" : ""}" data-level="${esc(level)}" role="listitem">
          <div class="alert-row-main">
            <div class="alert-row-head">
              <span class="status-badge" data-tone="${badgeTone}">${badgeLabel}</span>
              <strong class="alert-row-title">${esc(a.title)}</strong>
            </div>
            ${a.detail ? `<p class="alert-row-detail">${esc(a.detail)}</p>` : ""}
          </div>
          <time class="alert-row-time tabular">${esc(fmtClock(a.at))}</time>
        </article>`;
      })
      .join("");

    setHtml("#sec-alerts-list", rowsHtml);
  }

  // ---------- Page 3 (#ledger) Tab Controls & Renderers ----------
  function setLedgerTab(nextTab) {
    ledgerTab = nextTab === "odo" ? "odo" : "access";
    for (const tab of $$("[data-ledger-tab]")) {
      const active = tab.dataset.ledgerTab === ledgerTab;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    }
    setHidden("#panel-ledger-access", ledgerTab !== "access");
    setHidden("#panel-ledger-odo", ledgerTab !== "odo");
    if (latestState) renderLedgerOnChainRecords(latestState);
  }

  for (const btn of $$("[data-ledger-tab]")) {
    btn.addEventListener("click", () => {
      setLedgerTab(btn.dataset.ledgerTab);
    });
  }

  function renderLedgerKpis(s) {
    const c = s.chain || {};
    const online = c.status === "online";
    const taps = Array.isArray(s.taps) ? s.taps : [];
    const odo = Array.isArray(s.odometer) ? s.odometer : [];

    // Heading status pills
    if (online) {
      setBadge("#ledger-evm-pill", "EVM: Online", "safe");
    } else if (c.status === "no-contract") {
      setBadge("#ledger-evm-pill", "EVM: No Contract", "warn");
    } else if (c.status === "connecting") {
      setBadge("#ledger-evm-pill", "EVM: Connecting", "warn");
    } else {
      setBadge("#ledger-evm-pill", "EVM: Offline", "danger");
    }

    setText(
      "#ledger-last-checked",
      c.checkedAt ? `Checked: ${fmtClock(c.checkedAt)}` : "Checked: --:--:--"
    );

    // 1. Block Height (+ Chain ID)
    setBadge(
      "#ledger-kpi-chainid",
      Number.isFinite(c.chainId) ? `Chain ID ${c.chainId}` : "Chain ID --",
      online ? "lagoon" : "neutral"
    );
    setText("#ledger-kpi-block", Number.isFinite(c.block) ? `#${fmtNum(c.block)}` : "#--");
    setText(
      "#ledger-kpi-block-sub",
      online
        ? "SmartVehicleKey.sol active on EVM"
        : c.status === "no-contract"
          ? "Node up • Deploy contract required"
          : c.status === "connecting"
            ? "Connecting to local JSON-RPC..."
            : 'Start "npx hardhat node" on :8545'
    );

    // 2. Access Chain Integrity
    const accessCard = $("#ledger-kpi-access-card");
    const accessCount = Number.isFinite(c.accessCount) ? c.accessCount : 0;
    if (!online) {
      setData(accessCard, "integrity", "neutral");
      setBadge("#ledger-kpi-access-badge", "Offline", "neutral");
      setText("#ledger-kpi-access-val", "--");
      setText("#ledger-kpi-access-sub", "0 on-chain access records");
    } else if (c.accessValid !== false) {
      setData(accessCard, "integrity", "valid");
      setBadge("#ledger-kpi-access-badge", "SHA-256 Valid", "safe");
      setText("#ledger-kpi-access-val", "Valid");
      setText(
        "#ledger-kpi-access-sub",
        `${fmtNum(accessCount)} anchored access ${accessCount === 1 ? "log" : "logs"}`
      );
    } else {
      setData(accessCard, "integrity", "broken");
      setBadge("#ledger-kpi-access-badge", "Chain Broken", "danger");
      setText("#ledger-kpi-access-val", `Broken at #${c.accessBrokenAt ?? 0}`);
      setText("#ledger-kpi-access-sub", `Hash link mismatch at record #${c.accessBrokenAt ?? 0}`);
    }

    // 3. Odometer Chain Integrity
    const odoCard = $("#ledger-kpi-odo-card");
    const odoCount = Number.isFinite(c.odoCount) ? c.odoCount : 0;
    if (!online) {
      setData(odoCard, "integrity", "neutral");
      setBadge("#ledger-kpi-odo-badge", "Offline", "neutral");
      setText("#ledger-kpi-odo-val", "--");
      setText("#ledger-kpi-odo-sub", "0 on-chain odometer records");
    } else if (c.odoValid !== false) {
      setData(odoCard, "integrity", "valid");
      setBadge("#ledger-kpi-odo-badge", "PoH Valid", "safe");
      setText("#ledger-kpi-odo-val", "Valid");
      setText(
        "#ledger-kpi-odo-sub",
        `${fmtNum(odoCount)} anchored ${odoCount === 1 ? "checkpoint" : "checkpoints"}`
      );
    } else {
      setData(odoCard, "integrity", "broken");
      setBadge("#ledger-kpi-odo-badge", "Chain Broken", "danger");
      setText("#ledger-kpi-odo-val", `Broken at #${c.odoBrokenAt ?? 0}`);
      setText("#ledger-kpi-odo-sub", `Rollback or hash fault at #${c.odoBrokenAt ?? 0}`);
    }

    // 4. Anchoring Sync (Anchored vs Pending from live stream)
    const liveStream = [...taps, ...odo];
    const anchoredLive = liveStream.filter((item) => Boolean(item.anchored)).length;
    const pendingLive = liveStream.filter((item) => item.verified !== false && !item.anchored).length;
    const rejectedLive = liveStream.filter((item) => item.verified === false).length;
    const totalOnContract = accessCount + odoCount;

    setText("#ledger-sync-anchored", fmtNum(anchoredLive));
    setText("#ledger-sync-pending", fmtNum(pendingLive));

    if (liveStream.length === 0) {
      setBadge(
        "#ledger-kpi-sync-badge",
        online && totalOnContract > 0 ? `${fmtNum(totalOnContract)} Stored` : "0 Live",
        online && totalOnContract > 0 ? "lagoon" : "neutral"
      );
      setText(
        "#ledger-kpi-sync-sub",
        online && totalOnContract > 0
          ? `${fmtNum(totalOnContract)} proofs stored on SmartVehicleKey.sol`
          : "Waiting for live MQTT proofs"
      );
    } else if (pendingLive === 0) {
      setBadge("#ledger-kpi-sync-badge", "All Synced", "safe");
      setText(
        "#ledger-kpi-sync-sub",
        rejectedLive > 0
          ? `${rejectedLive} tamper rejected • ${fmtNum(totalOnContract)} total on-chain`
          : `${fmtNum(totalOnContract)} total proofs stored on contract`
      );
    } else {
      setBadge("#ledger-kpi-sync-badge", `${pendingLive} Pending`, "warn");
      setText(
        "#ledger-kpi-sync-sub",
        online
          ? "Awaiting processor.js block confirmation..."
          : 'Run "node processor.js" to anchor pending hashes'
      );
    }
  }

  function renderLedgerPohStream(s) {
    const odoList = Array.isArray(s.odometer) ? s.odometer : [];
    const now = Date.now();

    // Header summary badges
    const latestKm =
      s.vehicle?.odometerKm !== null && s.vehicle?.odometerKm !== undefined
        ? Number(s.vehicle.odometerKm)
        : odoList.length > 0
          ? Number(odoList[odoList.length - 1].km)
          : null;

    setBadge(
      "#ledger-poh-latest-km",
      Number.isFinite(latestKm) ? `Latest: ${fmtNum(latestKm, 3)} km` : "Latest: -- km",
      Number.isFinite(latestKm) ? "lagoon" : "neutral"
    );

    const rejectedCount = odoList.filter((o) => !o.verified).length;
    if (odoList.length === 0) {
      setBadge("#ledger-poh-summary", "0 Checkpoints", "neutral");
    } else if (rejectedCount > 0) {
      setBadge("#ledger-poh-summary", `${odoList.length} Checkpoints • ${rejectedCount} Rejected`, "danger");
    } else {
      setBadge(
        "#ledger-poh-summary",
        `${odoList.length} ${odoList.length === 1 ? "Checkpoint" : "Checkpoints"}`,
        "safe"
      );
    }

    // Annotate chronological deltas & track real-time flash / Pending -> On-Chain pulse
    const annotated = odoList.map((item, idx) => {
      const prevKm = idx > 0 ? Number(odoList[idx - 1].km) : null;
      const curKm = Number(item.km);
      const deltaKm =
        prevKm !== null && Number.isFinite(curKm) && Number.isFinite(prevKm) ? curKm - prevKm : null;
      const isRollback = Boolean(
        (item.reason && /rollback/i.test(item.reason)) || (deltaKm !== null && deltaKm < -1e-6)
      );
      const key = item.hash || `${item.at}|${item.km}|${idx}`;

      if (isHydrated && !ledgerSeenPohKeys.has(key)) {
        ledgerPohFlashUntil.set(key, now + 1250);
      }
      ledgerSeenPohKeys.add(key);

      if (item.hash) {
        const wasAnchored = ledgerPrevPohAnchoredByHash.get(item.hash);
        const nowAnchored = Boolean(item.anchored);
        if (isHydrated && wasAnchored === false && nowAnchored === true) {
          ledgerPohAnchorPulseUntil.set(item.hash, now + 950);
        }
        ledgerPrevPohAnchoredByHash.set(item.hash, nowAnchored);
      }

      return {
        ...item,
        seq: idx + 1,
        key,
        meters: Number.isFinite(curKm) ? Math.round(curKm * 1000) : null,
        deltaMeters: deltaKm !== null ? Math.round(deltaKm * 1000) : null,
        isRollback,
      };
    });

    const newestFirst = [...annotated].reverse();
    const filtered = newestFirst.filter((item) => {
      if (!searchQuery) return true;
      return matchesSearch(
        `poh #${item.seq}`,
        item.km,
        item.meters,
        item.hash,
        item.reason,
        fmtClock(item.at),
        item.verified ? "chain verified" : "tamper rejected",
        item.isRollback ? "rollback" : "",
        item.anchored ? "on-chain anchored" : "pending"
      );
    });

    if (filtered.length === 0) {
      const emptyHtml =
        odoList.length === 0
          ? 'No odometer checkpoints received yet. Run <code>node sensor.js</code> to stream 10-second Proof-of-History packets.'
          : `No odometer Proof-of-History checkpoints match "${esc(searchQuery)}".`;
      setHtml("#ledger-poh-list", `<div class="empty-feed-state">${emptyHtml}</div>`);
      return;
    }

    const cardsHtml = filtered
      .map((item) => {
        const flashing = (ledgerPohFlashUntil.get(item.key) || 0) > now;
        const pulsingAnchor = Boolean(item.hash && (ledgerPohAnchorPulseUntil.get(item.hash) || 0) > now);
        const searchHit = Boolean(searchQuery);

        const verifyLabel = item.verified ? "Chain Verified" : "Tamper Rejected";
        const verifyTone = item.verified ? "safe" : "danger";

        const anchorLabel = item.anchored ? "On-Chain" : !item.verified ? "Unanchored" : "Pending";
        const anchorTone = item.anchored ? "safe" : !item.verified ? "danger" : "warn";

        let deltaTagHtml = "";
        if (item.isRollback) {
          deltaTagHtml = `<span class="poh-delta-tag tabular" data-rollback="true">Rollback Detected</span>`;
        } else if (item.deltaMeters !== null && item.deltaMeters >= 0) {
          deltaTagHtml = `<span class="poh-delta-tag tabular">+${esc(fmtNum(item.deltaMeters))} m</span>`;
        }

        const reasonHtml =
          !item.verified || item.reason
            ? `<div class="poh-reason-banner">${esc(
                item.reason || "SHA-256 hash chain mismatch — checkpoint rejected"
              )}</div>`
            : "";

        const hashHtml = item.hash
          ? `<span class="hash-cell">
               <code class="hash-code" title="${esc(item.hash)}">${esc(shortHash(item.hash))}</code>
               <button type="button" class="mini-copy-btn" data-copy="${esc(item.hash)}" aria-label="Copy odometer checkpoint SHA-256 hash">Copy Hash</button>
             </span>`
          : `<span class="hash-code">No hash</span>`;

        return `<article class="poh-checkpoint-card${flashing ? " flash-new" : ""}${searchHit ? " is-search-match" : ""}" data-verified="${Boolean(item.verified)}" data-anchored="${Boolean(item.anchored)}" role="listitem">
          <div class="poh-card-top">
            <div class="poh-distance-group">
              <span class="poh-seq-tag tabular">PoH #${item.seq}</span>
              <strong class="poh-km tabular">${esc(fmtNum(item.km, 3))} km</strong>
              ${item.meters !== null ? `<span class="poh-meters tabular">${esc(fmtNum(item.meters))} m</span>` : ""}
              ${deltaTagHtml}
            </div>
            <div class="poh-badges">
              <span class="status-badge" data-tone="${verifyTone}">${verifyLabel}</span>
              <span class="status-badge${pulsingAnchor ? " pulse-anchored" : ""}" data-tone="${anchorTone}">${anchorLabel}</span>
            </div>
          </div>
          ${reasonHtml}
          <div class="poh-card-foot">
            <time class="poh-time tabular">Checkpoint &bull; ${esc(fmtClock(item.at))}</time>
            ${hashHtml}
          </div>
        </article>`;
      })
      .join("");

    setHtml("#ledger-poh-list", cardsHtml);
  }

  function renderLedgerOnChainRecords(s) {
    const c = s.chain || {};
    const online = c.status === "online";
    const now = Date.now();
    const defaultVin = s.vehicle?.vin || "SVK1234567890ABCD";

    const rawAccess = Array.isArray(c.recentAccess) ? c.recentAccess : [];
    const rawOdo = Array.isArray(c.recentOdo) ? c.recentOdo : [];
    const totalAccess = Number.isFinite(c.accessCount) ? c.accessCount : rawAccess.length;
    const totalOdo = Number.isFinite(c.odoCount) ? c.odoCount : rawOdo.length;

    const filteredAccess = rawAccess.filter((r) => {
      if (!searchQuery) return true;
      return matchesSearch(
        `#${r.index}`,
        `access #${r.index}`,
        r.uid,
        r.vin,
        r.state,
        formatVehicleState(r.state),
        r.hash,
        fmtClock(r.blockTime),
        r.granted ? "granted" : "denied"
      );
    });

    const filteredOdo = rawOdo.filter((r) => {
      if (!searchQuery) return true;
      const meters = Number.isFinite(Number(r.km)) ? Math.round(Number(r.km) * 1000) : "";
      return matchesSearch(
        `#${r.index}`,
        `odo #${r.index}`,
        r.vin,
        r.km,
        meters,
        r.hash,
        fmtClock(r.blockTime),
        "odometer"
      );
    });

    setText("#ledger-tab-access-count", online ? (searchQuery ? filteredAccess.length : totalAccess) : 0);
    setText("#ledger-tab-odo-count", online ? (searchQuery ? filteredOdo.length : totalOdo) : 0);

    if (!online) {
      setText(
        "#ledger-records-subtitle",
        "Connect Hardhat EVM node & SmartVehicleKey.sol to inspect immutable on-chain records"
      );
      const offlineMsg =
        c.status === "no-contract"
          ? 'SmartVehicleKey.sol is not deployed on this node. Run "npx hardhat run scripts/deploy.js --network localhost".'
          : 'Hardhat EVM node offline. Start "npx hardhat node" and "node processor.js" to anchor records on-chain.';
      setHtml(
        "#ledger-access-tbody",
        `<tr><td colspan="6" class="table-empty-cell">${esc(offlineMsg)}</td></tr>`
      );
      setHtml(
        "#ledger-odo-tbody",
        `<tr><td colspan="5" class="table-empty-cell">${esc(offlineMsg)}</td></tr>`
      );
      return;
    }

    if (ledgerTab === "access") {
      setText(
        "#ledger-records-subtitle",
        `Showing latest ${rawAccess.length} of ${fmtNum(totalAccess)} immutable NFC access logs on SmartVehicleKey.sol`
      );
    } else {
      setText(
        "#ledger-records-subtitle",
        `Showing latest ${rawOdo.length} of ${fmtNum(totalOdo)} immutable odometer records on SmartVehicleKey.sol`
      );
    }

    // Render Access Table
    if (filteredAccess.length === 0) {
      let emptyAccessHtml;
      if (searchQuery) {
        const crossHint =
          filteredOdo.length > 0
            ? ` &mdash; <button type="button" class="mini-copy-btn" data-switch-ledger-tab="odo">View ${filteredOdo.length} in On-Chain Odometer &rarr;</button>`
            : "";
        emptyAccessHtml = `No on-chain access logs match "${esc(searchQuery)}"${crossHint}`;
      } else {
        emptyAccessHtml = esc(
          '0 on-chain access logs stored yet. Tap an NFC key via "node sensor.js" with "node processor.js" running.'
        );
      }
      setHtml(
        "#ledger-access-tbody",
        `<tr><td colspan="6" class="table-empty-cell">${emptyAccessHtml}</td></tr>`
      );
    } else {
      const accessHtml = filteredAccess
        .map((r) => {
          const isFlashing = Boolean(r.hash && (flashUntilByHash.get(r.hash) || 0) > now);
          const rowCls = [isFlashing ? "flash-new" : "", searchQuery ? "is-search-match" : ""]
            .filter(Boolean)
            .join(" ");
          return `<tr class="${rowCls}">
            <td><span class="record-type-chip tabular">#${esc(r.index)}</span></td>
            <td class="tabular">${esc(fmtClock(r.blockTime))}</td>
            <td><code class="ledger-code-chip">${esc(r.uid)}</code></td>
            <td>${esc(formatVehicleState(r.state))}</td>
            <td><span class="status-badge" data-tone="${r.granted ? "safe" : "danger"}">${r.granted ? "Granted" : "Denied"}</span></td>
            <td>
              <span class="hash-cell">
                <code class="hash-code" title="${esc(r.hash)}">${esc(shortHash(r.hash))}</code>
                <button type="button" class="mini-copy-btn" data-copy="${esc(r.hash)}" aria-label="Copy SHA-256 access hash">Copy Hash</button>
              </span>
            </td>
          </tr>`;
        })
        .join("");
      setHtml("#ledger-access-tbody", accessHtml);
    }

    // Render Odometer Table
    if (filteredOdo.length === 0) {
      let emptyOdoHtml;
      if (searchQuery) {
        const crossHint =
          filteredAccess.length > 0
            ? ` &mdash; <button type="button" class="mini-copy-btn" data-switch-ledger-tab="access">View ${filteredAccess.length} in On-Chain Access Logs &rarr;</button>`
            : "";
        emptyOdoHtml = `No on-chain odometer records match "${esc(searchQuery)}"${crossHint}`;
      } else {
        emptyOdoHtml = esc(
          '0 on-chain odometer records stored yet. Run "node sensor.js" and "node processor.js" to anchor checkpoints.'
        );
      }
      setHtml(
        "#ledger-odo-tbody",
        `<tr><td colspan="5" class="table-empty-cell">${emptyOdoHtml}</td></tr>`
      );
    } else {
      const odoHtml = filteredOdo
        .map((r) => {
          const isFlashing = Boolean(r.hash && (flashUntilByHash.get(r.hash) || 0) > now);
          const meters = Number.isFinite(Number(r.km)) ? Math.round(Number(r.km) * 1000) : 0;
          const rowCls = [isFlashing ? "flash-new" : "", searchQuery ? "is-search-match" : ""]
            .filter(Boolean)
            .join(" ");
          return `<tr class="${rowCls}">
            <td><span class="record-type-chip tabular">#${esc(r.index)}</span></td>
            <td class="tabular">${esc(fmtClock(r.blockTime))}</td>
            <td><code class="ledger-code-chip">${esc(r.vin || defaultVin)}</code></td>
            <td class="tabular">
              <span class="distance-primary">${esc(fmtNum(r.km, 3))} km</span>
              <span class="distance-secondary">${esc(fmtNum(meters))} m</span>
            </td>
            <td>
              <span class="hash-cell">
                <code class="hash-code" title="${esc(r.hash)}">${esc(shortHash(r.hash))}</code>
                <button type="button" class="mini-copy-btn" data-copy="${esc(r.hash)}" aria-label="Copy SHA-256 odometer hash">Copy Hash</button>
              </span>
            </td>
          </tr>`;
        })
        .join("");
      setHtml("#ledger-odo-tbody", odoHtml);
    }
  }

  function renderLedgerDiagnostics(s) {
    const c = s.chain || {};
    const online = c.status === "online";
    const mqttTopic = "smart-vehicle-key-demo/vehicle-001/#";
    const accessCount = Number.isFinite(c.accessCount) ? c.accessCount : 0;
    const odoCount = Number.isFinite(c.odoCount) ? c.odoCount : 0;

    // Overall diagnostic posture badge
    if (online && c.accessValid !== false && c.odoValid !== false) {
      setBadge("#ledger-diag-overall", "Contract Healthy", "safe");
    } else if (online) {
      setBadge("#ledger-diag-overall", "Chain Integrity Fault", "danger");
    } else if (c.status === "no-contract") {
      setBadge("#ledger-diag-overall", "Contract Not Deployed", "warn");
    } else if (c.status === "connecting") {
      setBadge("#ledger-diag-overall", "Connecting RPC", "warn");
    } else {
      setBadge("#ledger-diag-overall", "EVM Offline", "danger");
    }

    // 1. Chain ID
    setText("#diag-val-chainid", Number.isFinite(c.chainId) ? String(c.chainId) : "--");
    setText(
      "#diag-meta-chainid",
      c.chainId === 31337
        ? "Hardhat Localhost EVM (127.0.0.1:8545)"
        : Number.isFinite(c.chainId)
          ? `EVM JSON-RPC Network ID ${c.chainId}`
          : "Awaiting EVM JSON-RPC handshake"
    );
    $("#diag-tile-chainid")?.classList.toggle(
      "is-search-match",
      Boolean(searchQuery && matchesSearch(c.chainId, "chain id", "hardhat"))
    );

    // 2. Block Height
    setText("#diag-val-block", Number.isFinite(c.block) ? `#${fmtNum(c.block)}` : "#--");
    setText(
      "#diag-meta-block",
      c.checkedAt ? `Polled at ${fmtClock(c.checkedAt)} (3.0s interval)` : "Polling contract every 3.0s"
    );
    $("#diag-tile-block")?.classList.toggle(
      "is-search-match",
      Boolean(searchQuery && matchesSearch(c.block, `block #${c.block}`))
    );

    // 3. Smart Contract Address (+ Copy Address)
    const addrCode = $("#diag-val-address");
    const addrCopy = $("#diag-copy-address");
    if (c.address) {
      setText(addrCode, c.address);
      if (addrCode && addrCode.getAttribute("title") !== c.address) {
        addrCode.setAttribute("title", c.address);
      }
      if (addrCopy) {
        addrCopy.disabled = false;
        if (addrCopy.dataset.copy !== c.address) addrCopy.dataset.copy = c.address;
      }
      setText(
        "#diag-meta-address",
        online ? "SmartVehicleKey.sol bytecode active" : "No contract bytecode deployed at address"
      );
    } else {
      setText(addrCode, "Not available");
      addrCode?.removeAttribute("title");
      if (addrCopy) {
        addrCopy.disabled = true;
        delete addrCopy.dataset.copy;
      }
      setText("#diag-meta-address", c.error || "Deploy SmartVehicleKey.sol to bind address");
    }
    $("#diag-tile-address")?.classList.toggle(
      "is-search-match",
      Boolean(searchQuery && matchesSearch(c.address, "contract"))
    );

    // 4. Access Chain Status
    if (!online) {
      setBadge("#diag-badge-access", "Offline", "neutral");
      setText("#diag-count-access", "0 logs");
      setText("#diag-meta-access", "verifyAccessChain(VIN) awaiting node");
    } else if (c.accessValid !== false) {
      setBadge("#diag-badge-access", "Valid", "safe");
      setText("#diag-count-access", `${fmtNum(accessCount)} ${accessCount === 1 ? "log" : "logs"}`);
      setText("#diag-meta-access", "verifyAccessChain(VIN) • Hash links intact");
    } else {
      setBadge("#diag-badge-access", `Broken at #${c.accessBrokenAt ?? 0}`, "danger");
      setText("#diag-count-access", `${fmtNum(accessCount)} logs`);
      setText("#diag-meta-access", `Hash chain mismatch at index #${c.accessBrokenAt ?? 0}`);
    }
    $("#diag-tile-access")?.classList.toggle(
      "is-search-match",
      Boolean(searchQuery && matchesSearch("access chain", online ? (c.accessValid ? "valid" : "broken") : "offline"))
    );

    // 5. Odometer Chain Status
    if (!online) {
      setBadge("#diag-badge-odo", "Offline", "neutral");
      setText("#diag-count-odo", "0 checkpoints");
      setText("#diag-meta-odo", "verifyOdometerChain(VIN) awaiting node");
    } else if (c.odoValid !== false) {
      setBadge("#diag-badge-odo", "Valid", "safe");
      setText("#diag-count-odo", `${fmtNum(odoCount)} ${odoCount === 1 ? "checkpoint" : "checkpoints"}`);
      setText("#diag-meta-odo", "verifyOdometerChain(VIN) • Monotonic & valid");
    } else {
      setBadge("#diag-badge-odo", `Broken at #${c.odoBrokenAt ?? 0}`, "danger");
      setText("#diag-count-odo", `${fmtNum(odoCount)} checkpoints`);
      setText("#diag-meta-odo", `Chain or rollback fault at index #${c.odoBrokenAt ?? 0}`);
    }
    $("#diag-tile-odo")?.classList.toggle(
      "is-search-match",
      Boolean(searchQuery && matchesSearch("odometer chain", online ? (c.odoValid ? "valid" : "broken") : "offline"))
    );

    // 6. MQTT Telemetry Topic
    setText("#diag-val-mqtt", mqttTopic);
    const mqttConnected = Boolean(s.mqtt?.connected);
    setText(
      "#diag-meta-mqtt",
      mqttConnected
        ? `Broker Online (HiveMQ) • Stream: ${(s.feed || "waiting").toUpperCase()}`
        : "Broker Disconnected • Attempting reconnect..."
    );
    $("#diag-tile-mqtt")?.classList.toggle(
      "is-search-match",
      Boolean(searchQuery && matchesSearch(mqttTopic, "mqtt"))
    );
  }

  // ---------- Master Render Cycle ----------
  function renderAll(state) {
    if (!state) return;
    latestState = state;

    trackRealtimeBlockchainChanges(state);
    renderGlobalShell(state);
    renderSearchStatus(state);

    // Page 1 (#cockpit)
    renderHeroVehicleCard(state);
    renderTelemetryActivity(state);
    renderQuickSecurityAndSensors(state);
    renderRecentOnChainActivity(state);

    // Page 2 (#security)
    renderSecurityGpsMap(state);
    renderSecurityImuMonitor(state);
    renderSecurityNfcFeed(state);
    renderSecurityAlerts(state);

    // Page 3 (#ledger)
    renderLedgerKpis(state);
    renderLedgerPohStream(state);
    renderLedgerOnChainRecords(state);
    renderLedgerDiagnostics(state);

    isHydrated = true;
  }

  // ---------- Initial Hydration & Persistent SSE (/events) ----------
  async function fetchInitialSnapshot() {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (res.ok) {
        const snap = await res.json();
        if (!latestState) renderAll(snap);
      }
    } catch {
      // EventSource will handle live connection retries
    }
  }

  function connectEventStream() {
    const es = new EventSource("/events");

    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        renderAll(payload);
      } catch (err) {
        console.error("Failed to parse /events payload:", err);
      }
    };

    es.onerror = () => {
      setData("#feed-pill", "feed", "offline");
      setText("#feed-text", "Offline");
      const banner = $("#diagnostic-banner");
      setHidden(banner, false);
      setData(banner, "tone", "danger");
      setText("#diag-title", "Dashboard SSE Stream Disconnected");
      setText("#diag-detail", 'Waiting to reconnect to "node dashboard/server.js" on http://127.0.0.1:3000/events...');
      setText("#diag-pill", "Reconnecting");
    };
  }

  // Boot
  initHeroCarCutout();
  fetchInitialSnapshot();
  connectEventStream();
})();
