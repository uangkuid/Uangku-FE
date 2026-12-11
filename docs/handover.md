# Handover Family: FE ke agent Backend (Uangku-BE)

Tanggal: 9 Des 2026. Sumber: audit `docs/api-contract.md` (FE), kode `Uangku-BE` branch `main`,
library `Uangku-Mobile-Core-Lib` branch `dev` (`6c57728`), dan FE `main` setelah PR #16.
Semua temuan dari membaca kode, belum ada yang dijalankan.

## 1. Tujuan dan status

FE ingin layar Family memakai data nyata. Library sudah punya API family key (commit `638f928`) dan FE sudah
punya key core (PR #16: `createFamily`, `openFamilyKey`, `grantPendingMembers`, `rotateFamilyKey`,
safety number + pin lokal). Yang belum ada: layar, dan pembungkus endpoint non-kripto (`GET /family/{id}`,
member, admin, invite, join, leave, revoke, rename).

**Keputusan produk baru: "Family Secret Key" tetap ada.** Desain punya layar Family Kit (menampilkan Secret Key
family saat family dibuat), Join Kit, dan sheet "Enter Family Key". Model BE/library sekarang tidak punya
konsep itu (§3). Maksud user: Secret Key family berformat sama dengan Secret Key pengguna
(`UANGKU-XXXXXX-XXXXXX-XXXXX-XXXXX-XXXXX`), jadi perlu rancangan kripto dan API baru (§4, setara opsi C).

## 2. Koreksi dokumentasi / kontrak BE

| # | Temuan | Lokasi |
|---|---|---|
| 1 | `PUT /family/{id}` wajib `key_version` (middleware `family.writable:family,versioned`), tapi validator dan OpenAPI hanya `name`, `revision` | `FamilyController::update`, `routes/api.php:134`, `EnsureFamilyWritable.php:134-144` |
| 2 | `POST /wallet` dengan `family_id`, `PUT /wallet/{id}` family, dan tulis `/transaction` family juga wajib `key_version`; tidak ada di OpenAPI | `routes/api.php:164,184` |
| 3 | `docs/family-membership.md:50` masih menyebut `rotate-key`, sudah diganti 5 route rotasi | `docs/family-membership.md` |
| 4 | Kontrak FE menyebut `expired_at_datetime` UTC; kode memakai timezone aplikasi. Mohon konfirmasi. FE memakai `expired_at_timestamp` | `FamilyServiceImplement` ~199 |
| 5 | TTL undangan: advertised 300 dtk, Redis 310 dtk, server tidak membandingkan `expired_at`. Mohon konfirmasi sengaja atau diseragamkan | `FSI:199-200` |
| 6 | `GET /wallet` `meta.total_page` berisi `total_data` | `WalletController.php:60` |
| 7 | `POST /family` HTTP 200, body `status` 201 | `FamilyController.php:110-114` |

## 3. Gap yang menghambat FE

1. **Daftar anggota tanpa nama.** `GET /family/{id}`, `member`, `admin` hanya `{id, email(ciphertext server), avatar, role}`.
   UI tidak bisa menampilkan siapa anggotanya, padahal verifikasi safety number antar manusia butuh nama.
2. **Tidak ada preview undangan.** Join hanya `{invitation_id, family_id}`. Kartu "You're invited" di desain
   (nama family, pengundang, jumlah anggota) dan kode manual 8 karakter tidak punya padanan. Nama family
   baru terbaca setelah key diberikan.
3. **Admin terakhir / Owner boleh `leave`**, family bisa tanpa admin aktif. Tidak ada `DELETE /family`.
4. **`POST /family` tanpa pengaman konkurensi** (cek "satu family aktif" hanya read biasa). Dua request paralel bisa lolos.
5. **`member-key` tidak mengecek target memang pending**; admin bisa menimpa wrap yang ada.
6. **Item `GET /wallet` tanpa `family_id`, `key_version`, atau role user**, dan `?family_id=` tidak memfilter.
   FE harus membaca `my-key` terpisah untuk tahu key mana yang membuka wallet.
