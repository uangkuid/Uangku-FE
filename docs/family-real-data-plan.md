# Plan: fitur Family dengan data real

Status: plan disetujui (16 Des 2026). **Fase 1 selesai** (PR #19, `feat/family-real-data`); **fase 2 selesai** (branch `feat/family-create`, bertumpuk di atas fase 1); **fase 3 selesai** (branch `feat/family-page`, bertumpuk di atas fase 2); fase 4, 5, dan 6 selesai; fase 7 terhalang BE (lihat §3). Keputusan scope ada di §2. Dasar: `docs/api-contract.md` §3.4, §4.12, §5.6, §7; kode `features/family`; backend `Uangku-BE` (`routes/api.php`, `docs/family-membership.md`); `@uangku/core-crypto`.

## 1. Kondisi sekarang

| Lapisan                                                                                                       | Status                                                                                        |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `domain/` + `data/` (key, undangan, anggota, rotasi, anti-rollback)                                           | **Sudah real** dan teruji (`familyFlow.spec.ts` jalan dengan library asli)                    |
| `di.ts` (`familyKeyUseCases`, `familyInviteUseCases`, `familyMemberUseCases`)                                 | Ada, belum dipakai satu layar pun                                                             |
| Layar (`FamilyPage`, `Create`, `Kit`, `Join`, `Invitation`, `JoinKit`, `InviteMemberSheet`, `FamilyKeySheet`) | **Semua prototype**: `data/prototype/family.ts`, `MockQr`, secret key tetap, kamera palsu     |
| `familyAccess` store                                                                                          | Palsu: `unlock()` menerima kunci apa saja. Dipakai `FamilyPage`, `FamilyKeySheet`, `HomePage` |
| `session.user.family` (`{ id, role }`)                                                                        | Sudah ada dari `GET /user`/login: sumber `familyId`                                           |
| Wallet family                                                                                                 | `wallets` store hanya membaca wallet pribadi; tile "Add family wallet" mati                   |
| Transaksi/grafik family                                                                                       | Prototype                                                                                     |

Jadi pekerjaannya hampir seluruhnya di `presentation/` (menyambung layar ke use case), ditambah dua area yang butuh kerja data baru: **wallet family** dan **aksi admin** (revoke, leave, role).

## 2. Keputusan (disetujui Product Owner, 16 Des 2026)

Keempat usulan di bawah **disetujui apa adanya**. Ringkasnya:

| #   | Keputusan                                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Transaksi dan grafik family **di luar scope**: tetap prototype, diberi label "contoh data", sampai BE memperbaiki gap §7 no. 3 dan 4   |
| 2   | Wallet family **dibaca dan dibuat** (fase 5), **tanpa transaksi**; gap §7 no. 1 masih harus diputuskan sebelum transaksi family dibuat |
| 3   | Fase pertama memakai **kode ketik**; kamera QR menyusul di fase 4b, setelah CSP dicek untuk decoder dan render QR                      |
| 4   | Nama anggota diisi default dari `user.name`, boleh diubah user                                                                         |

Alasan dan detail masing-masing:

1. **Scope transaksi family.** BE punya dua gap yang membuat grafik "Family asset summary" dan "Top transactions" tidak bisa jujur: `GET /transaction` hanya mengembalikan transaksi _milik user sendiri_ (anggota lain tidak terlihat), dan tidak ada tanggal transaksi (§7 no. 3, 4). Usulanku: **fase ini tidak mencakup transaksi/grafik family**. Bagian itu tetap prototype dan diberi penanda jelas, sampai BE memperbaiki. Setuju?
2. **Wallet family di fase ini atau berikutnya?** Libraryn sudah punya `openFamilyEnvelope` dan `sealEnvelope` ke public key family, jadi bisa. Tapi §7 no. 1 (transaksi pertama merusak saldo) belum diputuskan. Usulanku: wallet family **dibaca dan dibuat** (fase 5), tanpa transaksi.
3. **Kamera QR.** Pindai QR butuh decoder (`BarcodeDetector` tidak ada di Firefox/Safari). Opsi: tambah `jsqr`/`zxing-wasm` (CSP perlu dicek: `worker-src`, `wasm-unsafe-eval`), atau fase pertama hanya **kode ketik** dan QR menyusul. Usulanku: kode ketik dulu, QR di fase 4b.
4. **Nama sendiri anggota.** `setDisplayName` wajib setelah buat/gabung. Pakai `user.name` sebagai default, boleh diubah?

## 3. Fase

### Fase 1: fondasi state (satu PR kecil), SELESAI

- `familyStore` (Pinia, setup store) menggantikan `familyAccess`:
  - `familyId`/`role` dari `session.user.family` (perlu setter di `sessionStore`, seperti `setAvatar`, supaya create/join/leave langsung terlihat).
  - `status`: `none | loading | locked | ready | error`; `locked` berarti anggota belum punya key (`openFamilyKey` → `pending`).
  - `details` (`getFamily`), `members` (`getMembers`), `keyState`, `rotationRequired`.
  - `load()` memanggil `openFamilyKey` → `getFamily` + `getMembers` + `refreshOwnName`; reset saat user ganti (pola `wallets`).
  - Peta `FamilyKeyError`/`FamilyInviteError` ke teks: `familyErrorCopy.ts` (pola `walletErrorCopy.ts`), termasuk `rotationInProgress` + `expiresAt` (423), `storageUnavailable`, `rolledBack`, `secretRolledBack`.
- `familySecrets.ts` di luar Pinia (pola `registrationSecrets.ts`): menahan Family Secret Key hanya sampai Kit disimpan.
- Catatan hasil: `FamilyKeySheet` sudah memakai `unlockWithSecret` (kunci sungguhan) karena `familyAccess` harus hilang; sisanya di fase 3. Halaman Family masih menampilkan nama, anggota, grafik, dan transaksi prototype. Layar Kit belum dijaga router (dikerjakan di fase 2 bersama `familySecrets`). `?scenario=family-key` masih memaksa tampilan terkunci.
- Guard router: tanpa family, `/family` → `family-start`; dengan family, `family-start/create/join` → `/family`. Flow create/join dijaga urutannya seperti `registrationGuard`.
- Hapus `familyAccess`; `HomePage` dan banner memakai `familyStore`.

### Fase 2: buat family, SELESAI

- `FamilyCreatePage`: `createFamily(name)` (RSA-4096, beberapa detik; ganti `useGeneration` tiruan dengan status nyata), lalu `setDisplayName`. Secret key ke `familySecrets`.
- `FamilyKitPage`: `SecretKeyKit` dengan key dan nama asli, PDF Emergency Kit, tidak boleh lanjut sebelum disimpan. Kasus `storageUnavailable`: family sudah jadi, jangan buat lagi (§5.6).
- Test: unit halaman (mock `family/di`), e2e dengan `mockApi` diperluas (endpoint family).
- Catatan hasil: `familyStore.create` mencatat family ke session sebagai `Owner` sebelum langkah lain, lalu menyimpan nama sendiri dari `user.name` (kegagalannya tidak menggagalkan pembuatan; `nameNeeded` ditanyakan di fase 3). Guard `family-kit` hanya membuka Kit selama `familySecrets` berisi key. PDF Kit memakai `kitPainter` bersama Emergency Kit akun. Nama anggota sendiri tidak diuji di e2e (butuh seluruh backend family; ada di `familyFlow.spec.ts`). Review PR #20: Kit meminta konfirmasi pengguna (browser tidak tahu apakah file tersimpan), sign-out paksa tidak pernah ditahan, nama anggota disegel di latar belakang, dan create yang tidak terjawab dicek lewat `GET /family/{id}` (sisa risiko: server baru meng-commit setelah pengecekan). Setelah Kit ditinggalkan tanpa disimpan, key hilang: `changeSecretKey` (fase 6) adalah jalan keluarnya.

### Fase 3: halaman Family (baca) — selesai

Bentuk sederhana untuk layar yang belum ada di desain: daftar anggota di `FamilyPage` (`FamilyMemberList`), sheet `MemberVerifySheet` (nomor keamanan dalam 12 kelompok; QR-nya menunggu library QR di fase 4a), `OwnNameBanner`, banner rotasi untuk admin tanpa tombol (rotasi = fase 6).

- `FamilyPage`: nama family, jumlah anggota, avatar anggota, `name.state` (`shown`/`none`/`unverified`), loading dan Retry.
- `nameNeeded` → minta user mengisi nama.
- Banner `rotationRequired` (hanya admin, tidak otomatis).
- `FamilyLockedPanel` + `FamilyKeySheet`: `openFamilyKeyWithSecret(familyId, secretKey)`; salah key tampil sebagai error nyata.
- Verifikasi anggota: sheet safety number (`memberSafetyNumber` / `confirmSafetyNumber`), admin lalu `grantPendingMembers`. Layar ini belum ada di desain, perlu desain atau bentuk sederhana dulu.

### Fase 4: undang dan gabung — selesai (4a, 4b)

- 4a, `InviteMemberSheet`: minta Family Secret Key (tidak disimpan), `createInvite`, `current()` diulang tiap `validUntil`, `close()` saat sheet tutup. `MockQr` diganti QR dari `qrFrame` (butuh library render QR yang lolos CSP).
- 4a, `FamilyJoinPage` (kode ketik) → `joinWithCode`; `FamilyInvitationPage` → `readInvite` (preview) lalu join; `pending` + `hasSecretKey` → `FamilyJoinKitPage` meminta Secret Key → `openFamilyKeyWithSecret`. `keyOpened: false` berarti sudah anggota, jangan gabung ulang.
- 4b, scanner kamera nyata (`QrScanner`) → `readInvite` + `joinWithQr`; `codeInvalid` berarti pindai ulang.
- Catatan hasil 4a: QR digambar `QrCode.vue` dengan `qrcode-generator` (SVG path, tanpa gambar/`data:` karena CSP). `InviteMemberSheet` hanya untuk admin dan hanya saat family `ready`; Secret Key opsional dan tidak disimpan. Gabung dengan kode ketik langsung `joinWithCode` (kode tidak punya pratinjau, jadi `FamilyInvitationPage` dan `FamilyJoinKitPage` tidak dipakai; keduanya menunggu 4b untuk pratinjau QR). Setelah gabung, semua hasil menuju `/family`: terbuka, atau terkunci (masukkan Secret Key / tunggu admin). Diuji end-to-end di Chrome dengan dua akun terhadap backend asli: undang, gabung, Verify, Give key, Verify admin, lalu family terbuka. Temuan di jalan: tombol Invite tampil untuk anggota biasa dan header menulis "0 members" saat terkunci (keduanya diperbaiki); daftar anggota owner tidak ikut berubah saat orang lain gabung, jadi dibaca ulang saat sheet undangan ditutup (belum ada pembaruan otomatis).
- Catatan hasil 4b: kamera dibaca dengan `jsqr` (tanpa worker, aman untuk CSP) dan baru dibuka setelah pengguna menekan "Allow camera". "Upload QR image" di desain tidak dibuat: kode di QR hanya berlaku 30–60 detik. QR yang membawa Secret Key berlanjut ke Family Kit. Diuji e2e dengan kamera tiruan (Chromium); kamera fisik belum diuji. Dari HP lewat IP LAN tidak bisa (kamera butuh secure context).

### Fase 5: wallet family, selesai

- `WalletRepositoryImpl`: baca `GET /wallet?family_id=` (BE sudah memfilter, 403 bila bukan anggota), buka nama/saldo dengan `familyKeyring` (`openFamilyEnvelope`), kirim `key_version`; saldo dari snapshot seperti wallet pribadi.
- Buat wallet family (`POST /wallet` + `family_id`, disegel ke public key family) dan aktifkan `AddWalletTile`/switch di `WalletCreateSheet`; hanya admin. Rename/sleep family butuh `family_id` + `key_version`, tangani `409 key_version` (buka `my-key` ulang lalu segel ulang) dan `423`.
- `wallets` store menggabungkan pribadi + family; `FamilyPage` dan Home memakai itu.
- Daftar member wallet: tanpa nama dari BE (§7 no. 5), gabungkan dengan `display_name` family.

- Catatan hasil: wallet family dibuka dengan key family; envelope tulisan anggota lain hanya dibuka bila key-nya sudah diverifikasi di perangkat ini (kalau tidak: "Unverified wallet"). Wallet baru hanya bisa diakses pembuatnya, jadi **menambah anggota wallet** ikut dibuat (tab Member di halaman wallet); **mengeluarkan** anggota wallet belum (fase 6). Kartu "Spending by member" dan undangan lewat email di tab Member (prototype) dihapus. Form transaksi baru tetap menawarkan wallet family seperti desain, tapi belum ada transaksi yang dikirim. Diuji dengan library asli dan backend tiruan (`familyFlow.spec.ts`); belum diuji ke backend asli.

### Fase 6: aksi admin, selesai

Belum ada di data layer: `leave`, `revoke` anggota, tambah/cabut admin, ganti nama family (`PUT /family/{id}`). Tambahkan di repository/use case/DTO, lalu UI: tombol "Edit family", keluarkan anggota (**revoke dulu, lalu rotasi**; `rotateFamilyKey` dengan progres), `changeSecretKey` dengan Kit baru, `abortRotation` dengan konfirmasi.

- Catatan hasil: belum ada di desain, jadi dibuat sheet sederhana (`FamilySettingsSheet`, `ManageMemberSheet`, `RotationSheet`). Rotasi mempertahankan key untuk anggota yang sudah memegangnya; yang masih menunggu tetap menunggu. Keluarkan anggota wallet ada di tab Member. Diuji dengan library asli dan backend tiruan; belum diuji ke backend asli atau dilihat di browser.

### Fase 7: transaksi/grafik family

Selesai 24 Des 2026: BE mengembalikan transaksi semua anggota lewat `GET /transaction?family_id=`. Grafik (7 hari terakhir) dan Top transactions (bulan ini) memakai data asli, dan wallet family bisa dipakai di form transaksi. `data/prototype/family.ts` sudah dihapus.

## 4. Risiko

- **Anti-rollback/Web Locks:** di luar secure context key tidak diterima (`storageUnavailable`). Dev di `http://localhost` aman; akses lewat IP LAN tidak. Tampilkan pesan jelas.
- **Kandidat rotasi di IndexedDB:** reload di tengah rotasi harus melanjutkan, jangan memulai baru. Sudah ditangani di data layer, UI hanya menampilkan `rotationInProgress`.
- **Satu family per user (400):** guard di FE tidak menggantikan error BE.
- **RSA-4096 di main thread** bisa membekukan UI saat create. Pertahankan status "Generating…", pertimbangkan Worker bila terasa.
- **CSP:** library QR (render dan scan) mungkin perlu perubahan `build/contentSecurityPolicy.ts`.
- **Test e2e:** `mockApi` perlu fake backend family yang memakai library asli (pola `realFamilyServer.ts` di unit test).

## 5. Urutan PR yang disarankan

1. Fase 1 (store, guard, error copy, hapus `familyAccess`)
2. Fase 2 (buat family + Kit)
3. Fase 3 (halaman Family dan buka key)
4. Fase 4a (undang + gabung dengan kode)
5. Fase 5 (wallet family)
6. Fase 6 (aksi admin)
7. Fase 4b (kamera QR), kapan saja setelah 4a
8. Fase 7 setelah BE memperbaiki gap transaksi

Update `CLAUDE.md` dan `docs/api-contract.md` §3.4/§5.6/§7 (no. 8) di tiap PR yang mengubah statusnya.
