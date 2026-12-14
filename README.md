# Photobooth Natal PPGT 2026

Photobooth kiosk untuk Christmas Celebration PPGT Klasis Makassar Timur 2026.

## Pengembangan lokal

Next.js dan API aplikasi berjalan di perangkat lokal. API dapat mengakses
Supabase lokal atau project Supabase hosted melalui `.env`; Next.js memuat
`.env` secara otomatis.

Jalankan UI hanya pada loopback:

```powershell
npm.cmd run dev -- --hostname 127.0.0.1
```

Buka `http://localhost:3000` dan periksa `http://localhost:3000/api/health`.
Health check memastikan database, event aktif, dan bucket dapat diakses.

`SUPABASE_URL`, `NEXT_PUBLIC_EVENT_ID`, dan `SUPABASE_SERVICE_ROLE_KEY` harus
tersedia di `.env`. Service-role key hanya dipakai di server; jangan beri
prefiks `NEXT_PUBLIC_` atau mengirim nilainya melalui chat. Contoh konfigurasi
lokal tersedia di `.env.example`.

## Supabase

Tabel `events`/`photos` menggunakan RLS dan bucket `photos` bersifat private.
Server memakai service-role key hanya di API route; browser tidak menerima key
tersebut.

Kolase JPEG dikompresi agar memenuhi batas bucket 1 MiB. Setelah upload
terkonfirmasi, unduhan API memakai signed URL yang singkat masa berlakunya.
Kode QR berisi signed URL Supabase—bukan alamat localhost—agar dapat dipindai
dari ponsel. Tautan membuka gambar di browser, bukan memulai unduhan otomatis;
tekan dan tahan gambar untuk menyimpannya ke perangkat. Setelah tiga foto,
aplikasi berpindah ke pratinjau kolase; tombol QR membuka dialog pemindaian.
QR berlaku 10 menit dan dapat diperbarui dari dialog.
Dalam development, salinan JPEG kualitas tinggi otomatis disimpan di
`archive_photo/` pada perangkat server lokal. Fitur ini tidak aktif di
production secara default karena filesystem hosting dapat bersifat sementara
atau read-only. Untuk mengaktifkannya secara sengaja pada server sendiri, set
`NEXT_PUBLIC_LOCAL_ARCHIVE_ENABLED=true`. Folder ini diabaikan Git. Nama file
menyertakan waktu lokal `HH-mm-ss-SSS` tanpa tanggal dan pengenal unik.
Menutup dialog QR mengosongkan sesi lokal dan memulai kembali dari foto pertama;
salinan arsip lokal dan salinan yang sudah diunggah tetap tersimpan.
File di `archive_photo/` tidak dihapus otomatis; kelola atau hapus arsip lokal
sesuai kebijakan acara.
Link unduhan ditolak setelah `events.retention_days`; penghapusan fisik otomatis
untuk objek dan metadata belum dijadwalkan, jadi nilai retensi belum menjadi
jaminan penghapusan data.

### Fallback

- Kolase diunggah ke Supabase; unduhan untuk pengguna hanya tersedia melalui QR
  Code. Arsip lokal hanya dijalankan jika fiturnya diaktifkan.
- Foto mentah hanya berada di memori selama sesi. Jika belum berhasil diunggah,
  muat ulang atau tutup halaman akan menghapus foto sementara.
- QR tersedia setelah upload terkonfirmasi. Jika upload gagal, buka dialog QR
  untuk mencoba menyimpan kolase online kembali.
- Kamera yang tidak tersedia atau izinnya ditolak menampilkan tindakan kembali
  ke setup; sesi tidak mengambil foto tanpa preview kamera aktif.

## Deployment

Aplikasi ini memerlukan server Next.js untuk menjalankan `/api/*`; jangan
deploy sebagai static export. Deploy ke Vercel atau platform Node.js yang
mendukung Next.js, lalu atur environment variables berikut untuk environment
Production (dan Preview jika digunakan):

| Variable | Nilai |
| --- | --- |
| `SUPABASE_URL` | Project URL Supabase, misalnya `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret/service-role key dari Supabase; server only |
| `SUPABASE_TARGET` | `hosted` |
| `NEXT_PUBLIC_EVENT_ID` | UUID event aktif pada tabel `public.events` |

Jangan set `NEXT_PUBLIC_LOCAL_ARCHIVE_ENABLED` untuk deployment online. Jangan
menaruh service-role key di variable `NEXT_PUBLIC_*`, kode frontend, atau
repository. Setelah mengubah environment variables di hosting, jalankan
redeploy agar build dan server memakai nilainya.

Siapkan project Supabase yang sama dengan URL dan key di atas:

1. Tautkan Supabase CLI ke project: `supabase link --project-ref <project-ref>`.
2. Terapkan skema dan bucket dari repository: `supabase db push`.
3. Ambil UUID event aktif dengan
   `select id from public.events where is_active = true;`, lalu set sebagai
   `NEXT_PUBLIC_EVENT_ID` di environment hosting.
4. Verifikasi `/api/health` pada domain deployment. Respons sehat harus
   menyatakan `database: "connected"`, `event: "active"`, dan
   `storage: "ready"`.

Migrasi membuat bucket private bernama `photos` dengan batas ukuran 1 MiB.
Endpoint upload mengharuskan event aktif dan membuat objek serta metadata foto
di Supabase Storage dan tabel `photos`. Bila upload gagal, periksa log route
server di hosting dan pastikan key, event ID, migrasi, serta bucket berasal dari
project Supabase yang sama.

## Status implementasi

- [x] Halaman acara dan setup kamera
- [x] Skema Supabase hosted dan bucket private
- [x] UI Next.js dengan health check database, event, dan bucket
- [x] Alur tiga jepretan, pratinjau foto besar, countdown, dan retake
- [x] Render kolase dengan frame Natal
- [x] Upload kolase dan unduhan melalui API Next.js
- [x] QR unduhan tamu dengan tautan bertanda tangan sementara
- [ ] Antrean offline dan panel operator

## Keamanan kiosk, cleanup, dan uji

- **PIN kiosk**: halaman `/setup` dan `/capture` meminta PIN; upload `/api/photos`
  hanya diterima dengan cookie sesi kiosk (12 jam, HttpOnly). Buat hash PIN:
  `node scripts/hash-pin.mjs <PIN>` lalu isi `KIOSK_PIN_HASH`. `SESSION_SECRET`
  (>= 32 karakter) wajib diset di Vercel.
- **Batas upload**: maksimal 20 unggahan/menit dan `events.max_photos` foto aktif.
- **Cleanup + keep-alive**: `vercel.json` menjadwalkan `/api/cron/cleanup` harian.
  Set `CRON_SECRET` di Vercel (dikirim otomatis sebagai Bearer). Job menghapus foto
  kedaluwarsa dan objek yatim, sekaligus menjaga project Supabase free tidak di-pause.
- **QR**: berisi `/p/<slug>` (tidak kedaluwarsa dalam 10 menit; server membuat signed URL
  baru saat dipindai, berlaku selama `retention_days`). Di localhost QR tetap memakai signed URL.
- **Uji**: `npm run build` lalu `node scripts/smoke-test.mjs` (tidak menulis ke Supabase).
- Variabel Vercel tambahan: `KIOSK_PIN_HASH`, `SESSION_SECRET`, `CRON_SECRET`.
- **Saklar PIN kiosk**: PIN hanya aktif jika KIOSK_AUTH_ENABLED=true. Tanpa variabel ini (default), /setup, /capture, dan upload terbuka tanpa PIN.
