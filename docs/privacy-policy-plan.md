# Plan: Vue Router dan halaman Privacy Policy di Uangku-Homepage

Disusun 26 Desember 2026. Status: tahap 1 dan 2 serta tes dikerjakan di branch `feat/privacy-policy`
(`Uangku-Homepage`), PR uangkuid/Uangku-Homepage#51 (belum di-merge atau di-deploy). Berbeda dari rencana: `vite-ssg` 28.3 (bukan
29), karena 29 butuh Node 24.15 ke atas.

Pekerjaan ini ada di repo **`Uangku-Homepage`**, bukan `Uangku-FE` (dokumen ini hanya dititipkan
di sini). Alasannya:

- Frame `Privacy Policy` di `Website.figcraft` ada di grup Landing dan memakai nav serta footer
  landing page (decision 053 di vault desain).
- `Uangku-FE` sudah memakai Vue Router; `Uangku-Homepage` belum.
- `Uangku-BE` sekarang me-redirect `/` ke `https://orata.id`, jadi landing page di-host terpisah.

## 1. Keputusan arsitektur

**Pakai `vue-router` + `vite-ssg`** (static site generation: HTML tiap route dibuat saat build,
mirip menyiapkan layout saat compile, bukan menyusunnya saat Activity dibuka).

| Opsi | Catatan |
|---|---|
| `vue-router` saja (SPA) | Paling sedikit perubahan, tapi HTML `/privacy-policy` kosong sampai JS jalan, title dan meta sama dengan home. Lemah untuk SEO, preview link, dan reviewer app store. |
| **`vue-router` + `vite-ssg`** (rekomendasi) | Menghasilkan `index.html` dan `privacy-policy.html` berisi teks lengkap, dengan meta sendiri. Landing page ikut dapat manfaat SEO. |
| Multi-page Vite tanpa router | Cukup untuk dua halaman statis, tapi tidak sesuai permintaan integrasi router. |

Versi yang dicek di npm: `vue-router` 5.7.7, `vite-ssg` 29.1.0 (peer: Vite 8, vue-router 5).
Build dengan kombinasi ini belum dicoba.

URL tetap satu, `/privacy-policy`, untuk dua bahasa; toggle bahasa bekerja seperti sekarang.
HTML hasil build berbahasa Indonesia.

## 2. Langkah

### Tahap 1: router dan SSG (tanpa perubahan tampilan)

1. Tambah `vue-router`, `vite-ssg`. Script `build` menjadi `vue-tsc -b && vite-ssg build`.
2. `src/router.ts`: route `/` (HomePage) dan `/privacy-policy` (PrivacyPolicyPage, lazy).
3. `src/pages/HomePage.vue`: pindahkan susunan section dari `App.vue`. `App.vue` berisi
   `Header`, `<RouterView>`, `FooterSection`.
4. `src/main.ts`: ganti `createApp` dengan `ViteSSG`, directive `reveal` didaftarkan di callback-nya.
5. Buat kode aman saat render di Node: `useTheme.ts` menyentuh `document` di level modul
   (`applyTheme`), jadi harus dijaga `typeof document !== 'undefined'`. Cek hal yang sama di
   komponen lain.
6. `scrollBehavior`: hormati `savedPosition` (tombol Back) dan `hash`.

### Tahap 2: halaman Privacy Policy

1. Teks: file sendiri, `src/content/privacyPolicy.ts` (`id` dan `en`, struktur per section).
   Jangan digabung ke `useLang.ts` yang sudah panjang, dan biar ikut chunk halaman ini saja.
   Sumber teks: frame `Privacy Policy` dan `Privacy Policy — EN`.
2. `PrivacyPolicyPage.vue` sesuai desain: band judul `primary-container`, daftar isi (di samping
   pada layar lebar, di atas pada phone), 11 section, dua card outlined
   ("Tidak bisa kami baca" / "Bisa kami lihat"). Tanggal "terakhir diperbarui" jadi satu konstanta.
3. Judul, description, `og:*`, dan canonical per route dengan `useHead`. Perbaiki juga `og:url` di
   `index.html` yang masih `uangku.oratakashi.com`.
4. `Header.vue`: link `#features` dan lainnya menjadi `RouterLink` ke `/` + hash; logo ke `/`.
   Logika docking memakai `[data-hero]` yang hanya ada di home, jadi harus dihitung ulang saat
   route berubah, dan punya perilaku yang benar di halaman tanpa hero.
5. `FooterSection.vue`: tambah link "Kebijakan Privasi" / "Privacy Policy" di baris copyright,
   sesuai desain. Link section di footer juga harus bekerja dari halaman policy.

### Tahap 3: verifikasi dan rilis

1. E2E baru: buka `/privacy-policy` langsung, klik dari footer, Back, toggle bahasa, link nav dari
   halaman policy kembali ke section home. Jalankan di project `desktop` dan `mobile`.
2. `npm run build`, pastikan `dist/privacy-policy.html` berisi teks policy, lalu cek dengan
   `npm run preview`.
3. Perbarui `CLAUDE.md` Homepage: tidak lagi "no router", dan bagian "Uangku-BE serves at /" sudah
   tidak benar.
4. Deploy. `orata.id` ada di belakang Cloudflare; saat ini path apa pun mengembalikan `index.html`.
   Cara deploy tidak ada di repo, jadi perlu dikonfirmasi bahwa `/privacy-policy` menyajikan
   `privacy-policy.html`, bukan fallback.

### Terpisah: `Uangku-FE` (setelah halaman live)

- Row "Privacy Policy" di `AccountSheet.vue` (sekarang `ComingSoonLink`) menjadi link ke
  `https://orata.id/privacy-policy`.
- Baris persetujuan dengan link di layar register (belum ada di desain).

## 3. Sebelum dipublikasikan (keputusan owner)

Halaman ini janji hukum, bukan sekadar UI. Implementasi boleh jalan, tapi rilis menunggu:

1. **Email kontak**: desain masih `[email kontak]` / `[contact email]`.
2. **Hapus akun dalam 30 hari**: backend belum punya penghapusan akun. Tentukan apakah diproses
   manual, atau ubah kalimatnya.
3. Usia minimum 18, tidak menjual data, Resend sebagai penyedia email, lokasi data.
4. **Cloudflare tidak disebut** di daftar penyedia layanan, padahal `orata.id` lewat Cloudflare.
5. Kalau offline mode (`Uangku-FE`) dinyalakan, "Yang disimpan di perangkatmu" harus menambah kunci
   terbungkus dan profil di perangkat tepercaya (30 hari).
6. Teks dibuat agent desain, belum ditinjau ahli hukum (UU PDP).

Saran tambahan: self-host Poppins dan Montserrat seperti di `Uangku-FE`, lalu poin "Google Fonts"
bisa dihapus dari policy.
