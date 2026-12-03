const mqtt = require("mqtt");
const crypto = require("crypto");
const { getSmartVehicleKeyContract } = require("./src/contractClient");

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

// MQTT config
const BROKER_URL = "mqtt://broker.hivemq.com";
const BASE_TOPIC = "smart-vehicle-key-demo/vehicle-001";

const AUTHORIZED_UIDS = new Set(["04:A1:B2:C3", "04:D4:E5:F6"]);

const CRASH_G = 4.0;
const IMPACT_G = 2.0;
const TOW_SPEED_KMH = 5;
const TOW_PITCH_DEG = 10;
const PSI_LOW = 28;
const PSI_CRITICAL = 20;
const ATM_KPA = 101.325;
const KPA_TO_PSI = 0.145038;

const client = mqtt.connect(BROKER_URL, {
  connectTimeout: 10_000,
  reconnectPeriod: 2_000,
});

const state = {
  ignition: false,
  lat: null,
  lon: null,
  satellites: null,
  speed: 0,
  heading: 0,
  accelG: 1,
  pitch: 0,
  tires: null,
  tireLevels: {},
  towAlert: false,
  armedUntil: 0,
  lastLogHash: null,
  lastOdoHash: null,
  odometerKm: null,
};

// ---- TX queue to avoid nonce issues ----
let txQueue = Promise.resolve();
function enqueueTx(fn) {
  txQueue = txQueue.then(fn).catch((err) => {
    console.error("❌ Blockchain tx failed:", err.reason || err.message || err);
  });
  return txQueue;
}

async function storeAccessLogOnChain(data) {
  const { contract } = getSmartVehicleKeyContract();
  const payload = {
    vin: data.vin,
    uid: data.uid,
    state: data.state,
    prevHash: data.prevHash,
    logHash: data.logHash,
  };

  console.log("📌 Using contract:", contract.address);
  console.log("🚀 Sending access log to blockchain:", payload);

  // storeAccessLog(vin, uid, state, prevHash, logHash)
  const tx = await contract.storeAccessLog(
    payload.vin,
    payload.uid,
    payload.state,
    payload.prevHash,
    payload.logHash
  );
  console.log("✅ Access log TX sent:", tx.hash);

  const receipt = await tx.wait(1);
  console.log("⛏️ TX mined block:", receipt.blockNumber, "status:", receipt.status);
}

async function storeOdometerOnChain(data) {
  const { contract } = getSmartVehicleKeyContract();
  const odometerMeters = Math.round(Number(data.odometerKm) * 1000);
  const payload = {
    vin: data.vin,
    odometerMeters,
    prevHash: data.prevHash,
    odoHash: data.odoHash,
  };

  console.log("📌 Using contract:", contract.address);
  console.log("🚀 Sending odometer record to blockchain:", payload);

  // storeOdometer(vin, odometerMeters, prevHash, odoHash)
  const tx = await contract.storeOdometer(
    payload.vin,
    payload.odometerMeters,
    payload.prevHash,
    payload.odoHash
  );
  console.log("✅ Odometer TX sent:", tx.hash);

  const receipt = await tx.wait(1);
  console.log("⛏️ TX mined block:", receipt.blockNumber, "status:", receipt.status);
}

// ---------- helpers ----------
const time = () => new Date().toLocaleTimeString("id-ID");
const compass = (deg) =>
  ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
const mapsLink = () => `https://maps.google.com/?q=${state.lat},${state.lon}`;
const notify = (msg) => console.log(`\n🚨 [${time()}] ${msg}\n`);

// Verify a hash-chained record: recompute the hash, then check the link to the previous record
function verifyChain(fields, claimedHash, prevHash, lastKnownHash) {
  const recomputed = sha256([...fields, prevHash].join("|"));
  if (recomputed !== claimedHash) {
    return { ok: false, reason: "hash mismatch (data was modified)" };
  }
  if (lastKnownHash !== null && prevHash !== lastKnownHash) {
    return { ok: false, reason: "chain broken (missing or reordered log)" };
  }
  return { ok: true };
}

// ---------- processing logic ----------
function checkTowing() {
  const towing = !state.ignition && state.speed > TOW_SPEED_KMH;

  if (towing && !state.towAlert) {
    state.towAlert = true;
    const lifted =
      state.pitch > TOW_PITCH_DEG ? `, vehicle tilted ${state.pitch.toFixed(0)}°` : "";
    notify(
      `TOWING SUSPECTED: moving ${state.speed} km/h with ignition OFF${lifted}. Location: ${mapsLink()}`
    );
  }
  if (!towing) state.towAlert = false;
}

