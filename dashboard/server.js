// Smart Vehicle Key dashboard server (read-only observer)
//  - subscribes to the same MQTT topics as subscriber.js / processor.js
//  - verifies the SHA-256 hash chains exactly like subscriber.js
//  - reads the SmartVehicleKey contract through src/contractClient.js
//  - serves dashboard/public and streams the state to the browser over SSE
// It never writes to the blockchain: processor.js stays the only writer.

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mqtt = require("mqtt");
const { createSmartVehicleKeyClient, loadContractInfo } = require("../src/contractClient");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "127.0.0.1";
const BROKER_URL = process.env.MQTT_URL || "mqtt://broker.hivemq.com";
const BASE_TOPIC = "smart-vehicle-key-demo/vehicle-001";
const VIN = "SVK1234567890ABCD";
const PUBLIC_DIR = path.join(__dirname, "public");

// same thresholds as subscriber.js
const AUTHORIZED_UIDS = new Set(["04:A1:B2:C3", "04:D4:E5:F6"]);
const CRASH_G = 4.0;
const IMPACT_G = 2.0;
const TOW_SPEED_KMH = 5;
const TOW_PITCH_DEG = 10;
const PSI_LOW = 28;
const PSI_CRITICAL = 20;
const ATM_KPA = 101.325;
const KPA_TO_PSI = 0.145038;

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);
const str = (v) => (typeof v === "string" ? v : null);
const pushCap = (arr, item, max) => {
  arr.push(item);
  if (arr.length > max) arr.shift();
};

// ---------- state ----------
const state = {
  mqtt: { connected: false, lastMessageAt: null },
  vehicle: {
    vin: VIN,
    ignition: false,
    speed: 0,
    heading: 0,
    lat: null,
    lon: null,
    satellites: null,
    accel: { x: 0, y: 0, z: 1 },
    accelG: 1,
    pitch: 0,
    tires: {},
    odometerKm: null,
    towing: false,
    armedUntil: 0,
  },
  history: { speed: [], g: [], track: [] },
  taps: [],
  odometer: [],
  alerts: [],
  chain: { status: "connecting", error: null },
};

const tireLevels = {};
let lastLogHash = null;
let lastOdoHash = null;
let alertId = 0;

function alert(level, title, detail = "") {
  state.alerts.unshift({ id: ++alertId, at: new Date().toISOString(), level, title, detail });
  if (state.alerts.length > 40) state.alerts.pop();
  console.log(`[${level}] ${title} ${detail}`);
}

function verifyChain(fields, claimedHash, prevHash, lastKnownHash) {
  const recomputed = sha256([...fields, prevHash].join("|"));
  if (recomputed !== claimedHash) return { ok: false, reason: "hash mismatch (data was modified)" };
  if (lastKnownHash !== null && prevHash !== lastKnownHash) {
    return { ok: false, reason: "chain broken (missing or reordered log)" };
  }
  return { ok: true };
}

function checkTowing() {
  const v = state.vehicle;
  const towing = !v.ignition && v.speed > TOW_SPEED_KMH;
  if (towing && !v.towing) {
    const lifted = v.pitch > TOW_PITCH_DEG ? `, tilted ${v.pitch.toFixed(0)}°` : "";
    alert("danger", "Towing suspected", `Moving ${v.speed} km/h with ignition off${lifted}`);
  }
  v.towing = towing;
}

