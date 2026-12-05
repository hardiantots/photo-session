# Photobooth Natal PPGT 2026

Photobooth kiosk untuk Christmas Celebration PPGT Klasis Makassar Timur 2026.
Implementasi mengikuti profil **cloud-first dengan backup lokal** untuk venue
yang mengandalkan hotspot seluler.

## Menjalankan aplikasi

```powershell
npm.cmd run dev
```

Buka `http://localhost:3000`. Halaman `/setup` meminta izin kamera; akses kamera
browser hanya tersedia melalui HTTPS atau localhost. Jangan gunakan kamera uji
ini sebagai bukti kesiapan acara sebelum DSLR/capture card dan perangkat venue
diuji langsung.

## Menyiapkan Supabase

1. Proyek terpilih berada di region Singapore.
2. Autentikasi dan tautkan CLI ke project ref `skdzxwnugltcboqorodd`, lalu
   terapkan migrasi:

   ```powershell
   npx.cmd supabase login
   npx.cmd supabase link --project-ref skdzxwnugltcboqorodd
   npx.cmd supabase db push
   ```

3. Isi `.env.local` berdasarkan `.env.example`. `SUPABASE_SERVICE_ROLE_KEY`
   hanya boleh dipakai di server; jangan pernah memberi prefiks
   `NEXT_PUBLIC_` atau mengirimkannya ke browser.
4. Verifikasi bucket `photos` berstatus private dan kebijakan RLS aktif tanpa
   akses langsung untuk role `anon` atau `authenticated`.

Migrasi saat ini menyiapkan tabel event/foto dan bucket privat. Endpoint aman
untuk reservasi foto, signed upload URL, finalisasi unggahan, serta pembersihan
retensi akan dibuat pada tahap berikutnya sebelum koneksi database dipakai
oleh aplikasi.

## Tahapan implementasi

- [x] Fondasi Next.js dan bahasa visual event
- [x] Setup awal dan preview kamera browser
- [x] Migrasi awal skema Supabase dan bucket privat
- [ ] State machine booth, countdown, dan retake
- [ ] Render kolase dari frame asli dan kalibrasi slot
- [ ] Upload aman, QR, dan halaman unduh tamu
- [ ] Antrean offline, panel operator, dan gladi perangkat nyata

Proyek `Photo Storage` (`skdzxwnugltcboqorodd`, Singapore) sudah ditautkan.
Migrasi `202612050001_initial_schema.sql` sudah diterapkan dan diverifikasi:
tabel `events`/`photos` memakai RLS, bucket `photos` private, dan satu event
Natal sudah dibuat.

Nilai di `.env` masih kosong, jadi koneksi API aplikasi belum diaktifkan.
Isi URL, anon key, dan service-role key dari Supabase Dashboard langsung di
file lokal; jangan kirim secret lewat chat. `.env` diabaikan oleh Git.