const handlers = {
  // Ignition state (from CAN bus)
  status(d) {
    state.ignition = Boolean(d.ignition);
    checkTowing();
  },

  // GNSS/GPS
  gnss(d) {
    state.lat = d.lat;
    state.lon = d.lon;
    state.speed = d.speedKmh;
    state.heading = d.headingDeg;
    state.satellites = d.satellites;
    checkTowing();
  },

  // MPU6050 accelerometer & gyroscope
  imu(d) {
    const { x, y, z } = d.accel;
    const g = Math.hypot(x, y, z);
    state.accelG = g;
    state.pitch = (Math.atan2(x, Math.hypot(y, z)) * 180) / Math.PI;

    const armed = Date.now() < state.armedUntil;
    const parkedLimit = armed ? 0.2 : 0.4; // more sensitive after a denied NFC tap

    if (g >= CRASH_G) {
      notify(
        `CRASH SUSPECTED: impact ${g.toFixed(1)} g. Notify owner and emergency contact. Location: ${mapsLink()}`
      );
    } else if (g >= IMPACT_G) {
      console.log(`⚠️  [${time()}] Strong shock detected: ${g.toFixed(2)} g`);
    } else if (!state.ignition && Math.abs(g - 1) > parkedLimit) {
      notify(
        `Unusual vibration while parked (${g.toFixed(2)} g): possible tampering or break-in`
      );
    }
    checkTowing();
  },

  // PN532 NFC reader
  nfc(d) {
    const check = verifyChain(
      [d.uid, d.vin, d.time, d.state],
      d.logHash,
      d.prevHash,
      state.lastLogHash
    );
    state.lastLogHash = d.logHash; // resync so one failure does not repeat forever

    if (!check.ok) {
      return notify(`ACCESS LOG INTEGRITY FAILURE: ${check.reason}. Tap rejected.`);
    }
    console.log(`🔐 [${time()}] Access log verified, SHA-256 ${d.logHash.slice(0, 16)}...`);

    if (AUTHORIZED_UIDS.has(d.uid)) {
      console.log(`✅ [${time()}] NFC ${d.uid}: ACCESS GRANTED, door unlocked (backup key)`);
    } else {
      state.armedUntil = Date.now() + 30_000;
      notify(
        `NFC ${d.uid}: ACCESS DENIED. Warning alert triggered, MPU6050 armed for 30 s, incident flagged`
      );
    }

    // auto-store verified access log (authorized & denied incidents) on-chain
    enqueueTx(() => storeAccessLogOnChain(d));
  },

  // TPMS via CAN bus (absolute pressure sensor)
  tpms(d) {
    state.tires = {};
    for (const [pos, absKpa] of Object.entries(d.pressureKpa)) {
      const psi = (absKpa - ATM_KPA) * KPA_TO_PSI; // absolute -> gauge pressure
      state.tires[pos] = { kpa: absKpa, psi };

      const level = psi < PSI_CRITICAL ? "CRITICAL" : psi < PSI_LOW ? "LOW" : "OK";
      const previous = state.tireLevels[pos] ?? "OK";
      if (level !== previous) {
        state.tireLevels[pos] = level;
        if (level === "OK") console.log(`✅ [${time()}] Tire ${pos} pressure back to normal`);
        else notify(`Tire ${pos} pressure ${level}: ${psi.toFixed(1)} psi`);
      }
    }
  },

  // Odometer proof-of-history
  odometer(d) {
    const check = verifyChain(
      [d.vin, d.odometerKm, d.time],
      d.odoHash,
      d.prevHash,
      state.lastOdoHash
    );
    state.lastOdoHash = d.odoHash;

    if (!check.ok) {
      return notify(`ODOMETER INTEGRITY FAILURE: ${check.reason}`);
    }
    if (state.odometerKm !== null && d.odometerKm < state.odometerKm) {
      return notify(`ODOMETER ROLLBACK: ${state.odometerKm} km -> ${d.odometerKm} km`);
    }
    state.odometerKm = d.odometerKm;
    console.log(
      `🔐 [${time()}] Odometer verified (${d.odometerKm} km), SHA-256 ${d.odoHash.slice(0, 16)}...`
    );

    // auto-store verified odometer proof-of-history on-chain
    enqueueTx(() => storeOdometerOnChain(d));
  },
};

// ---------- dashboard (every 5 seconds) ----------
function printDashboard() {
  if (state.lat === null) return; // wait for the first GNSS data

  const tire = (pos) =>
    state.tires?.[pos] ? `${state.tires[pos].psi.toFixed(1)} psi` : "-";

  console.log("\n" + "=".repeat(56));
  console.log(`🚘 SMART VEHICLE KEY DASHBOARD  ${time()}`);
  console.log("=".repeat(56));
  console.log(`🔑 Ignition : ${state.ignition ? "ON" : "OFF"}`);
  console.log(
    `📍 Location : ${state.lat.toFixed(6)}, ${state.lon.toFixed(6)} (${state.satellites} satellites)`
  );
  console.log(`🧭 Motion   : ${state.speed} km/h, heading ${state.heading}° ${compass(state.heading)}`);
  console.log(`📳 IMU      : ${state.accelG.toFixed(2)} g, tilt ${state.pitch.toFixed(1)}°`);
  console.log(`🛞 TPMS     : FL ${tire("FL")} | FR ${tire("FR")} | RL ${tire("RL")} | RR ${tire("RR")}`);
  console.log(
    `📏 Odometer : ${state.odometerKm ?? "-"} km (hash ${state.lastOdoHash?.slice(0, 12) ?? "-"}...)`
  );
  console.log("=".repeat(56));
}
setInterval(printDashboard, 5000);

// ---------- MQTT ----------
client.on("connect", () => {
  console.log("✅ Backend connected to MQTT broker:", BROKER_URL);

  client.subscribe(`${BASE_TOPIC}/#`, (err) => {
    if (err) console.error("❌ Subscribe error:", err.message);
    else console.log("👂 Backend listening on topic:", `${BASE_TOPIC}/#`);
  });
});

client.on("message", (topic, message) => {
  const sub = topic.split("/").pop(); // gnss, imu, nfc, tpms, odometer, status
  try {
    const raw = message.toString();
    const data = JSON.parse(raw);
    handlers[sub]?.(data);
  } catch (err) {
    console.error("❌ Error processing message on", topic, ":", err.message);
    console.error("Raw message:", message.toString());
  }
});

client.on("reconnect", () => console.log("🔄 Reconnecting to broker..."));
client.on("error", (err) => console.error("❌ MQTT error:", err.message));
client.on("close", () => console.log("🔌 Connection closed"));
