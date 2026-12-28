# Plan: offline mode (PWA)

Status: **disetujui** Product Owner, kelima usulan §3 apa adanya (26 Des 2026). **Fase 1 sampai 4b selesai** (fase 2 sampai 4b di balik flag, mati sampai prasyarat §4 aktif di server). Dasar:
`docs/api-contract.md` §2, §3.5, §4.10, §4.11, §5.5; kode `features/auth`, `transaction`, `wallet`;
backend `UserSessionServiceImplement`; core lib `docs/handover-core-database-cache.md`.

## 1. Tujuan

Di perangkat yang sudah pernah login, saat koneksi mati atau putus-putus, user tetap bisa:

1. membuka app dan **unlock** dengan password;
2. melihat wallet, saldo, dan transaksi terakhir yang tersimpan;
3. **mencatat transaksi**, yang diberi label **"Not synced"** sampai diterima server.

Saat koneksi kembali, transaksi itu terkirim sendiri, tepat satu kali, dan saldonya benar.

**Di luar scope versi pertama:** login pertama kali di perangkat baru, mengubah atau menghapus transaksi
yang sudah ada di server, membuat wallet, aksi family, dan ganti profil. Semuanya tetap butuh koneksi.

## 2. Kondisi sekarang

| Bagian | Sekarang | Yang kurang |
| --- | --- | --- |
| PWA | Ada `manifest.webmanifest` dan ikon | Tidak ada service worker, jadi app tidak terbuka tanpa koneksi |
| Font | Dari Google Fonts | Tidak dijamin ada saat offline |
| Buka app | `authGuard` menunggu `refresh-token`; gagal = `signedOut` | Perlu jalur "server tidak terjangkau, tapi perangkat dikenal" |
| Unlock | Selalu login penuh ke server (`/auth/salt`, `/auth/login`) | Data untuk unlock lokal tidak disimpan |
| Data | Hanya di memori | Tidak ada cache |
| Simpan transaksi | Harus dijawab server; `fetch` tanpa timeout | Tidak ada antrean, dan koneksi buruk bisa membuat form menggantung |

Yang sudah menguntungkan kita:

- **Unlock lokal tidak butuh crypto baru.** `prepareLogin` dan `completeLogin` berjalan di perangkat. Yang
  dari server hanya `salt`, `iterations`, dua private key terbungkus, dan dua public key.
- **Enkripsi cache sudah ada** di `@uangku/core-crypto`: `createCacheKey`, `openCacheKey`,
  `sealCacheChunk`, `openCacheChunk`.
- **Kirim ulang sudah aman dari duplikat.** ID transaksi dibuat di perangkat, dan ID yang sudah dipakai
  ditolak server (`alreadySaved`).
- **Saldo dihitung dari snapshot terbaru saat mengirim** (`withBalances`), jadi antrean cukup menyimpan isi
  form. Server menerima tanggal transaksi yang sudah lewat.

## 3. Keputusan (disetujui 26 Des 2026)

| # | Pertanyaan | Keputusan |
| --- | --- | --- |
| 1 | Di perangkat mana offline aktif? | **Setiap perangkat yang login** (diubah 28 Des 2026). "Remember Secret Key on this device" tetap pilihan user; tanpa itu, unlock offline juga meminta Secret Key. Semula hanya perangkat dengan "Trust this device" dicentang |
| 2 | Wallet apa yang bisa dipakai offline? | **Personal dulu**, termasuk transfer antar wallet personal. Family di fase 5 |
| 3 | Sign out saat ada yang belum sync? | Peringatan berisi jumlahnya: "Sync now" atau "Sign out and delete". Tanpa pilihan user, tidak ada yang dihapus |
| 4 | Berapa lama boleh offline? | Unlock offline sampai **30 hari** sejak terakhir terhubung. Setelah itu wajib online, tetapi antrean tidak dihapus |
| 5 | Backend memberi toleransi refresh token (§4)? | **Ya, sebelum rilis** |

