# Project: Smart Vehicle Key Dashboard (3-Page Lagoon SPA)

## Scope & Guardrails
- Fokus kerja HANYA di folder `dashboard/public/` (`index.html`, `styles.css`, `app.js`).
- DILARANG mengedit `dashboard/server.js`, script sensor MQTT, `processor.js`, atau Smart Contract Solidity.
- Gunakan pola **Single-Page Application (SPA)** di dalam satu `index.html` dengan 3 tampilan halaman (`#cockpit`, `#security`, `#ledger`) agar stream `new EventSource("/events")` tetap hidup tanpa reload saat berpindah menu.
- Gunakan gambar mobil `assets/car-topdown.png` pada Hero Vehicle Card (halaman Cockpit).
- Lakukan edit terarah per komponen/halaman; jangan menulis ulang seluruh file yang tidak terkait.

## Reference Files (Baca sesuai kebutuhan)
- Aturan desain Lagoon, layout 3 halaman & animasi real-time: `.agents/rules/ui-design.md`
- Kontrak payload JSON SSE `/events` & threshold sensor: `docs/data-contract.md`
- Ringkasan arsitektur IoT & Blockchain proyek: `docs/project-spec.md`
- Referensi visual layout (baca di Tahap 1 saja): `docs/references/layout-dashboard.png`
- Aset gambar mobil untuk UI (menggantikan gambar mobil di layout-dashboard.png): `dashboard/public/assets/car-topdown.jpeg`