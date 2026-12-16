# SSE Data Contract (`GET /events` & `GET /api/state`)

Server: `http://127.0.0.1:3000`
- Broadcast SSE `/events`: setiap `1000ms` (JSON payload pada `event.data`)
- Polling Smart Contract: setiap `3000ms` (mengambil `RECENT = 8` record terbaru)
- MQTT Topic: `smart-vehicle-key-demo/vehicle-001/#` | VIN default: `SVK1234567890ABCD`

## Payload Schema
```json
{
  "now": 1733800000000,
  "feed": "offline | waiting | live | stale",
  "armed": false,
  "mqtt": {
    "connected": true,
    "lastMessageAt": 1733799999000
  },
  "vehicle": {
    "vin": "SVK1234567890ABCD",
    "ignition": true,
    "speed": 42.5,
    "heading": 135,
    "lat": -6.2,
    "lon": 106.8,
    "satellites": 9,
    "accel": { "x": 0.02, "y": -0.01, "z": 1.0 },
    "accelG": 1.0,
    "pitch": 1.1,
    "tires": {
      "FL": { "kpa": 322.0, "psi": 32.0, "level": "ok | low | critical" },
      "FR": { "kpa": 322.0, "psi": 32.0, "level": "ok | low | critical" },
      "RL": { "kpa": 322.0, "psi": 32.0, "level": "ok | low | critical" },
      "RR": { "kpa": 322.0, "psi": 32.0, "level": "ok | low | critical" }
    },
    "odometerKm": 12450.325,
    "towing": false,
    "armedUntil": 0
  },
  "history": {
    "speed": [0, 12, 25],
    "g": [1.0, 1.02, 0.99],
    "track": [[-6.2, 106.8]]
  },
  "taps": [
    {
      "at": "ISO-8601",
      "uid": "04:A1:B2:C3",
      "state": "IGNITION_OFF | IGNITION_ON",
      "granted": true,
      "verified": true,
      "reason": null,
      "hash": "64-char-sha256",
      "anchored": true
    }
  ],
  "odometer": [
    {
      "at": "ISO-8601",
      "km": 12450.325,
      "verified": true,
      "reason": null,
      "hash": "64-char-sha256",
      "anchored": true
    }
  ],
  "alerts": [
    {
      "id": 1,
      "at": "ISO-8601",
      "level": "ok | warn | danger",
      "title": "Towing suspected",
      "detail": "Moving 12 km/h with ignition off"
    }
  ],
  "chain": {
    "status": "connecting | online | no-contract | offline",
    "error": null,
    "address": "0x...",
    "chainId": 31337,
    "block": 15,
    "accessCount": 4,
    "odoCount": 12,
    "accessValid": true,
    "accessBrokenAt": 0,
    "odoValid": true,
    "odoBrokenAt": 0,
    "recentAccess": [
      { "index": 3, "vin": "...", "uid": "04:A1:B2:C3", "state": "IGNITION_OFF", "granted": true, "hash": "...", "blockTime": 1733799990 }
    ],
    "recentOdo": [
      { "index": 11, "vin": "...", "km": 12450.325, "hash": "...", "blockTime": 1733799990 }
    ],
    "checkedAt": 1733799999000
  }
}