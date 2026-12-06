# Photobooth Natal PPGT 2026

Photobooth kiosk untuk Christmas Celebration PPGT Klasis Makassar Timur 2026.

## UI localhost dengan API Supabase

Next.js dan API aplikasi berjalan di perangkat lokal; tidak perlu deploy UI
atau menjalankan Docker. API lokal mengakses project Supabase hosted melalui
`.env`. Next.js memuat `.env` secara otomatis; `.env.local` tidak digunakan.

Jalankan UI hanya pada loopback:

```powershell
npm.cmd run dev -- --hostname 127.0.0.1
```

Buka `http://localhost:3000` dan periksa `http://localhost:3000/api/health`.
Health check memastikan database dan event aktif dapat dibaca.

`SUPABASE_URL`, `NEXT_PUBLIC_EVENT_ID`, dan `SUPABASE_SERVICE_ROLE_KEY` harus
tersedia di `.env`. Service-role key hanya dipakai di server; jangan beri
prefiks `NEXT_PUBLIC_` atau mengirim nilainya melalui chat.

## Supabase

Project hosted `Photo Storage` (`skdzxwnugltcboqorodd`, Singapore) sudah
ditautkan dan migrasi skema awal telah diterapkan. Tabel `events`/`photos`
menggunakan RLS dan bucket `photos` bersifat private. Server lokal memakai
service-role key hanya di API route; browser tidak menerima key tersebut.

Kolase JPEG dikompresi agar memenuhi batas bucket 1 MiB. Setelah upload
terkonfirmasi, unduhan API memakai signed URL yang singkat masa berlakunya.
Kode QR berisi signed URL Supabase—bukan alamat localhost—agar dapat dipindai
dari ponsel. Tautan membuka gambar di browser, bukan memulai unduhan otomatis;
tekan dan tahan gambar untuk menyimpannya ke perangkat. Setelah tiga foto,
aplikasi berpindah ke pratinjau kolase; tombol QR membuka dialog pemindaian.
QR berlaku 10 menit dan dapat diperbarui dari dialog.
Saat kolase diselesaikan, salinan JPEG kualitas tinggi otomatis disimpan di
`archive_photo/` pada perangkat server lokal. Folder ini diabaikan Git agar
foto acara tidak ikut masuk ke commit. Nama file menyertakan waktu lokal
`HH-mm-ss-SSS` tanpa tanggal dan pengenal unik untuk mencegah bentrok nama.
Menutup dialog QR mengosongkan sesi lokal dan memulai kembali dari foto pertama;
salinan arsip lokal dan salinan yang sudah diunggah tetap tersimpan.
File di `archive_photo/` tidak dihapus otomatis; kelola atau hapus arsip lokal
sesuai kebijakan acara.
Link unduhan ditolak setelah `events.retention_days`; penghapusan fisik otomatis
untuk objek dan metadata belum dijadwalkan, jadi nilai retensi belum menjadi
jaminan penghapusan data.

### Fallback

- Hasil akhir otomatis disimpan di `archive_photo/` dan diunggah ke Supabase;
  unduhan untuk pengguna hanya tersedia melalui QR Code.
- Jika penyimpanan lokal gagal, pratinjau menampilkan pesan kegagalan. Tidak ada
  unduhan lokal atau tindakan simpan ulang manual di UI.
- Foto mentah hanya berada di memori selama sesi. Kolase final tetap masuk ke
  `archive_photo/` meski upload Supabase gagal; jika belum difinalkan, muat ulang
  atau tutup halaman akan menghapus foto sementara.
- QR tersedia setelah upload terkonfirmasi. Jika upload gagal, buka dialog QR
  untuk mencoba menyimpan kolase online kembali.
- Kamera yang tidak tersedia atau izinnya ditolak menampilkan tindakan kembali
  ke setup; sesi tidak mengambil foto tanpa preview kamera aktif.

## Status implementasi

- [x] Halaman acara dan setup kamera
- [x] Skema Supabase hosted dan bucket private
- [x] UI lokal dengan koneksi hosted eksplisit dan health check read-only
- [x] Alur tiga jepretan, pratinjau foto besar, countdown, dan retake
- [x] Render kolase dengan frame Natal
- [x] Upload kolase dan unduhan melalui API lokal
- [x] QR unduhan tamu dengan tautan bertanda tangan sementara
- [ ] Antrean offline dan panel operator
