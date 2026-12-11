# Project Specification: IoT Smart Vehicle Key

## Overview
Sistem Smart Vehicle Key (Kelompok Zoom) mengubah smartphone/kartu NFC menjadi kunci digital sekaligus dashboard analitik kendaraan berbasis 5-Layer IoT Architecture yang terhubung dengan EVM Smart Contract (`SmartVehicleKey.sol`).

## 5-Layer Architecture & Hardware
1. **Perception Layer (Sensors):**
   - **GNSS/GPS (Integrated):** Koordinat real-time (Lat/Lon), kecepatan (km/h), heading, dan jumlah satelit.
   - **NFC Reader (PN532):** Pembacaan tap kartu/HP NFC sebagai akses kunci fisik cadangan.
   - **IMU Accelerometer & Gyroscope (MPU6050):** Deteksi getaran parkir (tampering), kemiringan/derek (towing), dan benturan kecelakaan (crash).
   - **TPMS (via CAN Bus):** Sensor tekanan absolut 4 ban (`FL`, `FR`, `RL`, `RR`), dikonversi dari kPa absolut ke gauge PSI.
2. **Edge Layer:** Quectel EG915U (OpenCPU ARM Cortex) dengan akselerasi kriptografi hardware (TLS 1.3, AES, RSA) untuk verifikasi lokal dan pembuatan hash SHA-256.
3. **Network Layer:** Jarak jauh 4G LTE Cat 1 (MQTT over TLS 1.3) & jarak dekat offline BLE 5.2 (AoA/AoD) / NFC.
4. **Middleware & Blockchain Layer:** Cloud MQTT Broker + EVM Solidity Smart Contract (`SmartVehicleKey.sol`).
5. **Application Layer:** Dashboard web 3 halaman (`Vehicle Cockpit`, `Location & Security`, `Blockchain Ledger`).

## 3 Core Blockchain Modules
- **Access Logs (Immutable Audit Trail):** Hash SHA-256 berantai berisi UID, VIN, timestamp, vehicle state, dan status granted/denied.
- **Digital Key Authorization:** Validasi hak akses kunci digital; tap tidak sah memicu mode pengamanan tinggi (`ARMED` 30 detik).
- **Vehicle Proof-of-History (Odometer):** Checkpoint hash berantai jarak tempuh untuk mencegah manipulasi/rollback odometer.

## Backend Architecture Constraint
- `dashboard/server.js` berjalan lokal di `http://127.0.0.1:3000` sebagai **read-only observer**.
- `processor.js` adalah satu-satunya writer ke blockchain. Frontend hanya membaca state dari SSE `/events`.