**Konsekuensi keputusan 1.** Menebak password secara online harus lewat server, yang membatasi 10 percobaan
per menit. Dengan offline batas itu tidak ada bagi orang yang menguasai penyimpanan browser. Kalau Secret Key
tidak diingat di perangkat, menebak password saja tidak cukup. Kalau diingat, penahannya tinggal kekuatan
password dan PBKDF2 600.000 iterasi, sehingga mengingatnya harus dipilih user secara sadar: di mode offline
kotaknya tidak tercentang dari awal, juga di Emergency Kit. Di komputer bersama, salinan data (terenkripsi)
tinggal di sana sampai user sign out, atau sesinya diakhiri server.

## 4. Prasyarat backend: refresh token di koneksi buruk

Ini masalah yang **sudah ada sekarang** dan akan lebih sering muncul di koneksi tidak stabil:

1. App meminta refresh. Server merotasi token, tetapi jawabannya hilang di jalan.
2. Browser masih memegang cookie lama dan mengirimnya lagi.
3. `rotateSession` menganggapnya pencurian dan mencabut **semua** sesi user, termasuk di HP.

FE tidak bisa mencegahnya, karena tidak tahu apakah refresh yang gagal sempat diproses. Usulan ke BE: token
yang baru dirotasi masih diterima dalam waktu singkat (misalnya 60 detik) dan menghasilkan sesi pengganti
yang sah. Sesudah itu, deteksi pencurian tetap seperti sekarang. Detailnya perlu ditinjau dari sisi
keamanan BE.

Tanpa perubahan ini offline tetap berfungsi dan antrean tidak hilang, tetapi user bisa sering diminta
login ulang.

## 5. Rancangan

Padanan Android: service worker ≈ APK yang terpasang, IndexedDB ≈ Room, outbox ≈ tabel antrean yang
diproses WorkManager.

**Perbedaan penting:** di web tidak ada WorkManager yang cocok untuk ini. Kunci hanya ada di memori selama
app terbuka dan ter-unlock, dan Background Sync tidak didukung semua browser. Jadi **sync hanya berjalan
saat app terbuka dan sudah di-unlock**. UI tidak boleh menjanjikan sync di latar belakang.

### 5.1 Service worker

- `vite-plugin-pwa` (2.0.0 mendukung Vite 8), mode `generateSW`, memakai manifest yang ada. Registrasi lewat
  modul, bukan script inline, supaya lolos CSP.
- Precache file hasil build dan `index.html` sebagai fallback navigasi. **`/api` tidak pernah di-cache**:
  data hanya disimpan lewat cache terenkripsi di §5.3.
- Versi baru ditawarkan dengan "Update available · Reload", tidak pernah reload sendiri saat form terbuka.
- Font Poppins dan Montserrat dipindah ke file sendiri. Google Fonts lalu dihapus dari CSP.
- CSP: tambah `worker-src 'self'`. `server.ts`: `sw.js` dengan `no-cache`, dan MIME `.webmanifest`.

### 5.2 Unlock offline

- Setelah setiap login online, simpan **vault**: user ID, email, profil yang dibutuhkan
  layar, `salt`, `iterations`, private key terbungkus, public key, dan waktu terakhir terhubung. Password,
  access token, dan kunci terbuka tidak pernah disimpan.
- Aturan saat app dibuka:

| Jawaban `refresh-token` | Yang terjadi |
| --- | --- |
| Berhasil | Unlock seperti sekarang |
| Tidak terjangkau, 5xx, atau lebih dari ±5 detik | Ada vault: layar unlock dengan keterangan offline, lalu buka secara lokal. Tidak ada vault: pesan seperti sekarang |
| 401 atau akun diblokir | Login online. Vault tidak dipakai, antrean tetap ada |

- Refresh yang lambat **tidak dibatalkan** (kontrak §2.3). UI hanya berhenti menunggunya, dan jawaban yang
  datang belakangan tidak boleh mengunci lagi sesi yang sudah terbuka.
- `sessionStore` mendapat penanda koneksi yang terpisah dari `status`. Sesi offline tetap `unlocked` tanpa
  access token; request pertama setelah online memicu refresh lewat jalur 401 yang sudah ada.
- Password salah secara lokal menghasilkan `INTEGRITY_CHECK_FAILURE`. Di jalur ini artinya "password atau
  Secret Key salah", bukan "keys couldn't be opened" seperti pemetaan sekarang.