7. **`GET /transaction` hanya transaksi buatan sendiri**, jadi ringkasan mingguan dan top transaksi family
   tidak bisa dihitung. Perlu endpoint atau mode khusus bila halaman Family harus menampilkannya.
8. **Revoke tidak memicu rotasi.** Anggota yang dicabut menyimpan key lama. FE akan memaksa "revoke dulu, rotasi
   kemudian", tapi tidak ada flag di server yang menandai family butuh rotasi.
9. **Join tidak mengembalikan `key_version`**; FE harus memanggil `my-key` setelahnya.

## 4. Family Secret Key: keputusan desain yang dibutuhkan

Perilaku sekarang: family private key dibungkus ke **public key tiap anggota**, diberikan admin setelah
verifikasi safety number. Tidak ada rahasia bersama yang diketik. Jadi anggota baru harus menunggu admin online.

Maksud desain (hasil baca FE prototype): saat membuat family, user melihat sebuah Family Secret Key untuk
disimpan; anggota baru memasukkannya ("Enter Family Key") untuk membuka data family.

Opsi, dari yang paling kecil dampaknya ke BE:

- **A. Secret Key = kode verifikasi out-of-band, tanpa perubahan BE.** Key dihasilkan di klien, dipakai
  memverifikasi anggota (menggantikan atau melengkapi safety number), tetap lewat grant admin. Tidak ada
  self-unlock.
- **B. Secret Key melindungi key family di perangkat saja** (cache lokal), tanpa perubahan BE.
- **C. Secret Key membuka sendiri (mirip 1Password shared vault).** Family private key juga dibungkus dengan
  turunan Secret Key dan disimpan server sebagai wrap kedua. Anggota yang memegang undangan + Secret Key bisa
  membuka key sendiri tanpa admin online. Butuh: tabel/kolom wrap kedua dan endpoint baca/tulis, library
  (derive + wrap/unwrap, format Secret Key family), perubahan respons `join`, dan analisis ulang model ancaman
  (siapa pun yang punya undangan 5 menit dan Secret Key mendapat key; verifikasi safety number tidak lagi
  menjadi gerbang).

**Klarifikasi user (9 Des 2026): bukan opsi A.** Yang dimaksud adalah rahasia sungguhan dengan format yang
sama seperti Secret Key pengguna, contoh `UANGKU-MFO6NL-KG6I2S-C126N-XXXXX-XXXXX`: dibuat di klien saat family
dibuat, ditampilkan di Family Kit untuk disimpan, dan dimasukkan anggota baru ("Enter Family Key"). Jadi
fungsinya kriptografis, bukan sekadar kode verifikasi, dan paling dekat dengan **opsi C**. Opsi A dan B gugur.

Bentuk yang dipakai sebagai dasar diskusi (belum final, perlu dinilai agent BE dan agent library):
- Family Secret Key dibuat di klien, format sama dengan Secret Key pengguna (`UANGKU-` + 5 grup).
- Dari Secret Key itu diturunkan kunci pembungkus (HKDF, mirip `kdfSecret` di §3.2 kontrak) yang membungkus
  family private key. Hasilnya wrap kedua, disimpan server sebagai envelope/blob yang tidak bisa dibaca server.
- Anggota baru: `join` dengan undangan, mengambil wrap kedua, memasukkan Family Secret Key, membuka family key
  sendiri tanpa admin online. Wrap per-anggota (`member-key`) tetap ada untuk anggota yang sudah dikenal.

Pertanyaan yang harus dijawab sebelum dibangun:
1. **Model ancaman.** Siapa pun yang memegang undangan (5 menit) dan Secret Key bisa membuka key. Apakah
   verifikasi safety number tetap wajib atau opsional? Bagaimana FE menandai penulis data yang belum
   diverifikasi (library menolak membuka data dari signing key yang tidak `verified`)?