// ---------- MQTT handlers ----------
const handlers = {
  status(d) {
    state.vehicle.ignition = Boolean(d.ignition);
    checkTowing();
  },

  gnss(d) {
    const v = state.vehicle;
    const lat = num(d.lat);
    const lon = num(d.lon);
    if (lat === null || lon === null) return;
    v.lat = lat;
    v.lon = lon;
    v.speed = num(d.speedKmh) ?? 0;
    v.heading = num(d.headingDeg) ?? 0;
    v.satellites = num(d.satellites);
    pushCap(state.history.speed, v.speed, 60);
    pushCap(state.history.track, [lat, lon], 240);
    checkTowing();
  },

  imu(d) {
    const v = state.vehicle;
    const x = num(d.accel?.x);
    const y = num(d.accel?.y);
    const z = num(d.accel?.z);
    if (x === null || y === null || z === null) return;
    const g = Math.hypot(x, y, z);
    v.accel = { x, y, z };
    v.accelG = g;
    v.pitch = (Math.atan2(x, Math.hypot(y, z)) * 180) / Math.PI;
    pushCap(state.history.g, Number(g.toFixed(3)), 90);

    const armed = Date.now() < v.armedUntil;
    const parkedLimit = armed ? 0.2 : 0.4;
    if (g >= CRASH_G) {
      alert("danger", "Crash suspected", `Impact ${g.toFixed(1)} g. Notify owner and emergency contact`);
    } else if (g >= IMPACT_G) {
      alert("warn", "Strong shock", `${g.toFixed(2)} g`);
    } else if (!v.ignition && Math.abs(g - 1) > parkedLimit) {
      alert("warn", "Vibration while parked", `${g.toFixed(2)} g, possible tampering`);
    }
    checkTowing();
  },

  nfc(d) {
    const uid = str(d.uid);
    const vin = str(d.vin);
    const time = str(d.time);
    const st = str(d.state);
    const logHash = str(d.logHash);
    const prevHash = str(d.prevHash);
    if (!uid || !vin || !time || !st || !logHash || !prevHash) return;

    const check = verifyChain([uid, vin, time, st], logHash, prevHash, lastLogHash);
    lastLogHash = logHash;
    const granted = AUTHORIZED_UIDS.has(uid);

    pushCap(state.taps, {
      at: time,
      uid,
      state: st,
      granted,
      verified: check.ok,
      reason: check.ok ? null : check.reason,
      hash: logHash,
      anchored: false,
    }, 20);

    if (!check.ok) {
      alert("danger", "Access log integrity failure", `${check.reason}. Tap rejected`);
    } else if (granted) {
      console.log(`NFC ${uid}: access granted`);
    } else {
      state.vehicle.armedUntil = Date.now() + 30_000;
      alert("danger", "Access denied", `Unknown key ${uid}. Motion sensor armed for 30 s`);
    }
  },

  tpms(d) {
    if (!d.pressureKpa || typeof d.pressureKpa !== "object") return;
    for (const [pos, raw] of Object.entries(d.pressureKpa)) {
      const kpa = num(raw);
      if (kpa === null || !["FL", "FR", "RL", "RR"].includes(pos)) continue;
      const psi = (kpa - ATM_KPA) * KPA_TO_PSI;
      const level = psi < PSI_CRITICAL ? "critical" : psi < PSI_LOW ? "low" : "ok";
      state.vehicle.tires[pos] = { kpa, psi, level };
      const previous = tireLevels[pos] ?? "ok";
      if (level !== previous) {
        tireLevels[pos] = level;
        if (level === "ok") alert("ok", `Tire ${pos} back to normal`, `${psi.toFixed(1)} psi`);
        else alert(level === "critical" ? "danger" : "warn", `Tire ${pos} pressure ${level}`, `${psi.toFixed(1)} psi`);
      }
    }
  },

  odometer(d) {
    const vin = str(d.vin);
    const time = str(d.time);
    const odoHash = str(d.odoHash);
    const prevHash = str(d.prevHash);
    const km = num(d.odometerKm);
    if (!vin || !time || !odoHash || !prevHash || km === null) return;

    const check = verifyChain([vin, d.odometerKm, time], odoHash, prevHash, lastOdoHash);
    lastOdoHash = odoHash;

    let reason = check.ok ? null : check.reason;
    let verified = check.ok;
    const prev = state.vehicle.odometerKm;
    if (verified && prev !== null && km < prev) {
      verified = false;
      reason = `rollback ${prev} km -> ${km} km`;
      alert("danger", "Odometer rollback", reason);
    } else if (!verified) {
      alert("danger", "Odometer integrity failure", reason);
    }

    pushCap(state.odometer, { at: time, km, verified, reason, hash: odoHash, anchored: false }, 20);
    if (verified) state.vehicle.odometerKm = km;
  },
};

// ---------- MQTT ----------
const client = mqtt.connect(BROKER_URL, { connectTimeout: 10_000, reconnectPeriod: 2_000 });
client.on("connect", () => {
  state.mqtt.connected = true;
  console.log("MQTT connected:", BROKER_URL);
  client.subscribe(`${BASE_TOPIC}/#`, (err) => {
    if (err) console.error("Subscribe error:", err.message);
  });
});
client.on("close", () => (state.mqtt.connected = false));
client.on("error", (err) => console.error("MQTT error:", err.message));
client.on("message", (topic, message) => {
  const sub = topic.split("/").pop();
  try {
    const data = JSON.parse(message.toString());
    state.mqtt.lastMessageAt = Date.now();
    handlers[sub]?.(data);
  } catch (err) {
    console.error("Bad message on", topic, err.message);
  }
});

