# Rizchess (online)

Catur online dengan bidak **Amazon** (menggantikan Menteri/Queen). HTML + CSS + JavaScript murni (tanpa build), multiplayer lewat **Supabase**.

## File
| File | Fungsi |
|---|---|
| `index.html`, `style.css`, `script.js` | UI, mode permainan, multiplayer |
| `engine.js` | Mesin catur (aturan klasik + Amazon) dan AI |
| `ai-worker.js` | AI di Web Worker (UI tetap halus) |
| `config.js` | **Isi URL & anon key Supabase di sini** |
| `supabase.sql` | Skema database + fungsi RPC (jalankan sekali) |
| `assets/` | Aset dari ZIP (sudah dioptimalkan ke WebP, ±1.8 MB) |
| `test/` | Uji mesin (perft), SQL, dan end-to-end |

## Pasang (±5 menit)
1. Buat project di https://supabase.com → **SQL Editor**. Jalankan **4 file di folder `sql/` satu per satu, berurutan** (New query → tempel isi file → Run): `01_…`, `02_…`, `03_…`, `04_…`. Jika sebelumnya sudah menjalankan 01–04 versi lama, cukup jalankan **`sql/05_migrasi_catur_biasa.sql`** sekali saja (menambah pilihan Catur Biasa di Privat Server). (Jangan tempel `supabase.sql` utuh: editor bisa memotong teks panjang. File itu hanya versi gabungan untuk `psql`.)
2. **Project Settings → API**: salin *Project URL* dan *anon/publishable key* ke `config.js`. (Jangan pakai service_role.)
3. **Realtime**: pastikan Realtime aktif dan "Allow public access" menyala (Project Settings → Realtime) — dipakai untuk siaran langkah & presence.
4. Upload semua file ke hosting statis (Netlify, Vercel, GitHub Pages, Cloudflare Pages). Buka lewat HTTPS.
   Lokal: `python3 -m http.server` lalu buka `http://localhost:8000`.

Tanpa langkah 1–3, mode **Latihan** tetap jalan; mode online menampilkan petunjuk setup.

## Aturan Amazon
- Posisi awal: Amazon menggantikan Queen (d1 / d8).
- Mode awal: diagonal (X), maks 3 kotak, tidak melompat; menangkap bidak pertama di jalurnya.
- Berhenti di baris terakhir lawan → evolusi permanen = Queen + Knight.
- Mengubah kotak awal/aturan: `engine.js` (`START_FEN_AMAZON`, generator langkah `genPseudo`).

## Cara kerja multiplayer
- Langkah disiarkan lewat Supabase Realtime (broadcast) dan disimpan ke tabel `chess_rooms` (dasar reconnect). Setiap klien memvalidasi langkah lawan dengan mesin yang sama.
- Reconnect: refresh/putus jaringan → pertandingan dimuat ulang dari server (langkah + jam).
- Matchmaking: antrean di DB (`chess_find_match`), rentang ELO melebar seiring waktu menunggu.
- ELO dihitung di server (K=40 untuk 20 game pertama, lalu 32). Hasil final butuh pengakuan pihak kalah atau klaim tak terbantah 20 detik.
- Tanpa login: ID pemain dibuat di perangkat. Tabel tidak bisa diakses langsung (RLS), hanya lewat fungsi RPC.

## Batasan jujur
- Tanpa akun, ID pemain bisa dipalsukan oleh pengguna yang berniat curang; hasil dua pihak yang berkolusi tidak bisa dicegah. Untuk kompetisi serius, tambahkan Supabase Auth.
- Validasi langkah dilakukan di klien (server hanya memeriksa format & giliran).

## Uji
`node test/engine.test.js` (perft + aturan Amazon). SQL dan end-to-end diuji dengan Postgres lokal + Playwright (`test/serve.js`, `test/e2e*.js`).

## Catatan versi terbaru
- Waktu: pilih kartu waktu (Blitz 3+2, Cepat 5, Santai 10, **Standar FIDE 15+10 – disarankan**, Klasik 30; Latihan juga punya Tanpa batas). Di bawah kartu ada penjelasan singkat cara jam bekerja. Berlaku untuk Ranked, Casual, Latihan, dan Privat Server.
- Privat Server punya pilihan jenis permainan: **Catur Amazon** atau **Catur Biasa** (aturan klasik dengan Menteri/Queen). Ranked/Casual/Latihan tetap Amazon.
- Chat: antar pemain (real-time lewat Supabase Realtime, tidak disimpan) dan dengan AI di mode Latihan. Balasan AI adalah pemahaman maksud berbasis aturan yang berjalan di perangkat (posisi, waktu, saran langkah dari mesin catur, aturan Amazon), bukan model bahasa eksternal.
- Intro "Menteri diganti Amazon" punya tombol "Jangan tampilkan lagi" (bisa diaktifkan lagi di Pengaturan).