- Kalau password diganti di perangkat lain, password lama masih membuka data lokal sampai perangkat ini
  terhubung. Ini batas yang melekat pada unlock offline.

### 5.3 Cache baca

- Database IndexedDB `uangku-offline`, dipisah per user. Isinya disegel dengan cache key: wallet dan saldo,
  transaksi tahun ini dan tahun lalu, kategori (dengan `typeId`), subkategori yang pernah dibuka, dan
  tanggal gajian.
- Segel cache tidak mengikat identitas, jadi setiap isi memuat `{ userId, key, version }` dan dicek setelah
  dibuka. Tidak cocok berarti dibuang.
- Saat online, tampilkan cache dulu lalu perbarui dari server. Saat offline, cache tampil dengan "Last
  updated …". Tahun yang tidak tersimpan mengatakan demikian, bukan tampil kosong seolah tanpa transaksi.
- Revisi tertinggi ikut disimpan supaya perlindungan rollback bertahan setelah reload.
- Dibuat di balik interface. `core_database` dari core lib masih usulan, jadi kita tidak menunggunya, dan
  bisa berpindah nanti.

### 5.4 Outbox (antrean)

| Field | Isi |
| --- | --- |
| `id`, `userId`, `createdAt` | Metadata. `id` sama dengan ID transaksi atau transfer |
| `state` | `pending`, `sending`, `failed` |
| `attempted` | Pernah dikirim tanpa jawaban yang pasti |
| `sealed` | Isi form (`TransactionDraft` atau `TransferDraft`), terenkripsi |

- **Isi disegel dengan `seal()` ke kunci milik user, bukan cache key.** Cache key terikat pada password,
  sehingga ganti password di HP akan membuat antrean di web tidak terbaca. Pasangan kunci user tetap sama
  setelah ganti password. Lupa password mengganti kunci dan membuat antrean hilang, sama seperti data lain.
- **Simpan dulu, baru kirim.** Transaksi masuk outbox sebelum request, sehingga tab yang tertutup di tengah
  jalan tidak menghilangkannya. Kalau perangkat menolak menyimpan (kuota penuh, private window), form
  mengatakannya dan tidak pernah menampilkan "saved".
- Yang disimpan adalah isi form, **bukan request jadi**: saldo dan snapshot baru dihitung saat mengirim.

Proses sync:

1. Pemicu: setelah unlock, event `online`, app kembali terlihat, request lain berhasil, tombol "Sync now",
   dan percobaan ulang berjeda makin panjang. `navigator.onLine` hanya petunjuk; hasil request yang
   menentukan.
2. Satu tab saja yang mengirim (Web Lock per user), berurutan, memakai `record` dan `recordTransfer` yang
   ada.
3. Hasil:

| Hasil | Tindakan |
| --- | --- |
| Berhasil | Hapus dari outbox, perbarui daftar dan saldo |
| `alreadySaved` | Dianggap berhasil, lalu baca ulang daftar dan saldo |
| Tidak terjangkau, timeout, 5xx, 429, `busy` | Tetap `pending`, coba lagi nanti (`Retry-After` dihormati) |
| 401 | Berhenti dan minta login. Antrean tetap ada |
| Ditolak permanen (403, wallet hilang atau diajukan hapus, 400 lain) | `failed`: user memilih wallet lain, mencoba lagi, atau menghapus. Tidak pernah dibuang diam-diam |

4. Satu entri yang `failed` tidak menahan entri lain.

**Ubah dan hapus yang belum sync:** boleh selama `attempted` masih false. Setelah pernah dikirim, server
mungkin sudah menyimpannya, jadi entri dikunci sampai statusnya pasti. Memilih wallet lain untuk entri
`failed` membuat ID baru.

**Timeout:** `sendRequest` mendapat batas 30 detik (upload 2 menit), kecuali yang mengubah cookie sesi (refresh,
login, register, logout) dan yang jawabannya hanya ada sekali (buat atau join keluarga, ganti Family
Secret Key, mulai rotasi). Penulisan yang timeout dianggap belum
pasti dan aman dikirim ulang.

### 5.5 Tampilan

