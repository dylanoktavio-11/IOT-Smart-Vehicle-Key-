# UI Design System: Smart Vehicle Key (Lagoon 3-Page Edition)

## 0. Local Visual References & Override Rules
Gunakan file gambar di `docs/references/` sebagai patokan visual bersama aturan di dokumen ini:
- **`docs/references/layout-dashboard.png`:** Tiru struktur visual, proporsi sidebar kiri, top search bar, kartu hero vertikal tinggi dengan 2x2 KPI di atas dan gambar mobil sedikit overlap ke bawah, gaya kurva grafik lembut, serta kebersihan padding/border-radius.
  - **OVERRIDE:** Jangan tiru warna ungu/pink atau menu bisnis mobil (`Sell Cars`, `Buy Cars`, `Booking`). Ganti seluruh konten menjadi 3 halaman SPA Smart Vehicle Key (`#cockpit`, `#security`, `#ledger`) sesuai Bagian 3 & 4 di bawah.
- *Gunakan transisi gradasi 4-stop Lagoon (`#03045E` -> `#0077B6` -> `#00B4D8` -> `#CAF0F8`) untuk Hero Vehicle Card, grafik, badge aktif, dan aksen utama.
- **`dashboard/public/assets/car-topdown.jpeg`:** Aset mobil produksi untuk Hero Vehicle Card di halaman `#cockpit` (menggantikan gambar mobil pada `layout-dashboard.png`).

### Aturan Hemat Token untuk Referensi Gambar
- Baca file gambar di `docs/references/` **HANYA saat membangun struktur layout & design system awal (Chat 1)** atau jika user secara eksplisit meminta inspeksi ulang.
- Pada tahap penambahan halaman atau logika data berikutnya (Chat 2 & 3), cukup ikuti CSS variables dan komponen yang sudah jadi di `dashboard/public/styles.css` tanpa membaca ulang gambar referensi.

## 1. Color Palette — Lagoon 4-Stop
Gunakan gaya automotive SaaS modern yang bersih, cerah, dan airy dengan palet **Lagoon**:
- `--lagoon-900: #03045E` — Deep Navy (Teks utama, top gradient Hero Card, teks/ikon menu aktif)
- `--lagoon-700: #0077B6` — Ocean Blue (Tombol aksi primer, mid gradient Hero Card, garis grafik utama)
- `--lagoon-500: #00B4D8` — Vivid Cyan (Bottom gradient Hero Card, indikator Live/Online, aksen aktif)
- `--lagoon-100: #CAF0F8` — Ice Lagoon (Latar badge aman, area fill grafik, hover state, flash animasi data baru)
- **Neutrals:**
  - Page canvas: `#F4F9FC`
  - Card & Sidebar surface: `#FFFFFF`
  - Subtle surface / inner box: `#EEF8FB`
  - Border: `#D9ECF4` | Border strong: `#9AD4E6`
  - Muted text: `#5C728A`
- **Semantic Status:**
  - Safe / Granted / Chain Valid / On-Chain: `#0D9488` (bg `#CCFBF1`) atau Lagoon cyan
  - Warning / Low Tire / Pending Anchor: `#D97706` (bg `#FEF3C7`)
  - Danger / Denied / Tamper / Tow / Crash / Broken Chain: `#C1121F` (bg `#FDECEE`)

## 2. Typography, Radius & Elevation
- **UI Font:** `"Plus Jakarta Sans", "Segoe UI Variable", system-ui, sans-serif` (wajib `font-variant-numeric: tabular-nums` pada angka telemetri & blok).
- **Mono Font:** `"JetBrains Mono", Consolas, monospace` untuk VIN, UID NFC, alamat kontrak, dan hash SHA-256.
- **Border Radius:** `20px` (Hero Vehicle Card), `16px` (kartu standar), `10px` (input/baris/tile), `999px` (pill/badge).
- **Shadow:** `0 6px 24px rgba(3, 4, 94, 0.06)` pada kartu; tanpa efek neon berlebih.

## 3. Global Persistent Shell (Tampil di Semua Halaman)
1. **Left Sidebar (`230px`, latar `#FFFFFF`, drawer/collapse di `<1024px`):**
   - Brand Header: Ikon kunci/mobil (`#03045E` + `#00B4D8`) + teks `SmartKey`.
   - 3 Menu Navigasi Utama (SPA view switcher via hash URL):
     - `#cockpit` — **Vehicle Cockpit** *(default active)*
     - `#security` — **Location & Security**
     - `#ledger` — **Blockchain Ledger**
   - Active State Menu: latar `rgba(202, 240, 248, 0.45)`, teks `#03045E` bold, bar aksen kiri `3px` `#0077B6`.
   - Bottom Status Widget: Indikator dot live untuk `MQTT Broker` dan `EVM Node` (`Online`/`Offline`).