// ---------- blockchain ----------
let svk = null;
let svkAddress = null;
let polling = false;
const RECENT = 8;

async function pollChain() {
  if (polling) return;
  polling = true;
  try {
    const info = loadContractInfo();
    if (!svk || svkAddress !== info.address) {
      svk = createSmartVehicleKeyClient();
      svkAddress = info.address;
    }
    const { contract, provider } = svk;

    const [net, block, code] = await Promise.all([
      provider.getNetwork(),
      provider.getBlockNumber(),
      provider.getCode(contract.address),
    ]);
    if (code === "0x") {
      state.chain = {
        status: "no-contract",
        error: "No contract at this address. Run: npx hardhat run scripts/deploy.js --network localhost",
        address: contract.address,
        chainId: net.chainId,
        block,
      };
      return;
    }

    const [accessCount, odoCount, accessCheck, odoCheck] = await Promise.all([
      svk.getAccessLogCount(),
      svk.getOdometerCount(),
      svk.verifyAccessChain(VIN),
      svk.verifyOdometerChain(VIN),
    ]);

    const range = (n) => Array.from({ length: Math.min(RECENT, n) }, (_, i) => n - 1 - i);
    const recentAccess = await Promise.all(
      range(accessCount).map(async (i) => {
        const l = await contract.accessLogs(i);
        return {
          index: i,
          vin: l.vin,
          uid: l.uid,
          state: l.state,
          granted: l.granted,
          hash: l.logHash,
          blockTime: l.blockTime.toNumber(),
        };
      })
    );
    const recentOdo = await Promise.all(
      range(odoCount).map(async (i) => {
        const r = await contract.odometerRecords(i);
        return {
          index: i,
          vin: r.vin,
          km: r.odometerMeters.toNumber() / 1000,
          hash: r.odoHash,
          blockTime: r.blockTime.toNumber(),
        };
      })
    );

    // mark which live records are anchored on chain
    await Promise.all(
      [...state.taps.slice(-10), ...state.odometer.slice(-10)].map(async (item) => {
        item.anchored = await svk.isHashStored(item.hash);
      })
    );

    state.chain = {
      status: "online",
      error: null,
      address: contract.address,
      chainId: net.chainId,
      block,
      accessCount,
      odoCount,
      accessValid: accessCheck.valid,
      accessBrokenAt: accessCheck.brokenAt,
      odoValid: odoCheck.valid,
      odoBrokenAt: odoCheck.brokenAt,
      recentAccess,
      recentOdo,
      checkedAt: Date.now(),
    };
  } catch (e) {
    const unreachable = e.code === "NETWORK_ERROR" || e.code === "SERVER_ERROR" || /ECONNREFUSED/.test(e.message);
    state.chain = {
      status: "offline",
      error: unreachable
        ? 'Hardhat node not reachable. Start it with "npx hardhat node"'
        : e.reason || e.message || String(e),
    };
  } finally {
    polling = false;
  }
}
setInterval(pollChain, 3000);
pollChain();

// ---------- HTTP + SSE ----------
function snapshot() {
  const now = Date.now();
  const last = state.mqtt.lastMessageAt;
  const feed = !state.mqtt.connected ? "offline" : last === null ? "waiting" : now - last < 6000 ? "live" : "stale";
  return { now, feed, ...state, armed: now < state.vehicle.armedUntil };
}

const sseClients = new Set();
function broadcast() {
  if (sseClients.size === 0) return;
  const payload = `data: ${JSON.stringify(snapshot())}\n\n`;
  for (const res of sseClients) res.write(payload);
}
setInterval(broadcast, 1000);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}`);

  if (url.pathname === "/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }

  if (url.pathname === "/api/state") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify(snapshot()));
  }

  const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not found");
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(buf);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Smart Vehicle Key dashboard: http://${HOST}:${PORT}`);
});

process.on("SIGINT", () => {
  client.end(true);
  server.close(() => process.exit(0));
});