- **Baris transaksi:** tag **"Not synced"**, atau **"Couldn't sync"** dengan warna error. Muncul di Home,
  Transactions, halaman wallet, laporan, dan detail, karena semuanya memakai `TransactionEntry`.
- **Saldo dan total** ikut menghitung yang belum sync: saldo server ditambah antrean, dengan keterangan
  "Includes 2 not synced".
- **Banner global:** "You're offline. New transactions are saved on this device." Saat sync: "Syncing 3
  transactions…".
- **Form:** "Saved on this device · syncs when you're back online". Wallet yang tidak bisa dipakai offline
  dinonaktifkan dengan alasannya.
- **My Account:** jumlah yang belum sync, "Sync now", dan sakelar offline.
- Aksi yang butuh koneksi dinonaktifkan dengan penjelasan. Copy tidak boleh memakai "zero-knowledge" atau
  "all data is encrypted" (aturan `CLAUDE.md`).
- Desainnya belum ada di FigCraft. Usulan: mulai dari `OraTag` dan `OraBanner` yang tersedia.

### 5.6 Siklus data lokal

| Peristiwa | Vault dan cache | Outbox |
| --- | --- | --- |
| Reload atau terkunci | Tetap | Tetap |
| Sesi habis (401) | Tetap, terkunci | Tetap |
| Sign out oleh user | Dihapus | Dihapus hanya setelah konfirmasi |
| Akun lain login | Milik akun lama dihapus | Tetap, tidak terlihat akun lain |
| Password diganti | Dibuat ulang | Tetap terbaca |
| Offline dimatikan | Dihapus | Harus kosong dulu |

App meminta `navigator.storage.persist()` saat offline diaktifkan. Browser tetap bisa menghapus data situs,
terutama Safari untuk situs yang tidak dipasang ke Home Screen, jadi UI menyarankan pemasangan dan
mengingatkan kalau ada antrean yang sudah lama.

## 6. Fase

Setiap fase satu PR, dan app tetap utuh di antaranya.

**Fase 1: app terbuka tanpa koneksi.** Service worker, prompt update, font lokal, CSP, `server.ts`, timeout
request, penanda koneksi, banner offline.
_Selesai bila:_ build yang pernah dibuka bisa dimuat ulang tanpa jaringan sampai layar login.

Catatan hasil (selesai):

- Registrasi ditulis sendiri di `src/app/serviceWorker.ts`, bukan modul virtual plugin: modul itu
  ikut me-reload tab lain, padahal di sana bisa ada form yang terisi. Tab lain hanya ditawari update,
  dan memuat semua layarnya lebih dulu supaya tetap jalan setelah file versi lamanya terhapus.
- **Rollback:** server tanpa `sw.js` tidak mencabut service worker yang sudah terpasang. Untuk menariknya,
  deploy build `RETIRE_SERVICE_WORKER=true bun run build`: `sw.js`-nya datang seperti
  update biasa (menunggu Reload atau app ditutup), lalu menghapus cache dan mencabut dirinya. Biarkan terpasang sampai semua
  perangkat sempat membuka app, baru kembali ke versi tanpa service worker.
- Batas request 30 detik, bukan 15: daftar transaksi yang besar di koneksi lambat bisa butuh lebih lama.
  Jawaban yang terputus di tengah dianggap tidak ada jawaban.
- Selama server tidak terjangkau, app bertanya ulang tiap 15 detik (`watchConnection`).
- Banner baru bilang "Reconnect to see the latest and save changes". Janji menyimpan di perangkat menunggu
  fase 4.
- `jspdf` dan pendukungnya tidak ikut disimpan, karena Kit hanya dibuat setelah request ke server.
- Diuji di Chromium (e2e, dan alur update dengan dua tab lewat `server.ts`). Firefox dan Safari hanya
  lewat CI, tanpa reload offline. HP fisik belum diuji.

**Fase 2: unlock offline.** Vault, "Trust this device" (dihapus 28 Des 2026, keputusan 1), aturan §5.2, sign out membersihkan vault.
_Selesai bila:_ reload tanpa jaringan lalu password yang benar membuka app, dan yang salah ditolak.

Catatan hasil (selesai):