2. **Top Header Bar (`68px`, latar `#FFFFFF`, sticky):**
   - Kiri: Global Search Bar (`Search UID, hash, VIN, or alert...`) + tombol Clear + badge jumlah hasil yang bekerja di halaman aktif (atau menampilkan jumlah match lintas halaman).
   - Kanan:
     - Status Feed Pill (`Live` / `Waiting` / `Stale` / `Offline` dengan dot berdenyut saat `live`).
     - Live Block Pill (`Block #...` yang menampilkan flash animasi `#CAF0F8` setiap angka `chain.block` bertambah).
     - VIN Chip (`SVK1234567890ABCD`).
     - Alert Bell Button (menampilkan badge merah jumlah alert `danger`; klik langsung pindah ke `#security`).
3. **System Diagnostic Banner:**
   - Muncul otomatis tepat di bawah Topbar jika `!mqtt.connected`, `feed === "waiting" | "stale"`, atau `chain.status !== "online"` dengan pesan instruksi yang jelas.

---

## 4. Page Specifications (3 SPA Views)

### Page 1: `#cockpit` — Vehicle Cockpit (Adaptasi Layout Referensi Dashboard)
Grid utama: `grid-template-columns: 360px 1fr`, `gap: 20px` (1 kolom di `<1024px`).

- **Kolom Kiri — Hero Vehicle Card (Kartu Vertikal Tinggi):**
  - Background: `linear-gradient(180deg, #03045E 0%, #0077B6 52%, #00B4D8 100%)`, teks putih.
  - Bagian Atas (Grid 2x2 KPI):
    1. `Speed` (`<speed> km/h`)
    2. `Odometer` (`<odometerKm> km`)
    3. `Vehicle Mode` (`PARK` / `DRIVE` / `TOW` / `ARMED` dalam pill kontras)
    4. `GNSS Fix` (`<satellites> Sats • <heading>°`)
  - Bagian Bawah (Visual Mobil & TPMS):
    - Tampilkan `<img src="assets/car-topdown.png" alt="Vehicle top-down view">` menghadap vertikal ke atas, beri drop-shadow halus, dan biarkan bagian bawah mobil sedikit keluar/overlap (`margin-bottom: -24px`) sesuai gaya referensi.
    - 4 chip TPMS melayang rapi di keempat sudut roda (`FL`, `FR`, `RL`, `RR` menampilkan nilai `psi`; berubah merah `#C1121F` jika `level` = `low`/`critical`).
- **Kolom Kanan (3 Susunan Vertikal):**
  1. **Telemetry Activity Card (Full Width):**
     - Header: Judul `Telemetry Activity` + mini-tab pill `Speed Trend` | `G-Force (IMU)`.
     - Grafik SVG kurva area-fill Lagoon (stroke `#0077B6`, fill gradient `#00B4D8` ke transparan, highlight indikator vertikal di titik terbaru) + nilai terkini di kanan atas.
  2. **Split 2 Kolom Sejajar (`1fr 1fr`, `gap: 20px`):**
     - **Kiri — Security & NFC Quick Status:** Menampilkan ringkasan 1 tap NFC terbaru (UID, status `Granted`/`Denied`, `Pending`/`On-Chain`) + status `Security Guard` (aman atau peringatan aktif) + tombol link `Open Security ->` menuju `#security`.
     - **Kanan — Live Hardware Sensors:** Daftar 6 subsistem dengan indikator centang/dot status & nilai ringkas (`GNSS/GPS`, `PN532 NFC`, `MPU6050 IMU`, `TPMS CAN Bus`, `MQTT TLS`, `EVM Contract`) + tombol `#0077B6` `Inspect Ledger` menuju `#ledger`.
  3. **Latest Ledger Snapshot Card (Full Width):**
     - Header: `Recent On-Chain Activity` + badge status integritas `Access Chain` & `Odometer Chain` + tombol `View Full Ledger ->` ke `#ledger`.
     - Tabel ringkas menampilkan 4 record terbaru dari `chain.recentAccess` atau `chain.recentOdo` dengan tombol Copy Hash.