2. **Rotasi dan revoke. Keputusan user (9 Des 2026): Family Secret Key tetap, tidak ikut dirotasi.**
   Akibatnya: rotasi key family (`rotation/commit`) harus membuat wrap kedua baru untuk `key_version` baru,
   dibungkus dengan kunci turunan Secret Key yang sama. Anggota yang dicabut tetap memegang Secret Key, jadi
   **satu-satunya penghalang ke key baru adalah akses server ke wrap kedua** (hanya anggota Active, wrap
   versi terbaru). Itu melemahkan jaminan zero-knowledge setelah revoke: server yang bocor atau berniat jahat
   bisa memberikan wrap baru ke orang yang dicabut. Mohon agent BE: (a) pastikan endpoint wrap kedua hanya
   untuk anggota Active dan tercatat di audit, (b) tidak menyajikan versi lama ke anggota baru, (c) beri
   penilaian risiko ini dan alternatif tanpa mengubah keputusan produk (mis. Secret Key per `key_version`
   hanya di sisi turunan kunci, atau tombol "ganti Secret Key" opsional yang dipicu admin).
3. **Ketahanan terhadap brute force.** Secret Key ber-entropi tinggi, tapi wrap kedua diunduh siapa saja yang
   sudah `join`. Perlu rate limit unduh dan konfirmasi bahwa hanya anggota Active yang bisa mengambilnya.
4. **Skema dan API BE.** Kolom/tabel wrap kedua (per `key_version`), endpoint baca/tulis, perubahan respons
   `join` dan `my-key`, validasi envelope (bentuk baru, bukan envelope v3 ke public key), dan migrasi.
5. **Library (agent library).** API untuk membuat Secret Key family, menurunkan kunci, membungkus dan
   membuka family private key, format string, dan konteks AAD (mis. `family_secret_wraps`, scope family id,
   revision = `key_version`).
6. **Pemulihan.** Secret Key hilang dan tidak ada admin: tidak ada pemulihan (zero-knowledge). Konfirmasi
   produk, dan apakah Family Kit wajib diunduh seperti Emergency Kit akun.

Yang diminta dari agent BE: nilai kelayakan dan usulkan skema + API untuk wrap kedua (poin 3 dan 4), jawab
poin 1 sampai 2 dari sisi server, dan koordinasikan poin 5 dengan agent library.

## 5. Audit yang diminta dari agent BE (jawab dari kode)

1. Daftar lengkap route family, middleware, dan urutannya, termasuk apa yang terjadi bila `family.writable`
   dan `family`/`family-admin` bertabrakan. Ada celah authz?
2. Apa yang dicatat di `family_keys`, `family_member_keys`, `family_members` (kolom, constraint unik,
   cascade) dan bagaimana status `Active`/`Revoked`/`Left` ditransisikan, terutama re-join anggota lama
   (key lama? role Owner kembali?).
3. Rotasi: apa yang terjadi pada `family_member_keys` anggota yang di-revoke di tengah rotasi, dan pada record
   yang sudah di-stage. Konfirmasi bahwa commit atomik dan 423 dilepas pada abort/expiry.
4. Apakah ada cara membaca nama family tanpa key (mis. untuk kartu undangan) tanpa melanggar zero-knowledge?
   Usulan: nama family kedua yang disegel dengan kunci turunan token undangan.
5. Kelayakan menambah nama tampilan anggota (opt-in `display_name` plaintext atau disegel ke key family).
6. Rate limit family (invite/join/member-key) belum tercantum di kontrak §6. Berapa batasnya?
7. Pengaman: dua undangan paralel, join dengan `invitation_id` salah berulang (brute force), dan
   `POST /family` konkuren.
8. Jawab per nomor §3: mana yang akan diperbaiki BE, mana yang tetap dan FE yang menyesuaikan.

## 6. Yang FE kerjakan setelah ini (tidak butuh BE)

Pembungkus endpoint non-kripto, store `family`, gerbang route dari `user.family`, layar Create, Invite
(QR sungguhan), Join, daftar anggota, revoke + rotasi, leave, rename, dan verifikasi safety number.
Layar Kit / Join Kit / Enter Key menunggu rancangan §4 (BE dan library). Wallet dan transaksi family ditunda ke tahap berikut.

## 7. Cara membalas

Jawab di `docs/handover-reply.md` (atau di PR BE) per nomor §2 sampai §5. FE memperbarui
`docs/api-contract.md` §4.12 setelah ada jawaban.