- **Flag:** `VITE_OFFLINE_MODE=true` saat build. Tanpa itu tampilan dan perilaku tetap seperti sebelumnya.
  Untuk mencoba di build yang flag-nya mati: `localStorage['uangku.offline-preview'] = 'true'`, lalu
  muat ulang.
- Vault ada di `localStorage` `uangku.offline-vault` (`OfflineVault`), satu akun per browser seperti Secret
  Key. Foto profil tidak ikut disimpan karena URL-nya hanya berlaku sehari.
- Secret Key yang sudah tersimpan sebelum ada offline **tidak** otomatis dipakai untuk unlock offline: login
  berikutnya bertanya satu kali (keputusan 28 Des 2026). Kalau tidak diizinkan, unlock offline tetap bisa, tetapi
  Secret Key harus diketik.
- **Sesi yang diakhiri server (401 atau diblokir) menghapus isi vault**, lebih ketat dari §5.6. Perangkat yang
  sesinya dicabut dari HP jadi tidak bisa dibuka lagi secara offline. Sign out juga menghapusnya; status
  "dipercaya" tetap ada, sehingga login online berikutnya mengisinya lagi.
- Unlock dengan sesi yang masih hidup tetap lewat server, dan beralih ke vault kalau server tidak menjawab.
  Kalau refresh saat app dibuka belum dijawab, unlock langsung lokal tanpa menunggu lock-nya.
- Saat koneksi kembali, app meminta sesi ke server sendiri tanpa mengunci layar. Kalau server menjawab tanpa
  keputusan (5xx), app bertanya lagi setelah 15 detik, lalu makin jarang sampai tiap 5 menit.
- Di Emergency Kit, "Trust this device" **tidak** dicentang dari awal, karena harus dipilih user secara sadar.
  Tanpa flag, "Remember Secret Key" di sana tetap tercentang.
- Mematikan flag menyembunyikan vault, tetapi sign out dan ganti akun tetap mengosongkannya.
- Sign out tetap butuh koneksi, karena cookie sesi hanya bisa dihapus server.
- `navigator.storage.persist()` ditunda ke fase 4: belum ada data yang hilangnya merugikan, dan Firefox
  menampilkan izin ke user.

**Fase 3: cache baca.** `uangku-offline`, cache untuk wallet, transaksi, kategori, dan tanggal gajian.
_Selesai bila:_ Home, Transactions, dan halaman wallet tampil benar setelah reload tanpa jaringan.

Catatan hasil (selesai):

- `OfflineCache` (`src/core/cache/`) menyimpan tiap daftar sebagai satu isi tersegel di IndexedDB
  `uangku-offline`. Hanya aktif kalau flag menyala, kunci terbuka, dan vault perangkat ini milik user itu.
  Isi yang gagal disimpan atau dibuka dianggap tidak ada, tidak pernah menjadi error.
- Yang disimpan: wallet **personal** dengan saldonya, transaksi personal tahun ini dan tahun lalu, kategori,
  subkategori yang pernah dibuka, tanggal gajian, dan revisi tertinggi. Data family menunggu fase 5: saat
  offline layar mengatakan data family tidak termuat, dan yang personal tetap tampil.
- Salinan tampil lebih dulu selama server belum menjawab. Begitu dijawab, isinya diganti. Waktunya disebut di
  banner global ("Showing what this device saved today at 14:05"), bukan di tiap layar.
- Saat server terjangkau lagi, yang masih berupa salinan atau gagal dimuat dibaca ulang sendiri. Kalau server
  menjawab error, banner menawarkan Refresh.
- Filter tanpa tanggal dan tahun di luar dua tahun itu mengatakan "This isn't saved on this device".
- Revisi tertinggi hanya disimpan setelah tanda tangannya terbukti, supaya angka karangan server tidak mengunci
  data setelah reload. Perubahan dari beberapa tab digabung, tidak saling menimpa.
- Awal tahun baru saat offline: tahun baru tampil kosong per jawaban terakhir, bukan gagal.
- **Cache dihapus setiap kali vault hilang**: sign out, sesi diakhiri server, akun lain, atau flag mati. Ini
  lebih ketat dari §5.6. Perlindungan rollback ikut mulai dari awal sesudahnya. Ganti password membuat kunci
  cache baru dan membuang isi lama.