### Page 2: `#security` — Location & Security
- **Baris 1 (Split `1.35fr 1fr`, `gap: 20px`):**
  - **Live GPS & Route Map Card:** Canvas SVG peta rute ukuran lega (latar cartographic clean tanpa grid berat, garis trail gradien Lagoon, marker kendaraan + panah heading, scale bar), floating badge `Satellites` & `Heading`, koordinat presisi, tombol `Copy Coords`, dan `Open Google Maps`.
  - **MPU6050 Motion & Impact Monitor:** Angka besar `accelG` (`g`), `Chassis Pitch Tilt`, bar meter kapsul (`0.0 g` sampai `4.0 g crash`), badge kondisi (`Steady` / `Vibration` / `Shock` / `Crash`), status mode sensitivitas parkir (`Standard 0.4 g` vs `Armed 0.2 g 30s`), dan sparkline 90 detik terakhir.
- **Baris 2 — NFC Smart Key & Access Feed:**
  - Kartu sorotan tap terbaru lengkap dengan *progress stepper*: `Tap Detected` -> `SHA-256 Verified` -> `Anchored On-Chain` + tombol `Copy Hash`.
  - Grid/list riwayat `taps[]` dengan filter button `All` | `Granted` | `Denied`, menampilkan badge status verifikasi & `Pending`/`On-Chain`.
- **Baris 3 — Security & Safety Alerts:**
  - Daftar lengkap `alerts[]` dengan filter `All` | `Critical` (`level === "danger"`), menampilkan timestamp, level badge, judul, dan detail insiden.

### Page 3: `#ledger` — Blockchain Ledger & Proof-of-History
- **Baris 1 — 4 Kartu KPI Blockchain (`repeat(4, 1fr)`, responsif 2/1 kolom):**
  1. `Block Height` (`chain.block` + `Chain ID`)
  2. `Access Chain Integrity` (`Valid` / `Broken at #...` + `accessCount` records)
  3. `Odometer Chain Integrity` (`Valid` / `Broken at #...` + `odoCount` records)
  4. `Anchoring Sync` (jumlah record `Anchored` vs `Pending` dari stream live)
- **Baris 2 — Live Odometer Proof-of-History Stream:**
  - Kartu horizontal/grid menampilkan `odometer[]` terbaru (checkpoint tiap 10 detik), lengkap dengan status `Chain Verified` / `Tamper Rejected`, deteksi rollback, hash + Copy button, dan transisi badge `Pending` -> `On-Chain`.
- **Baris 3 — Immutable On-Chain Records Card:**
  - Tab switcher: `On-Chain Access Logs (count)` | `On-Chain Odometer (count)`.
  - Tabel Access: `Record #`, `Block Time`, `NFC Key UID`, `Vehicle State`, `Authorization`, `Stored SHA-256 Hash` (+ Copy).
  - Tabel Odometer: `Record #`, `Block Time`, `VIN`, `Recorded Distance (km & m)`, `Stored SHA-256 Hash` (+ Copy).
- **Baris 4 — Smart Contract Diagnostics:**
  - Grid info: `Chain ID`, `Block Height`, `Smart Contract Address` (+ Copy Address), `Access Chain Status`, `Odometer Chain Status`, `MQTT Telemetry Topic` (`smart-vehicle-key-demo/vehicle-001/#`).

---

## 5. Real-Time Update & Animation Rules (WAJIB)
- **Anti-Flicker:** Bandingkan teks/HTML sebelum mengganti DOM pada update SSE 1 detik agar interaksi hover, scroll tabel, dan klik tombol tidak terganggu.
- **Live Blockchain Flash:** Simpan `prevBlock`, `prevAccessCount`, `prevOdoCount`, serta `Set` hash yang sudah terlihat. Setiap kali `chain.block` naik atau record on-chain baru masuk, picu kelas CSS `.flash-new` (animasi latar `#CAF0F8` -> transparan selama `1.2s`) pada Block Pill dan baris/kartu terbaru.
- **Pending -> On-Chain Transition:** Saat item di `taps[]` atau `odometer[]` berubah dari `anchored: false` menjadi `anchored: true`, tampilkan perubahan badge ke `On-Chain` disertai pulse lembut.
- **Clipboard Toast:** Setiap tombol Copy (Hash, VIN, Contract Address, Coords) menampilkan toast mengambang di bawah layar selama 1.8 detik.