- Data baru tersimpan setelah layar yang memuatnya pernah dibuka saat online.
- Diuji di Chromium dengan library asli. IndexedDB di Firefox, Safari, dan HP fisik belum diuji.

**Fase 4: outbox dan label.** Antrean, sync, tag, saldo gabungan, ubah dan hapus yang belum sync, peringatan
sign out.
_Selesai bila:_ transaksi yang dicatat offline bertahan setelah reload, tersimpan tepat satu kali saat
online, dan saldonya sama dengan perhitungan server.

**Fase 4 selesai.** Yang berbeda dari rancangan §5.4 dan §5.5:

- Kode: `transaction/data/OutboxRepositoryImpl` dan `local/OutboxStore` (database sendiri, `uangku-outbox`),
  store `outbox` (mesin sync), `app/outboxWiring.ts`. Yang mengirim tetap store `transactions`.
- Tidak ada state `sending` di perangkat. Entri "diklaim" (`attempted`) tepat sebelum POST, dalam satu
  transaksi IndexedDB, dan hanya kalau isinya masih versi yang sama. Gagal membaca saldo tidak mengunci.
- **ID tidak pernah diganti**, juga setelah pindah wallet. Entri `failed` selalu sudah pasti tidak ada di
  server (kalau pernah terkirim tanpa jawaban, server ditanya dulu), jadi ID yang sama lebih aman.
- Saat online, transaksi juga masuk antrean dulu. Form menunggu jawaban paling lama 5 detik; sesudahnya
  antrean yang melanjutkan. Kalau langsung ditolak, entri dihapus dan form menampilkan alasannya.
- Tanpa Web Locks antrean tidak dipakai: dua tab bisa mengirim dan menghapus entri yang sama.
- Sign out hanya menghapus entri yang disebut di dialog. Kalau perangkat menolak menghapus, entri itu
  disembunyikan, tidak dikirim, dan dihapus di kesempatan berikutnya. Kalau catatan itu pun tidak bisa
  disimpan, halaman login bilang entri itu mungkin masih terkirim.
- Saldo menyimpan waktu diterimanya (`balanceAt`). Entri yang pernah dikirim hanya ditambahkan ke saldo
  yang lebih tua dari percobaan pertamanya: saldo yang lebih baru mungkin sudah menghitungnya. Kartu saldo
  lalu bilang "1 not synced may be missing" sampai jawabannya pasti.
- Percobaan ulang mulai 5 detik, berlipat dua sampai 5 menit.
- Yang sudah sync dikunci saat offline, dengan penjelasan. Wallet family tidak ditawarkan saat offline.
- **Belum ada:** sakelar offline di My Account, saran memasang app, dan pengingat antrean yang sudah lama.
  Kartu antrean di My Account hanya muncul kalau ada isinya.

**Fase 4b: simpan terasa instan.** Form tertutup begitu transaksi aman di IndexedDB, dan pengiriman berjalan
di belakang. Sebelumnya form menunggu jawaban server sampai 5 detik.
_Selesai bila:_ dengan POST yang ditahan, form tertutup serta baris dan saldonya berubah, dan Undo tidak
meninggalkan apa pun di server maupun antrean.

Cakupan: transaksi dan transfer **baru** di wallet **personal**, selama `outbox.canKeep()`. Yang lain tetap
menunggu server: wallet family (fase 5), ubah dan hapus transaksi yang sudah sync, serta perangkat yang
tidak bisa menyimpan antrean.

Catatan hasil (selesai):

- `outbox.add` selesai setelah entri tersimpan. Penolakan server datang setelah form tertutup: entri menjadi
  `failed` dengan isi utuh, dan banner menyebutnya. Ini menggantikan catatan fase 4 tentang form yang menunggu.
- Entri baru berstatus `sending` selama paling lama 3 detik (`QUIET_MS`): sudah ikut di daftar dan saldo, tanpa
  tag, keterangan, atau banner. Label muncul lebih cepat kalau percobaan pertama gagal atau koneksi mati.
- Undo dan Delete saat sedang dikirim menunggu jawabannya paling lama 5 detik (`ANSWER_WAIT_MS`), lalu menghapus
  yang di server. Kalau jawabannya tetap tidak pasti, user diminta mencoba lagi nanti.
- **Edit** pada saat yang sama tidak menunggu: kalau transaksi terkirim selagi form ubah terbuka, menyimpannya
  ditolak dengan "This is being synced, or just was".
- Kirim hanya berjalan selama app terbuka dan ter-unlock (§5). Tab yang ditutup sebelum request berangkat
  mengirimnya setelah unlock berikutnya di perangkat itu.
- Diukur di Chromium desktop dengan POST yang ditahan, dari menekan Save sampai barisnya tampil di Home: 10–16 ms,
  dan 73–88 ms dengan CPU diperlambat 6 kali. HP fisik belum diukur.

**Rilis (menyalakan flag).** Yang tersisa:

1. Toleransi refresh token (§4) sudah di-merge ke `main` Uangku-BE (PR 258, 60 detik). Pastikan sudah
   ter-deploy di produksi dengan `JWT_REFRESH_TOKEN_GRACE_SECONDS` di atas 0.
2. ~~Gabungkan `feat/offline-settings`.~~ Selesai (28 Des 2026): saran pasang app di My Account, pengingat
   setelah antrean menunggu 3 hari, `navigator.storage.persist()` begitu ada transaksi yang tertinggal
   di perangkat setelah dicoba kirim, dan "Trust this device" dihapus (keputusan 1).
3. ~~Uji unlock offline bersama unlock PIN.~~ Selesai (28 Des 2026): tanpa koneksi hanya password, dan PIN
   muncul lagi begitu server menjawab, tanpa menghapus password yang sedang diketik
   (`e2e/pin-unlock.spec.ts`).
4. Uji manual §7 di HP fisik, lalu build dengan `VITE_OFFLINE_MODE=true`.

**Fase 5: wallet family.** Setelah fase 4 stabil. Tambahannya: rotasi kunci (423 dan 409 `key_version`),
penulis yang belum diverifikasi, dan user yang dikeluarkan saat offline.

Fase 2 sampai 4 sebaiknya dirilis bersama di balik satu flag, karena unlock offline tanpa data dan input
belum berguna. Perubahan BE (§4) bisa dikerjakan paralel dan harus aktif sebelum flag dibuka.

## 7. Pengujian

- **Unit:** vault, pengikatan identitas cache, transisi outbox, dan setiap baris tabel hasil sync.
- **Library asli:** unlock dari vault, password salah, dan antrean yang tetap terbaca setelah ganti password.
- **E2E (hasil build):** `offline.spec.ts` memakai `context.setOffline(true)`: unlock, catat, reload, online,
  lalu cek satu transaksi dan saldonya. Spec lama memblokir service worker supaya mock API tidak terganggu.
- **Kasus wajib:** jawaban POST hilang setelah server menyimpan, dua tab sync bersamaan, saldo diubah
  perangkat lain selama offline, sesi habis dengan antrean terisi, akun berganti, penyimpanan penuh.
- **Manual:** Android Chrome dan iOS Safari yang terpasang ke Home Screen, dengan mode pesawat dan koneksi
  lambat.

## 8. Risiko

| Risiko | Penanganan |
| --- | --- |
| Refresh hilang mencabut semua sesi | Perubahan BE §4 |
| Password ditebak dari perangkat curian | Secret Key hanya diingat atas pilihan user, KDF kuat, batas 30 hari. Batas hari hanya aturan di app, bukan penahan bagi yang menguasai penyimpanan |
| Browser menghapus antrean | `persist()`, saran pemasangan, jumlah antrean selalu terlihat |
| Service worker menyajikan versi lama | Prompt update, `sw.js` tanpa cache, versi skema IndexedDB |
| Saldo lokal berbeda dengan perangkat lain | Diberi keterangan, dan dihitung ulang dari snapshot terbaru saat sync |

`server.ts` sebelumnya tidak mengirim header CSP dengan `frame-ancestors`; sudah diperbaiki di fase 1.

Perbarui `CLAUDE.md`, `docs/api-contract.md` §2 dan §3.5, serta `docs/security-headers.md` di PR yang
mengubah perilakunya.
