# Uangku API Contract — untuk Web Client (Uangku-FE)

Dokumen serah-terima untuk agent/engineer Frontend yang mengganti data prototipe di `src/data/`
dengan request ke backend Uangku-BE.

- **Sumber kebenaran:** repo `uangkuid/Uangku-BE`. Sesi web
  ([PR #223](https://github.com/uangkuid/Uangku-BE/pull/223)) sudah merge ke `main`; CORS
  ber-credentials (§1.1) diverifikasi di branch `feat/web-cors-credentials` pada 1 Des 2026. Kalau
  dokumen ini dan kode BE berbeda, kode BE yang benar. Laporkan perbedaannya.
- **Dokumen BE yang dirujuk:** `docs/web-auth.md` (sesi web, cookie refresh token) dan
  `docs/encryption.md` (kripto Zero-Knowledge). Bagian penting keduanya sudah dirangkum di sini.
- **Kripto:** pakai paket **`@uangku/core-crypto`** (sudah ada di `package.json`). Ini library yang
  sama dengan client mobile (`Uangku-Mobile-Core-Lib`), dikompilasi ke JS di atas WebCrypto. Jangan
  menulis ulang derivasi atau enkripsi sendiri (§3).
- **Bagaimana dokumen ini dibuat:** setiap contoh response di bawah diambil dari request sungguhan ke
  API (feature test di database test, 29 Nov 2026), bukan dikarang. Nilai `CT_*`, `PUB`, `WRAPPED_*`
  adalah placeholder untuk ciphertext dan kunci.
- **OpenAPI:** BE juga punya spec yang di-generate dari kode (`php artisan l5-swagger:generate`, UI di
  `/api/documentation`). Spec itu lengkap untuk _request_, tapi isi `data` di response hampir semuanya
  ditulis `object`. Untuk bentuk response, pakai dokumen ini.

---

## Daftar isi

1. [Aturan dasar](#1-aturan-dasar)
2. [Sesi & autentikasi web](#2-sesi--autentikasi-web)
3. [Kripto Zero-Knowledge di klien](#3-kripto-zero-knowledge-di-klien)
4. [Referensi endpoint](#4-referensi-endpoint)
5. [Alur end-to-end](#5-alur-end-to-end)
6. [Rate limit](#6-rate-limit)
7. [Known gaps & quirks BE](#7-known-gaps--quirks-be)
8. [Setup development lokal](#8-setup-development-lokal)

---

## 1. Aturan dasar

### 1.1 Base URL & topologi

- Semua endpoint di bawah **`/api`**. Path di dokumen ini ditulis tanpa prefix itu: `GET /wallet` artinya
  `GET /api/wallet`.
- FE membaca base URL dari `VITE_API_BASE_URL` saat build (`core/network/http.ts`, `apiUrl`). Kalau
  kosong, dipakai `/api` di origin app sendiri. Di lokal, `/api` diteruskan proxy Vite ke Laravel (§8).
- Ada dua topologi produksi yang didukung:

|                            | Same-origin (paling sederhana)                     | Subdomain (cross-origin, same-site)                                            |
| -------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------ |
| Contoh                     | `app.uangku.com/api/*` di-reverse-proxy ke Laravel | app di `app.uangku.com`, API di `uangku.com/api`                               |
| `VITE_API_BASE_URL`        | kosong                                             | `https://uangku.com/api`                                                       |
| CORS di BE                 | tidak perlu                                        | wajib, dengan credentials (di bawah)                                           |
| Preflight `OPTIONS`        | tidak ada                                          | setiap request dengan `Authorization`/`X-Client-Type`/JSON, di-cache `max_age` |
| `AUTH_WEB_ALLOWED_ORIGINS` | `https://app.uangku.com`                           | `https://app.uangku.com`                                                       |

**Topologi subdomain**: cookie refresh tetap jalan karena app dan API ada di _site_ yang sama
(domain terdaftar `uangku.com`). `SameSite=Strict` hanya memblokir request antar-site, dan cookie
`__Host-` milik `uangku.com` tetap terkirim. Syaratnya:

- App dan API harus satu domain terdaftar dan keduanya HTTPS. Domain lain (misalnya `uangku.app` →
  `uangku.com`) membuat cookie tidak terkirim (cross-site).
- BE mendukungnya lewat `config/cors.php` (commit `f40fba4`, branch `feat/web-cors-credentials`,
  diverifikasi 1 Des 2026). Isi `CORS_ALLOWED_ORIGINS` dengan origin app (dipisah koma, mis.
  `https://app.uangku.com`). Hanya origin itu yang diizinkan memakai credentials, dengan method
  `GET/POST/PUT/DELETE`, header di §1.2, `exposed_headers: ['Retry-After']`, dan `max_age` 7200.
  Tanpa variabel itu berlaku default Laravel (`*` tanpa credentials), dan browser menolak request
  ber-cookie.
- Dua lapis CSRF lain (`SameSite=Strict` dan allowlist `Origin`) tetap berlaku.

### 1.2 Header

| Header          | Kapan                                          | Nilai                                                             |
| --------------- | ---------------------------------------------- | ----------------------------------------------------------------- |
| `Accept`        | semua request                                  | `application/json`                                                |
| `Content-Type`  | request dengan body                            | `application/json` (kecuali upload avatar: `multipart/form-data`) |
| `Authorization` | endpoint bertanda 🔒                           | `Bearer <access token>`                                           |
| `X-Client-Type` | `register`, `login`, `refresh-token`, `logout` | `web` (wajib untuk web client)                                    |
| `Origin`        | `refresh-token`, `logout`                      | diisi otomatis oleh browser                                       |

FE selalu memakai `fetch(..., { credentials: 'include' })`. Di topologi same-origin hasilnya sama
dengan `same-origin`, dan di topologi subdomain cookie refresh ikut terkirim ke API (§1.1).

### 1.3 Amplop response

Semua response (kecuali 429, lihat bawah) memakai amplop yang sama:

```json
{ "status": 200, "message": "Success get family.", "data": {} }
```

Endpoint list yang di-paginate menambah `meta`, dan `data` berisi **array biasa**:

```json
{
  "status": 200,
  "message": "Success get transaction.",
  "data": [{}],
  "meta": { "current_page": 1, "total_data": 42, "total_page": 5 }
}
```

- Ukuran halaman **tetap 10**. Hanya `GET /transaction` yang menerima `per_page`.
- Halaman berikutnya: query `?page=2` (paginator standar Laravel).
- `GET /wallet` dan `GET /categories` mengisi `meta.total_page` dengan salah. Lihat §7.

### 1.4 Menentukan sukses atau gagal

`body.status` **tidak selalu sama** dengan HTTP status:

| Kasus                                                   | HTTP    | `body.status` |
| ------------------------------------------------------- | ------- | ------------- |
| Error di `/otp/send/*`                                  | 400     | 404           |
| Error database yang tidak tertangkap (`QueryException`) | **200** | 500           |

**Aturan untuk client:** anggap request gagal kalau HTTP status bukan 2xx **atau** `body.status >= 400`.
Untuk menentukan _jenis_ error, pakai HTTP status, kecuali kasus `QueryException` di atas
(HTTP 200 dengan `body.status: 500`), yang diperlakukan sebagai 500.

### 1.5 Bentuk error

| HTTP | Arti                                                                                                                           | `data`                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| 400  | Validasi gagal                                                                                                                 | `{ "field": ["pesan", ...] }`         |
| 400  | Error bisnis (mis. "Users cannot create more than one family.")                                                                | `null`                                |
| 401  | Access token tidak ada, expired, atau token refresh dipakai sebagai Bearer                                                     | `null`, `message: "Unauthenticated."` |
| 403  | Bukan anggota wallet/family, bukan admin, atau akun diblokir                                                                   | `null`                                |
| 404  | Route tidak ada (`"Data not found"`)                                                                                           | `null`                                |
| 409  | Gagal di register (OTP salah, akun sudah ada), change-password                                                                 | `null`                                |
| 423  | `pre-change-password`: pemeriksaan keamanan gagal                                                                              | `null`                                |
| 429  | Rate limit. **Bukan amplop Uangku**: body default Laravel `{ "message": "Too Many Attempts." }` + header `Retry-After` (detik) | —                                     |
| 500  | Error server. `data` bisa berisi string pesan exception                                                                        | string / `null`                       |

Akun suspended/banned: setiap request terautentikasi dibalas
`403 "Akun Anda telah dinonaktifkan. Silakan hubungi dukungan."`. Arahkan ke halaman login dengan pesan itu.

Pesan error dari server campur bahasa Inggris dan Indonesia, dan bukan untuk ditampilkan apa adanya
kecuali disebutkan di sini. Petakan ke copy UI sendiri berdasarkan endpoint + HTTP status.

### 1.6 Tipe data

- **ID:** UUID (string), semua resource.
- **Timestamp:** ISO 8601 dalam **dua format**: `2026-11-29T23:30:36+07:00` (mayoritas) dan
  `2026-11-29T16:30:36.000000Z` (UTC, di `transaction-type` dan sub-category). Keduanya bisa langsung
  di-parse dengan `new Date()`.
- **Boolean dari DB** kadang berupa angka: `config.is_pin_enabled` bernilai `0`/`1`.
- **Ciphertext:** string opaque. Server tidak pernah memeriksa atau mengubahnya (lihat §3).

---

## 2. Sesi & autentikasi web

Ringkasan dari `docs/web-auth.md` BE, ditambah perilaku yang terverifikasi.

### 2.1 Token

|               | Isi               | Masa berlaku                    | Disimpan di                                                              |
| ------------- | ----------------- | ------------------------------- | ------------------------------------------------------------------------ |
| Access token  | JWT, `data.token` | 60 menit                        | **Memori saja** (state Pinia yang _tidak_ dipersist)                     |
| Refresh token | JWT               | 7 hari, dirotasi setiap dipakai | Cookie `HttpOnly` (`__Host-uangku_rt`), **tidak bisa dibaca JavaScript** |

Jangan simpan access token di `localStorage`, `sessionStorage`, IndexedDB, atau cookie.

Masa berlaku di atas adalah default; keduanya bisa diatur lewat env BE (`JWT_TTL` dalam menit,
`JWT_REFRESH_TOKEN_TTL_DAYS`). Jangan hardcode: kalau butuh, baca klaim `exp` dari access token.

Dengan `X-Client-Type: web`, refresh token **tidak pernah** muncul di body response, dan **dilarang**
dikirim di body request (400 kalau dikirim). Cookie hanya dibaca kalau header itu ada.

### 2.2 Saat app load atau reload

1. Panggil `POST /auth/refresh-token` (tanpa body) **satu kali** sebelum merender halaman terproteksi.
2. `200` berarti masih login: simpan `data.token`. `401` atau `403` akun diblokir berarti tampilkan
   login. `403 "Origin not allowed"` **bukan** alasan logout (cookie tidak disentuh server), lihat
   tabel §2.3.
3. Refresh hanya mengembalikan access token. **Kunci tidak ikut kembali**: setelah reload user harus
   memasukkan password (dan Secret Key) lagi untuk membuka data terenkripsi (§3.5, §5.3).

**Tanpa jawaban server (mode offline, `docs/offline-mode-plan.md` §5.2, di balik flag).** Di perangkat yang
sudah pernah login online (§3.5), refresh yang gagal karena jaringan atau 5xx, atau belum dijawab dalam 5 detik, membuka layar unlock
lokal. Refresh-nya tidak dibatalkan. `401` atau akun diblokir tetap berarti login online.

### 2.3 Refresh single-flight (wajib)

Setiap refresh token hanya bisa dipakai **sekali**. Dua refresh dengan cookie yang sama dianggap
pencurian token, dan server mencabut **semua** sesi user, termasuk di HP-nya.

- Di dalam satu tab, semua request yang kena `401` bersamaan menunggu **satu** refresh yang sama.
- Antar tab, serialkan dengan Web Locks (`navigator.locks.request('uangku-auth', ...)`). Web Locks butuh
  secure context: HTTPS atau `http://localhost`.
- `login` dan `logout` memakai lock yang sama.
- Jangan pernah membatalkan (abort) request refresh yang sedang jalan.
- Setelah refresh, ulangi request yang gagal **satu kali** saja.
- **Jangan auto-refresh untuk endpoint `/auth/*`.** Contohnya `POST /auth/login` yang gagal membalas
  400, sedangkan `/auth/refresh-token` dan `/auth/logout` punya penanganan sendiri. Contoh kode di
  `docs/web-auth.md` §6.2 belum mengecualikan ini.
- Kecuali endpoint PIN (`/auth/pin*`, §4.7): itu request biasa dari user yang sudah login, jadi `401`
  di sana berarti access token kedaluwarsa dan harus di-refresh. PIN atau OTP salah dibalas `400`.
  Sama untuk `pre-change-password` dan `change-password` (§4.5): password lama atau OTP salah dibalas `400`.
  Juga `/auth/passkey/unlock` dan `/auth/passkey/unlock/options` (§4.13).

| Respons `POST /auth/refresh-token` (web)                       | Tindakan client                                                  |
| -------------------------------------------------------------- | ---------------------------------------------------------------- |
| `200`                                                          | Simpan `data.token`                                              |
| `200`, tapi `sub` token bukan user tab ini                     | Buang token dan sesi tab ini, jangan ulangi request, lalu §2.2   |
| `401` (cookie tidak ada, expired, dicabut, atau dipakai ulang) | Cookie sudah dihapus server, tampilkan login                     |
| `403` akun diblokir                                            | Cookie sudah dihapus, tampilkan login + `message`                |
| `403 "Origin not allowed"`                                     | Salah konfigurasi server/proxy (bukan salah user), jangan logout |
| `429`                                                          | Tunggu `Retry-After`, **jangan** logout                          |
| `5xx` / jaringan                                               | Coba lagi nanti, **jangan** logout                               |

### 2.4 Sinkronisasi antar tab

Siarkan `login` dan `logout` lewat `BroadcastChannel`. Tab yang menerima harus membuang access token,
`UnlockedSession`, dan data user lama. Tanpa ini, setelah ganti akun di satu tab, tab lain masih
menampilkan akun lama dan refresh berikutnya memberinya token akun baru.

### 2.5 Logout

`POST /auth/logout` 🔒 dengan `X-Client-Type: web`, tanpa body, di dalam lock `uangku-auth`.

| Status | Tindakan                                                                                                                                                                                            |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `200`  | Cookie dihapus server, `session.destroy()`, buang state lokal, siarkan `logout`                                                                                                                     |
| `401`  | Lepaskan lock, `refresh()`, ulangi sekali. Kalau refresh juga `401`, anggap sudah logout                                                                                                            |
| `403`  | Cookie milik user lain (login ulang di tab lain), buang state lokal tab ini, jangan ulangi, jangan siarkan `logout` (tab lain milik akun baru). Bisa juga akun diblokir atau `"Origin not allowed"` |

Logout yang gagal tidak menghapus cookie (hanya refresh-token yang menghapusnya saat 401/403).

### 2.6 Setelah change/reset password

Keduanya mencabut **semua** sesi. Server juga menghapus cookie refresh di response sukses. Buang access
token, `destroy()` semua objek sesi kripto, siarkan `logout`, lalu arahkan langsung ke login.

---

## 3. Kripto Zero-Knowledge di klien

Server tidak pernah melihat password, Secret Key, private key, atau data finansial dalam bentuk
plaintext. Semua enkripsi/dekripsi terjadi di browser.

### 3.1 Pakai `@uangku/core-crypto`

```ts
import { UangkuCrypto, UangkuCryptoError, type UnlockedSession } from '@uangku/core-crypto'

const crypto = new UangkuCrypto()
```

Library ini menangani derivasi 2SKD (PBKDF2 + HKDF, normalisasi password NFC), keypair RSA-OAEP 4096,
keypair tanda tangan ECDSA P-256, wrap kedua private key, dan envelope v3 (enkripsi hybrid + konteks +
tanda tangan). Formatnya sama dengan client mobile, jadi data yang dibuat di HP bisa dibuka di web,
begitu juga sebaliknya. Jangan menulis ulang langkah-langkah ini dengan `crypto.subtle`. Spesifikasi
lengkapnya ada di backend, `docs/encryption.md` §4.3.

| Kebutuhan API                                                            | Method library                                                                                                                          | Hasil yang dikirim ke server                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Register                                                                 | `generateSecretKey()` → `prepareRegistration(password, secretKey, iterations)`                                                          | `salt` = `saltBase64`, `iterations`, `auth_key` = `authKey`, `public_key` = `publicKeyBase64`, `wrapped_private_key` = `wrappedPrivateKeyBase64`, `sign_public_key` = `signPublicKeyBase64`, `wrapped_sign_private_key` = `wrappedSignPrivateKeyBase64`. Hasilnya juga memuat `session` (sudah terbuka) |
| Login (langkah 1)                                                        | `prepareLogin(password, secretKey, salt, iterations)` (`salt`/`iterations` dari `POST /auth/salt`)                                      | `auth_key` = `authKey`. Simpan `preparation`                                                                                                                                                                                                                                                            |
| Login (langkah 2)                                                        | `completeLogin(preparation, wrapped_private_key, public_key, wrapped_sign_private_key, sign_public_key)` (semuanya dari response login) | → `UnlockedSession`. Library membuktikan kedua public key cocok dengan private key-nya (`KEY_MISMATCH` kalau tidak)                                                                                                                                                                                     |
| Ganti password / Secret Key                                              | `changeCredentials(session, newPassword, newSecretKey, iterations)`                                                                     | `new_salt`, `new_iterations`, `new_auth_key`, `new_wrapped_private_key`, `new_wrapped_sign_private_key`                                                                                                                                                                                                 |
| Lupa password                                                            | `resetCredentials(newPassword, newSecretKey, iterations)`                                                                               | `new_salt`, `new_iterations`, `new_auth_key`, `new_public_key`, `new_wrapped_private_key`, `new_sign_public_key`, `new_wrapped_sign_private_key`                                                                                                                                                        |
| Enkripsi field                                                           | `sealEnvelope(session, userId, recipientPublicKeyBase64, context, plaintext)`                                                           | string envelope v3 JSON, dikirim apa adanya                                                                                                                                                                                                                                                             |
| Penanda tangan envelope                                                  | `envelopeSigner(envelopeJson)`                                                                                                          | `kid` (user id penulis), sebelum membuka                                                                                                                                                                                                                                                                |
| Dekripsi field                                                           | `openEnvelope(session, envelopeJson, context, signerPublicKeyBase64)`                                                                   | plaintext, hanya kalau tanda tangan cocok untuk konteks itu                                                                                                                                                                                                                                             |
| Segel ulang (data yang ditandatangani sebelum penulisnya reset password) | `resealEnvelope(session, userId, envelopeJson, context, retainedSignerKeys, recipientPublicKeyBase64, newContext)`                      | envelope baru untuk revisi berikutnya                                                                                                                                                                                                                                                                   |
| Fingerprint key (verifikasi anggota family)                              | `keyFingerprint(publicKeyBase64, signPublicKeyBase64)`                                                                                  | `safetyNumber`, `qrPayload`                                                                                                                                                                                                                                                                             |
| Cache lokal terenkripsi (opsional, tidak menyentuh server)               | `createCacheKey` / `openCacheKey` / `rewrapCacheKey` / `sealCacheChunk` / `openCacheChunk`                                              | —                                                                                                                                                                                                                                                                                                       |

`context` adalah `new EnvelopeContextInput(table, recordId, field, scope, revision)` (§3.3). Pembaca
menghitung konteksnya sendiri dari record yang ia minta, tidak pernah dari isi envelope.

- `iterations`: pakai `crypto.defaultKdfIterations` untuk akun baru. Untuk login, pakai nilai dari
  `/auth/salt` (per user). Jangan di-hardcode.
- `change-password` juga butuh `old_auth_key`. Library tidak menyimpannya, jadi minta user memasukkan
  password lama, lalu panggil `prepareLogin(...)` dengan salt user untuk mendapat `authKey` lama.
- Error dilempar sebagai `UangkuCryptoError` dengan `code`: `SESSION_DESTROYED`, `INVALID_ARGUMENT`,
  `INVALID_SECRET_KEY_FORMAT`, `INVALID_CIPHERTEXT_FORMAT`, `UNSUPPORTED_VERSION`,
  `ENCRYPTION_FAILURE`, `DECRYPTION_FAILURE`, `INTEGRITY_CHECK_FAILURE`, `KEY_GENERATION_FAILURE`,
  `KEY_DERIVATION_FAILURE`, `KEY_MISMATCH`, `SIGNATURE_INVALID`, `INVALID_ENVELOPE_CONTEXT`,
  `UNTRUSTED_KEY`, `NOT_AVAILABLE`, `UNKNOWN`. Petakan ke pesan UI. Contohnya `completeLogin` yang
  gagal dengan `DECRYPTION_FAILURE` setelah login 200 berarti data kunci di server rusak atau tidak
  kompatibel, dan `KEY_MISMATCH` berarti server mengirim public key yang bukan milik akun ini.
- PBKDF2 600k iterasi butuh waktu beberapa ratus milidetik sampai beberapa detik. Tampilkan indikator
  loading. Kalau UI tetap patah-patah, jalankan library di Web Worker.
- Library masih snapshot, jadi API-nya bisa berubah. Pin versinya dan cek changelog setiap upgrade.
  Kode family butuh `0.0.1-snapshot.5.1` atau lebih baru: Family Secret Key, undangan, dan nama anggota
  (`rotateFamilyKeyWithNewSecret`, `createFamilyInvite`, `rekeyFamilyMemberName`).

### 3.2 Yang dikerjakan library di balik layar (untuk referensi)

```text
rawSalt   = base64_decode(salt)                       // 16 byte mentah
kdfPass   = PBKDF2-HMAC-SHA256(NFC(password), rawSalt, iterations, 32 byte)
kdfSecret = HKDF-SHA256(ikm = secretKey, salt = rawSalt, info = "uangku-secretkey-v1", 32 byte)
unlockKey = kdfPass XOR kdfSecret                      // tidak pernah keluar dari browser
authKey   = base64( HKDF-SHA256(ikm = unlockKey, info = "uangku-auth-v1", 32 byte) )
```

- Keypair user: RSA-OAEP 4096 / SHA-256. Private key di-wrap AES-256-GCM dengan `unlockKey`.
- Keypair tanda tangan: ECDSA P-256. Private key di-wrap AES-256-GCM dengan
  `HKDF(unlockKey, "uangku-sign-wrap-v1")`.
- Envelope v3 field finansial: `{ "v": 3, "kid", "ek", "ct", "sig" }`. `ct` dienkripsi AES-256-GCM
  dengan `dataKey` 32 byte acak per field dan konteks `uangku-env-v3|table|record|field|scope|revision`
  sebagai AAD, `ek` adalah `dataKey` yang dienkripsi RSA-OAEP, dan `sig` adalah tanda tangan ECDSA
  penulis (`kid`) atas konteks, `kid`, `ek`, dan `ct`. Envelope v2 ditolak.
- Secret Key berformat `ORATA-XXXXXX-XXXXXX-XXXXX-XXXXX-XXXXX`; key yang dibuat sebelum nama Orata berawalan
  `UANGKU-` (lihat `Uangku-BE/docs/encryption.md` §1). Keduanya diterima; prefix ikut menjadi kunci, jadi tidak boleh
  ditulis ulang. Membaca `ORATA-` butuh `@uangku/core-crypto` `0.0.1-snapshot.7.1` atau lebih baru, dan key baru
  berawalan `ORATA-` sejak `0.0.1-snapshot.8.1`.

### 3.3 Field yang dienkripsi

| Field                                                                                     | Dienkripsi ke public key                          | Konteks `(table, record, field, scope, revision)`                                               |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `wallet.name`, `wallet.amount` (saldo awal)                                               | user (wallet pribadi) atau family (wallet family) | `(wallets, id wallet, name\|amount, id wallet, wallet.revision)`                                |
| `transaction.amount`, `transaction.description` (tersimpan & dikembalikan sebagai `note`) | pemilik wallet: user atau family                  | `(transactions, id transaksi, amount\|note, id wallet, transaction.revision)`                   |
| `snapshot.balance` (dikirim sebagai `balance`)                                            | sama dengan wallet-nya                            | `(wallet_snapshots, id wallet, balance, id wallet, snapshot.revision)`                          |
| `start_date_month`; `PUT /user/date`                                                      | user                                              | `(user_configs, user id, start_date_month, user id, 1)`                                         |
| `family.name`                                                                             | family                                            | `(families, id family, name, id family, family.revision)`                                       |
| `family.wrapped_private_key` (per member)                                                 | public key **member** yang bersangkutan           | `(family_member_keys, user id member, wrapped_private_key, id family, key_version)`             |
| `family_member.display_name` (nama anggota)                                               | family                                            | `(family_members, user id member, display_name, id family, display_name_revision)`              |
| `family.secret_kek`                                                                       | family                                            | `(family_keys, id family, secret_kek, id family, secret_generation)`, dibuat dan dibuka library |

Semua envelope ditandatangani penulisnya (`kid` = user id-nya). Id record (`wallets`, `transactions`,
`families`) **dibuat klien** sebelum POST (UUID lowercase), karena id itu bagian dari konteks. `revision`
dimulai dari 1 dan naik 1 setiap update; update wajib mengirim revisi tersimpan + 1 dengan envelope yang
disegel untuk revisi itu (`409` + `data.revision` kalau ada penulis lain lebih dulu). Pembaca menolak
revisi yang lebih rendah dari yang pernah ia lihat (anti-rollback).

Public key sendiri (enkripsi dan verifikasi tanda tangan): dari `UnlockedSession`
(`publicKeyBase64`, `signPublicKeyBase64`), yang sudah dibuktikan `completeLogin`, **bukan** dari
response server. Public key family: dari `GET /family/{id}/my-key`.

**Tidak dienkripsi oleh klien:** `user.name`, email, nama sub-category, ID, timestamp.

**Bentuk plaintext sebelum dienkripsi:**

- Angka: **string integer rupiah utuh**, tanpa pemisah ribuan, tanpa simbol (`"150000"`), `-` di depan
  untuk negatif, muat di 64-bit. Nominal transaksi disegel **positif**; arahnya dari `transaction_type`
  (`Income` menambah saldo, `Spending` mengurangi). FE membaca nilai mutlaknya, jadi pengeluaran yang
  tersegel negatif tetap terbaca benar. Client mobile harus memakai konvensi yang sama. Saldo snapshot
  boleh negatif.
- Tanggal: ISO 8601 `YYYY-MM-DD`.

### 3.4 Kunci family

Aturan lengkapnya ada di dua tempat: backend `docs/encryption.md` §9 sampai §9.4, serta core lib
`docs/core_crypto.md`. Di web, semua langkah yang butuh kripto **sudah dibungkus** di `features/family`.
Layar cukup memanggil `familyKeyUseCases`, `familyInviteUseCases`, dan `familyMemberUseCases` (`di.ts`)
dan tidak memanggil method library di bawah ini secara langsung.

| Kebutuhan                                            | Method library                                                                                                                         | Dipakai di                                                       |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Buat family                                          | `createFamilyKey`, `generateSecretKey`, `sealFamilySecret`                                                                             | `createFamily`                                                   |
| Buka wrap milik sendiri (`my-key`)                   | `openFamilyKey(session, userId, familyId, keyVersion, publicKey, wrap, granterSignKeys)`                                               | `openFamilyKey`                                                  |
| Bungkus key untuk anggota                            | `grantFamilyKey(session, userId, familyKey, FamilyMemberInput)`                                                                        | `grantPendingMembers`                                            |
| Rotasi: key kandidat dan wrap anggota                | `rotateFamilyKey` (tanpa Secret Key), `rotateFamilyKeyWithSecret` (Secret Key tetap), `rotateFamilyKeyWithNewSecret` (Secret Key baru) | `rotateFamilyKey`                                                |
| Rotasi: pindahkan satu record                        | `rekeyFamilyEnvelope(…)`; nama anggota: `rekeyFamilyMemberName(…, adminIds, writerSignKeys)`                                           | `rotateFamilyKey`                                                |
| Rotasi: segel ulang Secret Key ke kandidat yang sama | `resealFamilySecret`, `sealFamilySecret`                                                                                               | `rotateFamilyKey`                                                |
| Buka key dengan Family Secret Key                    | `selfGrantFamilyKey(…, secretKey, fingerprint)`                                                                                        | `openFamilyKeyWithSecret`                                        |
| Ganti Family Secret Key tanpa rotasi                 | `generateSecretKey`, `sealFamilySecret`                                                                                                | `changeSecretKey`                                                |
| Undangan (pengundang)                                | `createFamilyInvite`, `familyInviteCode`, `familyInviteQrFrame`                                                                        | `createInvite`                                                   |
| Undangan (penerima)                                  | `parseFamilyInviteQr`, `openFamilyInvitePreview`, `openFamilyInviteSecret`, `normalizeFamilyInviteCode`                                | `readInvite`, `joinWithQr`, `joinWithCode`                       |
| Nama anggota                                         | `openFamilyMemberName(familyKey, memberId, revision, envelope, adminIds, signerKeys)`                                                  | `getMembers`, `refreshOwnName`                                   |
| Buka data family                                     | `openFamilyEnvelope(familyKey, envelope, context, writerSignKey)`                                                                      | nama family (`getFamily`), wallet family; transaksi family belum |
| Segel data family                                    | `sealEnvelope(session, userId, familyKey.publicKeyBase64, context, plaintext)`                                                         | `setDisplayName`, wallet family; transaksi family belum          |
| Safety number                                        | `keyFingerprint(publicKey, signPublicKey)`                                                                                             | `memberSafetyNumber`                                             |

Aturan yang dijaga core:

- **Key yang sudah terbuka** disimpan di `core/crypto/familyKeyring`, hanya di memori. `keyring.clear()`
  dan pergantian akun ikut menghapusnya.
- **Data family** disegel ke `familyKeyring.get(id).publicKeyBase64`, dengan `key_version` = `keyVersion`
  dikirim di setiap penulisan family. `409` dengan `data.key_version` berarti family sudah dirotasi:
  buka `my-key` lagi, lalu segel ulang.
- **Kepercayaan ke anggota lain hanya dari pin lokal** (`core/crypto/keyPins`), tidak pernah dari
  response yang membawa key atau envelope mereka.
  - Pin baru berstatus `unverified`. Statusnya menjadi `verified` setelah safety number dibandingkan
    langsung dengan orangnya (`memberSafetyNumber` lalu `confirmSafetyNumber`).
  - Key yang berubah membuat pin berstatus `changed`.
  - Wrap hanya dibuat untuk anggota `verified`. Data anggota lain hanya dibuka dengan signing key
    `verified` atau signing key lama yang masih disimpan.
- **Anti-rollback:** versi `my-key` tertinggi yang pernah **diterima** disimpan per akun dan family.
  - Disimpan di `localStorage` `uangku.family-key-version.<userId>.<familyId>`, dan ditulis di dalam
    Web Lock.
  - `my-key` yang versinya lebih rendah ditolak (`rolledBack`).
  - Membuka kandidat yang belum di-commit tidak menaikkan versi ini.
  - Kalau browser tidak mau menyimpannya, versi itu tidak diterima (`storageUnavailable`). Pengecekan
    tidak dilewati diam-diam. Ini berlaku juga setelah commit rotasi.
  - Tanpa Web Locks (di luar secure context) tab-tab tidak bisa diserialkan, jadi versi juga tidak
    diterima.
- **Kandidat rotasi** disimpan di IndexedDB (`uangku-family` / `rotation-candidates`) **sebelum**
  record pertama diunggah.
  - Kandidat yang sama dipakai lagi untuk setiap percobaan di versi itu, termasuk setelah abort,
    kedaluwarsa, atau reload.
  - Kandidat dihapus setelah versi itu berlaku.
  - Tanpa IndexedDB, rotasi tidak dimulai.
  - Id rotasi dari server disimpan bersamanya, dan wajib dikirim di setiap batch dan commit. Rotasi
    milik user ini yang id-nya tidak diketahui tidak dilanjutkan dan tidak dibatalkan otomatis.
- **Family Secret Key** dibuat di perangkat dan tidak pernah dikirim ke server atau disimpan. Use case
  mengembalikannya sekali untuk Family Kit (`createFamily`, `changeSecretKey`, `newSecretKey` dari
  rotasi). Jangan menaruhnya di log, storage, atau URL.
  - Rotasi setelah ada pemegang key yang keluar **selalu** menggantinya, karena mereka masih tahu yang
    lama. Rotasi lain membawanya lewat `secret_kek`, tanpa ada yang mengetik.
  - Kandidat tersimpan yang mungkin bisa dibuka Secret Key lama di-commit dengan Secret Key itu, lalu
    langsung dirotasi sekali lagi dengan yang baru.
  - `secret_generation` tertinggi yang pernah dibuka atau ditulis disimpan di `localStorage`
    `uangku.family-secret-generation.<userId>.<familyId>`. Yang lebih rendah ditolak
    (`secretRolledBack`).
- **Nama anggota** hanya diterima kalau ditandatangani anggota itu sendiri atau admin yang masih aktif,
  dengan key yang dipercaya perangkat ini. Selain itu tampil sebagai `unverified` atau kosong.

Jangan menambal kekurangan library dengan WebCrypto buatan sendiri, karena format kuncinya harus sama
dengan mobile.

### 3.5 Siklus hidup kunci di browser

- `UnlockedSession` dan password **hanya di memori**. Jangan pernah menyimpan plaintext di
  `localStorage`, IndexedDB, atau cookie.
- Secret Key yang dipakai untuk unlock juga ditahan **di memori** (`keyring.secretKey`, dibuang
  bersama kunci lain), supaya sheet Secret Key di My Account bisa menampilkannya dan membuat ulang
  Emergency Kit, baik perangkat ini mengingatnya maupun tidak (keputusan produk, 27 Des 2026).
- **Pengecualian: Secret Key di perangkat tepercaya (keputusan produk, 30 Nov 2026).** Kalau
  "Remember Secret Key on this device" dicentang saat login atau di Emergency Kit setelah register,
  Secret Key disimpan **terenkripsi**,
  seperti trusted device di 1Password (yang web app-nya menyimpan Secret Key sebagai objek AES-256-GCM
  di local storage):
  - `localStorage` `uangku.device-secret-key` hanya berisi
    `{ v: 1, email, kid, enc: 'A256GCM', iv, data }`. `data` adalah Secret Key yang dienkripsi
    AES-256-GCM, dengan email (sudah dinormalisasi) sebagai additional data, supaya entri tidak bisa
    dipindah ke akun lain.
  - Kunci AES-nya `CryptoKey` **non-extractable** di IndexedDB (`uangku-device` / `keys`, dengan id
    `kid`). Byte kuncinya tidak pernah bisa dibaca JavaScript, DevTools, atau backup profil.
  - Kalau kunci atau entri tidak bisa dibaca lagi (site data dihapus sebagian), entri dilupakan dan
    user diminta mengetik Secret Key lagi. Tanpa IndexedDB (sebagian private window), tidak ada yang
    disimpan. Tidak pernah plaintext.

  Setelah reload, unlock cukup memakai password. Ini tidak melemahkan fungsi Secret Key (melindungi
  dari brute-force kalau database server bocor), karena Secret Key saja tidak membuka apa pun tanpa
  password. Enkripsi ini menyembunyikan Secret Key saat disimpan, tapi **tidak** menahan XSS (kode di
  halaman tetap bisa memanggil dekripsi), jadi CSP tetap wajib. Build sudah memasangnya sebagai meta
  tag; saat deploy, host juga harus mengirim header-nya (`docs/security-headers.md`). Default checkbox **tidak dicentang di login**, tetapi **dicentang di Emergency Kit
  register** (keputusan produk, 1 Des 2026; di sana ada catatan "Only on a device you own"). Sign out
  tidak menghapusnya; login dengan Secret Key yang diketik tanpa centang akan menghapusnya. Hanya satu
  Secret Key yang disimpan per browser: menyimpan yang baru menimpa yang lama.

- **Unlock tanpa koneksi (keputusan produk, 28 Des 2026, di balik flag).** Setiap login online menyimpan
  `localStorage` `uangku.offline-vault`, dicentang atau tidaknya checkbox di atas: profil, `salt`, `iterations`,
  kedua private key yang **masih terbungkus**, dan kedua public key dari jawaban login. Password, Secret Key,
  access token, dan kunci terbuka tidak pernah ada di sana. Berlaku 30 hari sejak server terakhir mengonfirmasi
  sesi, dan dihapus saat sign out, saat server mengakhiri sesi, atau saat login ditolak karena akun diblokir.
  Unlock-nya meminta password dan Secret Key; Secret Key hanya tidak ditanya kalau diingat di perangkat. Di sana
  tebakan password tidak lagi dibatasi server, sehingga mengingatnya harus dipilih user: dalam mode offline
  checkbox-nya tidak dicentang dari awal, juga di Emergency Kit. Secret Key yang disimpan sebelum mode offline
  ada tidak otomatis dipakai untuk ini: login berikutnya dengan password bertanya satu kali ("Also use it without
  a connection", tidak dicentang), dan jawabannya disimpan di entri Secret Key (`offline: true | false`; tidak ada
  berarti belum ditanya) hanya setelah server menerima login itu. Selama belum ditanya atau tidak diizinkan,
  unlock offline meminta Secret Key diketik, tanpa mengubah yang tersimpan.

- Panggil `destroy()` pada `UnlockedSession`, `LoginPreparation`, dan `CacheKey` saat logout, ganti
  akun, menerima siaran `logout` dari tab lain, atau saat objek itu tidak dipakai lagi.
  `LoginPreparation` bisa langsung di-destroy setelah `completeLogin`.
- Setelah reload, sesi bisa pulih lewat refresh (§2.2), tapi data tetap terkunci sampai user
  memasukkan password + Secret Key lagi, PIN di perangkat yang terdaftar (§4.7), atau passkey (§4.13). UI perlu state "terkunci" yang terpisah dari "belum login".
- Untuk cache terenkripsi di IndexedDB, pakai `createCacheKey` dan simpan hanya
  `wrappedCacheKeyBase64`. Setelah ganti kredensial, panggil `rewrapCacheKey` dengan sesi baru.
  FE memakainya untuk salinan baca offline (`OfflineCache`, di balik flag; `docs/offline-mode-plan.md` fase 3):
  hanya untuk user yang vault-nya ada di perangkat itu, dan dihapus bersama vault-nya. Segelnya tidak mengikat
  identitas, jadi tiap isi memuat user id dan namanya sendiri, dan yang tidak cocok dibuang. Kunci lama yang
  tidak terbuka (password diganti) digantikan kunci baru, dan isi lamanya dihapus.

---

## 4. Referensi endpoint

🔒 = butuh `Authorization: Bearer <access token>`. Kolom "Guard" menjelaskan pemeriksaan akses tambahan:

- **wallet member**: user punya akses aktif ke wallet `{id}` (atau `wallet` di body untuk transaksi),
  kalau tidak `403 "You not authorized to do this action!"`.
- **wallet admin**: role `Admin` di wallet itu, kalau tidak `403 "You do not have admin access to this wallet!"`.
- **family member**: anggota aktif family `{id}`, kalau tidak `403 "You not authorized to do this action!"`.
- **family admin**: role `Owner`/`Admin` di family itu, kalau tidak `403 "You not have permission admin access on family!"`.

Role family: `Owner`, `Admin`, `Member`. Role wallet: `Admin`, `Member`.

### 4.1 General (publik)

#### `GET /general/feature-status`

Feature flag dari admin panel. `data`: array `{ id, feature_name, is_enabled, updated_by, created_at, updated_at }`
(bisa kosong).

#### `GET /general/system-config`

`data`: array `{ id, key, value, updated_by, created_at, updated_at }` (bisa kosong).

#### `GET /transaction-type`

Tidak di-paginate.

```json
{
  "status": 200,
  "message": "Success Get Transaction Type",
  "data": [
    { "id": "…", "name": "Income", "created_at": "2026-11-29T16:30:35.000000Z", "updated_at": "…" },
    { "id": "…", "name": "Spending", "created_at": "…", "updated_at": "…" }
  ]
}
```

#### `GET /categories?filter=<nama transaction type>&page=N`

Publik, di-paginate. `filter` opsional dan mencocokkan **nama** transaction type (`Income` atau
`Spending`; di MySQL tidak membedakan huruf besar), bukan ID: kalau diisi ID, hasilnya kosong
(diverifikasi dari kode BE dan server lokal, 1 Des 2026; versi awal dokumen ini salah menyebut ID).
Web client tidak memakai `filter` dan mengambil semua halaman.

⚠️ `meta.total_page` berisi nomor halaman saat ini (§7). Urutan hasil tidak dijamin (query tanpa
`ORDER BY`).

```json
{
  "data": [
    {
      "id": "…",
      "name": "Salary",
      "icon": "",
      "transaction_types": { "id": "…", "name": "Income" },
      "created_at": "2026-11-29T23:30:35+07:00",
      "updated_at": "…"
    }
  ],
  "meta": { "current_page": 1, "total_data": 2, "total_page": 1 }
}
```

`icon`: URL sementara (presigned MinIO/S3) ke gambar ikon (PNG 112px dengan latarnya sendiri),
`null` kalau kategori tidak punya ikon, atau string kosong kalau file-nya tidak ada. URL berlaku 24
jam, dan BE meng-cache URL-nya selama 24 jam juga, jadi URL yang diterima bisa hampir kedaluwarsa.
Nama kategori tidak unik antar tipe (`Investment` ada di `Income` dan `Spending`).

### 4.2 Registrasi

Urutan wajib: `pre-register` → `otp/send/register` → `register`. Sesi OTP berlaku **5 menit**.

Perilaku sesi (diverifikasi dari kode BE, 1 Des 2026):

- Sesinya satu key Redis per email, dengan string email **apa adanya** (case-sensitive). Normalisasi
  sekali (trim + lowercase) dan kirim string yang sama di ketiga request.
- OTP **hanya diperiksa** oleh `POST /auth/register`. Tidak ada endpoint verifikasi terpisah. Tebakan
  salah tidak menghapus sesi.
- Setiap `otp/send/register` membuat kode dan `uuid` baru dan memulai ulang 5 menit. "Kirim ulang"
  cukup memanggil endpoint ini lagi.
- Setelah OTP benar, sesi **langsung dihapus**, juga kalau pembuatan akun gagal sesudahnya.
- Email OTP dikirim lewat Resend (`RESEND_API_KEY`), bukan Laravel mailer. Sesi sudah tersimpan
  sebelum email dikirim.

#### `POST /auth/pre-register`

Body `{ "email": "user@example.com" }` → `200 { "data": { "email": "…" } }`.
`400 "Email already taken!"` kalau email sudah terdaftar **atau masih punya sesi register yang belum
habis**. Client membedakannya dengan memanggil `otp/send/register`: sukses berarti sesi tertunda,
`"Pre-register expired please try again!"` berarti email memang sudah terdaftar.

#### `POST /otp/send/register`

Body `{ "email": "…" }` → `200 { "data": { "email": "…", "uuid": "ac7d6cc7-…" } }`.
Simpan `uuid`, karena dikirim lagi bersama OTP. Tanpa `pre-register` sebelumnya:
HTTP `400` (`body.status: 404`) `"Pre-register expired please try again!"`.

#### `POST /auth/register` (header `X-Client-Type: web`)

Field kunci diisi dari hasil `prepareRegistration` (§3.1).

```json
{
  "name": "Budi",
  "email": "user@example.com",
  "otp": "123456",
  "uuid": "<uuid dari otp/send/register>",
  "salt": "<saltBase64>",
  "iterations": 600000,
  "auth_key": "<authKey>",
  "public_key": "<publicKeyBase64>",
  "wrapped_private_key": "<wrappedPrivateKeyBase64>",
  "sign_public_key": "<signPublicKeyBase64>",
  "wrapped_sign_private_key": "<wrappedSignPrivateKeyBase64>",
  "start_date_month": "<opsional>"
}
```

- `201` + `Set-Cookie` refresh token: `{ "data": { "id": "<user id>", "token": "<access token>" } }`.
- Register **tidak lagi** membuat wallet (`wallet_name`/`wallet_amount` dihapus): envelope-nya
  ditandatangani dengan user id, yang baru ada setelah akun dibuat. Web client langsung membuat wallet
  pertama lewat `POST /wallet` (§4.10): nama `"Cash"`, saldo `"0"` (keputusan produk, 1 Des 2026; lihat
  §7 A1). Gagal membuat wallet itu tidak menggagalkan sign-up; user bisa membuatnya dari daftar wallet.
- Tampilkan Secret Key ke user **sekali** (emergency kit) dan wajibkan user menyimpannya. Server tidak
  bisa memulihkannya.

| Response                                          | Arti                                     | Tindakan client       |
| ------------------------------------------------- | ---------------------------------------- | --------------------- |
| `409 "Invalid OTP!"`, `409 "Illegal OTP access!"` | Kode atau `uuid` salah                   | Minta ketik ulang     |
| `400 "Invalid OTP!"` (`data: null`)               | Sesi ada tapi belum pernah dikirimi kode | Kirim kode baru       |
| `409 "Pre-register expired please try again!"`    | Sesi habis atau sudah terpakai           | Kirim kode baru       |
| `409 "Failed to create account …"`                | Gagal setelah sesi dipakai               | Kirim kode baru       |
| `409 "Email already taken!"`                      | Akun sudah ada                           | Kembali ke form email |
| `400` dengan `data` per field                     | Validasi                                 | Bug client            |
| `429`                                             | Rate limit                               | Tunggu `Retry-After`  |

Kalau request tidak terjawab (jaringan atau 5xx), akunnya mungkin sudah dibuat. Web client mencoba
`POST /auth/login` dengan `auth_key` yang sama, dan melanjutkan kalau berhasil.

### 4.3 Login

#### `POST /auth/salt`

Body `{ "email": "…" }` → `200 { "data": { "salt": "Bry0VR1bJy0Zgl7QRXYacA==", "iterations": 600000 } }`.
Email yang tidak terdaftar tetap mendapat salt (decoy) dengan bentuk yang sama, supaya tidak bisa dipakai
untuk mengecek email mana yang terdaftar. Login dengan decoy pasti gagal.

#### `POST /auth/login` (header `X-Client-Type: web`)

Body `{ "email": "…", "auth_key": "<authKey dari prepareLogin>" }`.

```json
{
  "status": 200,
  "message": "Login successful",
  "data": {
    "id": "…",
    "name": "Budi",
    "avatar": null,
    "token": "<access token>",
    "public_key": "<base64>",
    "wrapped_private_key": "<base64>",
    "sign_public_key": "<base64>",
    "wrapped_sign_private_key": "<base64>"
  }
}
```

`200` + `Set-Cookie`. Lanjutkan dengan `completeLogin(preparation, data.wrapped_private_key,
data.public_key, data.wrapped_sign_private_key, data.sign_public_key)`.
Kredensial salah: **`400`** `"Wrong email or credentials!"` (bukan 401). Password dan Secret Key yang
salah tidak bisa dibedakan. Akun yang diblokir juga dibalas **`400`** (bukan 403) dengan pesan
`"Akun Anda telah dinonaktifkan. Silakan hubungi dukungan."`, dan akun tanpa data kunci `400
"User key not found!"`. Login tidak mencabut sesi dari cookie refresh sebelumnya; cookie-nya hanya
ditimpa.

### 4.4 Sesi

- `POST /auth/refresh-token`: tanpa body, `X-Client-Type: web` → `200 { "data": { "token": "…" } }` + `Set-Cookie`. Detail di §2.3.
- `POST /auth/logout` 🔒: tanpa body, `X-Client-Type: web` → `200`, cookie dihapus. Detail di §2.5.

Perangkat yang sedang masuk (butuh Bearer saja, tidak membaca cookie; `401` di-refresh seperti endpoint
biasa):

| Endpoint                        | Sukses                                                                               | Catatan                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /user/sessions` 🔒         | `data: [{ id, device_name, device_type, is_current, signed_in_at, last_active_at }]` | Perangkat ini paling atas, sisanya yang paling baru dipakai. `device_name` dan `device_type` (`phone` \| `tablet` \| `computer`) bisa `null`. `last_active_at` presisi ±5 menit |
| `DELETE /user/sessions/{id}` 🔒 | `200`, `data: null`                                                                  | `200` juga kalau sudah tidak ada. `400` kalau `id` perangkat ini (pakai `logout`). 20/menit                                                                                     |
| `DELETE /user/sessions` 🔒      | `200`, `data: { revoked }`                                                           | Semua selain perangkat ini. 10/menit                                                                                                                                            |

`id` tetap sama selama perangkat masih masuk, juga setelah token dirotasi. Perangkat yang dikeluarkan
langsung kehilangan access token, refresh token, dan unlock dengan PIN; ia tahu saat request berikutnya
(`401`, refresh `401`, layar login).

### 4.5 Ganti password / Secret Key (sedang login, data tetap aman)

Urutan: `pre-change-password` → `otp/send/change-password` → `change-password`.

| Endpoint                            | Body        | Sukses                                                       |
| ----------------------------------- | ----------- | ------------------------------------------------------------ |
| `POST /auth/pre-change-password` 🔒 | —           | `200`, `data: null` (`423` kalau pemeriksaan keamanan gagal) |
| `POST /otp/send/change-password` 🔒 | —           | `200 { "data": { "email", "uuid" } }`                        |
| `POST /auth/change-password` 🔒     | lihat bawah | `200`, `data: null`, **semua sesi dicabut**, cookie dihapus  |

```json
{
  "old_auth_key": "<authKey lama, dari prepareLogin dengan password lama>",
  "new_salt": "<saltBase64>",
  "new_iterations": 600000,
  "new_auth_key": "<authKey>",
  "new_wrapped_private_key": "<wrappedPrivateKeyBase64>",
  "new_wrapped_sign_private_key": "<wrappedSignPrivateKeyBase64>",
  "otp": "123456",
  "uuid": "…"
}
```

Field `new_*` diambil dari `changeCredentials(session, ...)`. Keypair **tidak** berubah, jadi semua
data tetap bisa dibuka. Ganti Secret Key memakai endpoint yang sama. Server juga mencabut semua perangkat
yang terdaftar untuk unlock dengan PIN (§4.7).

Sesi dari `pre-change-password` berlaku 5 menit. `change-password` dan `otp/send/change-password` dibatasi
5/menit per user. Error `change-password`, semuanya `400` kecuali disebut: `"Wrong current password or secret
key!"`; `"Invalid OTP!"` / `"Illegal OTP access!"` (coba lagi); `"Too many invalid OTP attempts, …"`, `"OTP
session expired, …"` dan `"Change credentials session expired please try again!"` (minta kode baru); `409`
untuk kegagalan lain, **juga yang terjadi setelah kredensial tersimpan**; `429`.

Di FE (`PasswordRepositoryImpl`): password lama diperiksa di perangkat dulu, dengan membuka private key yang
masih terbungkus (disimpan `keyring` di memori sejak unlock). Kalau jawaban `change-password` tidak jelas
(tidak sampai, `401`, `409`, `5xx`), `POST /auth/salt` dibaca: salt yang sudah baru berarti berhasil (server
menyimpannya dalam satu transaksi dengan pencabutan sesi dan perangkat PIN). Kalau salt juga tidak bisa
dibaca, FE mengingat salt barunya selama sesi unlock itu dan mengeceknya dulu sebelum percobaan berikutnya.
Setelah berhasil FE tidak memanggil logout, hanya membuang state lokal (§2.6); antrean outbox dibiarkan
karena keypair-nya sama.

Ganti Secret Key (`changeSecretKey`) memakai alur yang sama dengan password tetap. Key baru dibuat di
perangkat (`generateSecretKey`) dan ditampilkan untuk disimpan **sebelum** dikirim, karena setelahnya key
lama tidak berlaku. Setelah berhasil, Secret Key yang diingat di perangkat dilupakan. Kalau jawabannya tidak
jelas dan salt tidak bisa dibaca, FE menyuruh user menyimpan kedua key (`changeUnconfirmed`) dan juga
melupakan yang diingat, karena bisa jadi itu key lama. Email kodenya masih sama dengan ganti password
(subjek `Change Password Verification`).

### 4.6 Lupa password (data lama hilang)

Urutan: `forgot-password` → `otp/send/forgot-password` → `reset-password`. Semua publik.

| Endpoint                         | Body        | Sukses                                                  |
| -------------------------------- | ----------- | ------------------------------------------------------- |
| `POST /auth/forgot-password`     | `{ email }` | `200 { "data": { "email" } }`                           |
| `POST /otp/send/forgot-password` | `{ email }` | `200 { "data": { "email", "uuid" } }`                   |
| `POST /auth/reset-password`      | lihat bawah | `200`, `data: null`, semua sesi dicabut, cookie dihapus |

```json
{
  "email": "…",
  "otp": "123456",
  "uuid": "…",
  "new_salt": "<saltBase64>",
  "new_iterations": 600000,
  "new_auth_key": "<authKey>",
  "new_public_key": "<publicKeyBase64>",
  "new_wrapped_private_key": "<wrappedPrivateKeyBase64>"
}
```

Field `new_*` diambil dari `resetCredentials(...)`. ⚠️ Keypair diganti, jadi **semua data terenkripsi
lama tidak bisa dibuka lagi**. UI wajib memberi peringatan yang jelas dan meminta konfirmasi sebelum
langkah ini.

### 4.7 PIN transaksi

PIN 6 digit untuk mengunci aksi tertentu dan membuka data yang terkunci di perangkat yang terdaftar. PIN sendiri
bukan kunci enkripsi: tanpa `secret` dari server, segel di perangkat tidak terbuka. Status PIN ada di
`GET /user` → `data.config.is_pin_enabled` (`0`/`1`).

| Alur        | Urutan                                                                         |
| ----------- | ------------------------------------------------------------------------------ |
| Buat        | `POST /auth/pin/init` → `POST /otp/send/pin` → `POST /auth/pin`                |
| Nonaktifkan | `POST /auth/pin/init` → `POST /otp/send/pin` → `DELETE /auth/pin`              |
| Lupa PIN    | `POST /auth/pin/forgot` → `POST /otp/send/forgot-pin` → `POST /auth/pin/reset` |
| Verifikasi  | `POST /auth/pin/verify`                                                        |

| Endpoint 🔒                 | Body                                                          | Sukses                                                                   |
| --------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `POST /auth/pin/init`       | —                                                             | `200`. `400 "PIN session already exist"` kalau masih ada sesi (≤5 menit) |
| `POST /otp/send/pin`        | —                                                             | `200 { "data": { "email", "uuid" } }`                                    |
| `POST /auth/pin`            | `{ pin, pin_confirmation, uuid, otp }`                        | `200 "Create PIN success"`                                               |
| `DELETE /auth/pin`          | `{ pin (PIN saat ini), uuid, otp }` (JSON body di DELETE)     | `200 "Delete PIN success"`                                               |
| `POST /auth/pin/verify`     | `{ pin }`                                                     | `200`. PIN salah: `400 "Invalid PIN"`                                    |
| `POST /auth/pin/forgot`     | `{ auth_key }` (dari `prepareLogin` dengan password saat ini) | `200`                                                                    |
| `POST /otp/send/forgot-pin` | —                                                             | `200 { "data": { "email", "uuid" } }`                                    |
| `POST /auth/pin/reset`      | `{ pin, pin_confirmation, uuid, otp }`                        | `200 "Reset PIN success"`                                                |

OTP/uuid salah, sesi expired, atau field kosong → `400` dan PIN tidak berubah. `DELETE /auth/pin` dan
`verify` berbagi kuota rate limit.

`DELETE /auth/pin` memeriksa PIN dan kode sekaligus. PIN salah: `400` dengan `data.reason` seperti unlock di bawah
(`invalid_pin` + `attempts_left`, lalu `pin_blocked`), dan kodenya tetap berlaku untuk dicoba lagi. PIN yang sudah
nonaktif: `400 "PIN is already disabled"`, yang FE anggap berhasil (juga jawaban untuk percobaan ulang setelah
jawaban pertama hilang). Sukses mencabut semua perangkat yang terdaftar untuk unlock dengan PIN.

**Unlock dengan PIN** (kontrak lengkap: `docs/encryption.md` §11.1 di Uangku-BE). Menggantikan password saat sesi
terkunci (§3.5), hanya di perangkat yang mengingat Secret Key, dan hanya dengan koneksi.

| Endpoint 🔒                          | Body      | Sukses                                                                                   |
| ------------------------------------ | --------- | ---------------------------------------------------------------------------------------- |
| `POST /auth/pin/devices`             | `{ pin }` | `{ id, secret, expires_at }` (30 hari)                                                   |
| `POST /auth/pin/devices/{id}/unlock` | `{ pin }` | `{ secret, public_key, wrapped_private_key, sign_public_key, wrapped_sign_private_key }` |
| `DELETE /auth/pin/devices/{id}`      | —         | `200`, juga bila perangkat sudah tidak ada                                               |

- PIN salah: `400` dengan `data: { reason: "invalid_pin", attempts_left }`. Setelah lima kali salah berturut-turut
  (dihitung per akun, di semua endpoint PIN) `reason` menjadi `pin_blocked` (`400` saat mendaftar, `410` saat unlock)
  sampai login dengan password. `410 device_gone`: perangkat kedaluwarsa atau dicabut. Setelah `410`, FE menghapus
  segelnya dan meminta password.
- **Mendaftar hanya setelah login dengan password atau setelah memasang PIN**, tidak pernah setelah unlock dengan PIN:
  server tidak bisa membedakannya, dan batas 30 hari ada supaya user tidak lupa password.
- `secret` dipakai sekali lalu dibuang (`sealPinUnlock` / `openPinUnlock`). `localStorage` `uangku.pin-unlock` hanya
  berisi user id, email, id perangkat, `expiresAt`, dan segel itu yang dienkripsi lagi dengan `CryptoKey` non-extractable
  (seperti Secret Key, §3.5), terikat pada user dan id perangkat.
- PIN dikirim ke server, jadi UI tidak boleh bilang PIN tetap di perangkat.
- Sign out memanggil `DELETE` sebelum `logout`, lalu menghapus segelnya.

### 4.8 User

#### `GET /user` 🔒

```json
{
  "status": 200,
  "message": "Success to get user profile",
  "data": {
    "id": "…",
    "name": "Budi",
    "email": "user@example.com",
    "avatar": null,
    "config": { "is_pin_enabled": 0, "start_date_month": "<envelope atau null>" },
    "family": null
  }
}
```

- `email` di sini **plaintext** (milik user sendiri).
- `avatar`: URL atau `null`.
- `family`: `null`, atau `{ "id": "<family id>", "role": "Owner|Admin|Member" }`
  (`UserController.php`, diverifikasi dari kode BE 30 Nov 2026; versi awal dokumen ini salah menyebut
  bentuk member row).

#### `PUT /user` 🔒

Body `{ "name": "…" }` (plaintext) → `200 { "data": { "name": "…" } }`.

#### `PUT /user/date` 🔒

Body `{ "date": "<string>" }` → `200`, `data: null`. Menyimpan `config.start_date_month` (tanggal mulai
bulan keuangan) apa adanya. Enkripsi sebagai envelope (§3.3) supaya konsisten dengan register.

Kesepakatan web client (Date Settings, 25 Des 2026), **wajib diikuti client lain** karena backend tidak
mendefinisikannya:

- Plaintext: tanggal ISO `2000-01-DD`. Hanya harinya (`DD`, 1–31) yang berarti; pembaca mengabaikan
  tahun dan bulan.
- Konteks: `(user_configs, user id, start_date_month, user id, 1)`. Tabel ini tidak punya revision,
  jadi selalu 1; akibatnya tidak ada anti-rollback untuk field ini.
- Dibaca dari `config.start_date_month` di `GET /user`; envelope yang tidak bisa dibuka ditampilkan
  sebagai "pilih ulang", bukan error.
- Dipakai sebagai awal "bulan" di web (`monthPeriod` di `core/common/date.ts`): home, report (Monthly),
  halaman wallet, family, layar transaksi, dan preset filter "This month"/"Last month". Belum ada atau
  tidak terbaca = tanggal 1. Bulan yang lebih pendek mulai di hari terakhirnya. Yearly dan Weekly tetap
  mengikuti kalender.
  UI tetap menampilkan nama bulan (periode yang berjalan memakai nama bulan hari ini), bukan rentang
  tanggalnya.

#### `POST /user/avatar` 🔒 (`multipart/form-data`)

Field `avatar`: jpeg/png/jpg/gif/svg, maks 2 MB → `200 { "data": { "avatar": "<url>" } }`.

Diverifikasi dari kode BE (`UserController::updateAvatar`, `S3RepositoryImplement`), 9 Des 2026:

- Foto **tidak dienkripsi** dan `@uangku/core-crypto` tidak terlibat (avatar metadata terbuka,
  `docs/encryption.md` BE §2).
- `avatar` yang dikembalikan, juga oleh `GET /user` dan `POST /auth/login`, adalah **presigned URL
  yang berlaku 24 jam**; `null` kalau user belum punya foto. URL baru dibuat tiap `GET /user`, jadi
  `<img>` yang gagal dimuat harus jatuh ke inisial.
- Validasi gagal: HTTP 400 dengan `data` berisi error per field. Tidak ada endpoint untuk menghapus foto.
- Web: `sendRequest` mengirim `FormData` apa adanya (tanpa `Content-Type` manual agar browser mengisi
  boundary). FE hanya menawarkan JPEG/PNG/GIF (SVG ditolak walau BE mengizinkan), user mengatur crop
  persegi, lalu yang dikirim adalah **JPEG 512×512** hasil canvas (selalu di bawah 2 MB, EXIF
  terbuang; GIF animasi menjadi gambar diam). Gambar digambar dari `createImageBitmap`, bukan
  `<img src="blob:">`, karena `img-src` CSP tidak mengizinkan `blob:`. Origin storage harus ada di
  `VITE_STORAGE_ORIGIN` agar fotonya tampil.

### 4.9 Sub-category (🔒, milik user)

| Endpoint                                   | Body                   | Response `data`                                                                                               |
| ------------------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /categories/{categoryId}` (paginated) | —                      | `[{ id, name, families, categories: { id, name, transaction_types: { id, name } }, created_at, updated_at }]` |
| `POST /categories/{categoryId}`            | `{ name, family_id? }` | `{ id, name, categories, users, created_at, updated_at }` (HTTP 200)                                          |
| `PUT /categories/{categoryId}/{id}`        | `{ name }`             | `{ id, name, categories, users, families, created_at, updated_at }`                                           |
| `DELETE /categories/{categoryId}/{id}`     | —                      | `null`                                                                                                        |

Diverifikasi dari kode BE, 1 Des 2026:

- `name` **plaintext**.
- List hanya berisi sub-category **buatan user ini** (personal, dan family yang ia buat). Sub-category
  family buatan anggota lain tidak muncul. 10 per halaman, `meta.total_page` benar. Tidak ada
  endpoint untuk mengambil sub-category semua kategori sekaligus.
- Di list, `families` berisi ID family atau `null`, dan `created_at`/`updated_at` berformat UTC.
- Nama yang sama (user, kategori, dan family yang sama) ditolak saat membuat:
  `400 "Sub category <nama> already exists"`. Saat mengubah nama tidak dicek.
- Ubah dan hapus: pemilik (personal) atau anggota family (family). `categoryId` di path diabaikan.
- Hapus sub-category yang dipakai transaksi (termasuk yang sudah dihapus) melanggar foreign key:
  `QueryException`, jadi HTTP 200 dengan `body.status: 500` (§1.4).

### 4.10 Wallet

#### `GET /wallet` 🔒 (paginated)

- Tanpa query: hanya **wallet pribadi**.
- Dengan `?family_id=<id>`: wallet family itu yang bisa diakses user. `403` kalau user bukan anggota
  aktifnya.

```json
{
  "data": [
    {
      "id": "…",
      "name": "<envelope>",
      "amount": "<envelope>",
      "revision": 1,
      "type": "personal",
      "status": "active",
      "created_at": "…",
      "updated_at": "…"
    }
  ],
  "meta": { "current_page": 1, "total_data": 2, "total_page": 2 }
}
```

`type`: `personal` | `family`. `status`: `active` | `inactive`. `amount` adalah **saldo awal**, bukan
saldo terkini (lihat snapshot). `name` dan `amount` disegel untuk `revision` wallet (§3.3). Item
juga menyertakan `family_id`, `key_version`, dan `role` (role wallet; dipakai web untuk wallet family), tetapi **tidak** saldo
terkini.

#### `POST /wallet` 🔒

Body `{ "id": "<UUID buatan klien>", "name": "<envelope>", "amount": "<envelope saldo awal>",
"family_id": "<opsional>" }`, kedua envelope untuk revisi 1.

- `201 { "data": { "id": "…", "name": "…", "amount": "…", "revision": 1 } }`.
- Dengan `family_id`: wallet family (enkripsi ke public key family), dan pembuatnya menjadi admin wallet.
- `400` validasi atau error bisnis (termasuk `id` yang sudah dipakai).

| Endpoint 🔒                                | Guard         | Body                                                                                                                    | Response `data`                                                                                   |
| ------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `PUT /wallet/{id}`                         | wallet admin  | `{ name, amount, revision, family_id? }`: `revision` = tersimpan + 1, **kedua** envelope disegel ulang untuk revisi itu | `{ id, revision }`; `409` + `data.revision` kalau ada penulis lain lebih dulu                     |
| `POST /wallet/{id}/status`                 | wallet admin  | `{ status: "active"\|"inactive" }`                                                                                      | `null`                                                                                            |
| `POST /wallet/{id}/delete-request`         | wallet admin  | —                                                                                                                       | `201 { id, wallet, status: "requested" }`; `400` kalau tidak eligible, `409` kalau sudah diajukan |
| `GET /wallet/{id}/member` (paginated)      | wallet member | —                                                                                                                       | `[{ id (user id), email (ciphertext server!), avatar, role, created_at, updated_at }]`            |
| `GET /wallet/{id}/family` (paginated)      | wallet admin  | —                                                                                                                       | anggota family yang belum ada di wallet, bentuk sama dengan `member`                              |
| `POST /wallet/{id}/member`                 | wallet admin  | `{ user_id }`                                                                                                           | `null`. User harus anggota aktif family wallet itu                                                |
| `POST /wallet/{id}/member/{userId}/revoke` | wallet admin  | —                                                                                                                       | `null`                                                                                            |
| `GET /wallet/{id}/snapshot`                | wallet member | —                                                                                                                       | snapshot terakhir atau `null`                                                                     |
| `GET /wallet/{id}/transaction`             | wallet member | —                                                                                                                       | **selalu `404 "Not implemented"`**, pakai `GET /transaction?wallet_id=`                           |

**Hapus wallet** (BE uangkuid/Uangku-BE#255): item `GET /wallet` membawa `can_request_delete` (sleep, tanpa
transaksi, pemanggil admin wallet) dan `delete_requested`. Selama diajukan, transaksi dan transfer ke
wallet itu dibalas `409`, dan wake membatalkan pengajuan. Staff menyetujui (wallet hilang dari list)
atau menolak (wallet tetap sleep).

Web client memakai `POST /wallet`, `PUT /wallet/{id}` dan `POST /wallet/{id}/status` untuk wallet pribadi
dan family (wallet family: `family_id` + `key_version`, hanya wallet admin), serta `GET`/`POST
/wallet/{id}/member` untuk wallet family. `PUT` menyegel ulang saldo awal yang sudah dibuka untuk revisi
berikutnya; wallet yang saldo awalnya tidak terbuka tidak bisa di-rename. Kalau dibalas `409`, web client
membuka ulang key family (bila wallet family), membaca ulang wallet itu, lalu mencoba sekali lagi. BE tidak punya `GET /wallet/{id}`: halaman
detail `/wallets/:id` mencari wallet di list yang sudah dibaca (diverifikasi dari `routes/api.php`,
3 Des 2026).

`email` di daftar member adalah ciphertext milik server (AES-GCM dengan kunci sistem). Klien **tidak
bisa** mendekripsinya, dan nama member tidak disertakan (§7).

#### Snapshot (saldo berjalan)

```json
{
  "data": {
    "id": "…",
    "wallet": "<wallet id>",
    "wallet_transaction": "…",
    "balance": "<envelope>",
    "revision": 3,
    "created_at": "…",
    "updated_at": "…"
  }
}
```

- `null` artinya wallet belum punya transaksi: saldo terkini = `wallet.amount`.
- `revision` adalah nomor urut snapshot dalam wallet itu (1, 2, …). `balance` disegel untuk
  `(wallet_snapshots, id wallet, balance, id wallet, revision)`.
- Saldo dihitung **di klien** (server tidak bisa menjumlah ciphertext): `openEnvelope` balance
  terakhir, tambah/kurangi transaksi, `sealEnvelope` lagi untuk revisi snapshot berikutnya, lalu
  kirim sebagai `balance` bersama `snapshot_id` terakhir.
- `snapshot_id` berfungsi sebagai optimistic lock: kalau bukan snapshot terakhir, hasilnya
  `400 "Snapshot not found or does not match the last snapshot"`. Ambil snapshot terbaru, hitung
  ulang, lalu coba lagi.

### 4.11 Transaksi (🔒)

#### `GET /transaction` (paginated, terbaru dulu)

| Query                                                          | Wajib | Keterangan                                                     |
| -------------------------------------------------------------- | ----- | -------------------------------------------------------------- |
| `start_date`, `end_date`                                       | ✅    | `YYYY-MM-DD`, inklusif, dibandingkan dengan `transaction_date` |
| `wallet_id`, `category_id`, `transaction_type_id`, `family_id` |       | filter persis                                                  |
| `search`                                                       |       | `LIKE` atas `note`, **tidak berguna** karena `note` ciphertext |
| `per_page`                                                     |       | default 10, maksimum 100 (FE memakai 100)                      |
| `page`                                                         |       | default 1                                                      |

Tanpa `family_id`: hanya transaksi yang **dicatat user ini**, di semua wallet yang masih bisa ia akses.
Dengan `family_id`: transaksi **semua anggota** di wallet family itu yang bisa diakses user. FE membaca
keduanya terpisah dan membuang transaksi wallet family dari daftar yang pertama.

```json
{
  "data": [
    {
      "id": "…",
      "users": "<penulis terakhir>",
      "recorded_by": "<pencatat, tetap walau diubah anggota lain>",
      "categories": { "id": "…", "name": "Food", "icon": "" },
      "transaction_type": { "id": "…", "name": "Spending" },
      "amount": "<envelope>",
      "note": "<envelope>",
      "transaction_date": "2026-11-29",
      "revision": 1,
      "sub_categories": null,
      "wallet": { "id": "…", "name": "<envelope>", "family_id": null, "key_version": null },
      "created_at": "2026-11-29T23:30:36+07:00",
      "updated_at": "…",
      "transfer": null
    }
  ],
  "meta": { "current_page": 1, "total_data": 1, "total_page": 1 }
}
```

`wallet.family_id` dan `wallet.key_version` (versi family key envelope-nya) `null` untuk wallet personal.
`sub_categories`: `null` atau `{ "id", "name" }`. Validasi tanggal gagal → `400` dengan `data` per field.

`transfer`: `null`, kecuali untuk salah satu sisi transfer:
`{ "id", "direction": "out" | "in", "counterpart": { "transaction_id", "wallet_id" } }`. `counterpart`
`null` kalau user tidak punya akses ke wallet lawannya. Tipe dan kategorinya bernama "Transfer".

#### `POST /transaction` — guard: wallet member (dari `wallet` di body)

```json
{
  "transaction_id": "<UUID buatan klien>",
  "wallet": "<uuid>",
  "category": "<uuid>",
  "transaction_type": "<uuid>",
  "amount": "<envelope, revisi 1>",
  "description": "<envelope revisi 1, opsional>",
  "snapshot_id": "<id snapshot terakhir; null kalau wallet belum punya snapshot>",
  "balance": "<envelope saldo SETELAH transaksi, untuk revisi snapshot berikutnya; wajib>",
  "transaction_date": "<YYYY-MM-DD, opsional; default hari ini WIB>",
  "sub_category_id": "<opsional>",
  "family_id": "<opsional; harus family pemilik wallet>",
  "key_version": "<wajib untuk wallet family; versi family key yang dipakai menyegel>"
}
```

Untuk wallet family, `POST`, `PUT`, dan `DELETE` wajib mengirim `key_version`: tanpa itu `400`, versi lama
`409` + `data.key_version`, dan `423` selama rotasi berjalan.

Response-nya juga memuat `revision: 1` dan `snapshot: { id, revision }` (snapshot yang baru dibuat).
`201`. Perhatikan nama field di response berbeda dari request (`categories`, `note`, dan tidak ada
`wallet`):

```json
{
  "data": {
    "id": "…",
    "users": "…",
    "categories": "<id>",
    "transaction_type": "<id>",
    "amount": "<envelope>",
    "note": "<envelope>",
    "created_at": "…",
    "updated_at": "…"
  }
}
```

Tanpa `wallet`: `400 "Wallet ID is required!"`. Tanpa akses: `403`. `transaction_id`
yang sudah dipakai: `400` dengan `data.transaction_id`; karena id-nya acak, itu berarti percobaan
sebelumnya sebenarnya tersimpan.

#### `PUT /transaction/{id}` — guard: wallet member

Body wajib `{ wallet, category, snapshot_id, revision, amount, balance }` (`revision` = tersimpan + 1,
`amount` dan `description` disegel untuk revisi itu, `409` + `data.revision` kalau ada penulis lain
lebih dulu), opsional `description` (kosong atau `null` menghapus catatan) dan `sub_category_id`
(tidak dikirim = tetap, `null` = dihapus) dan `transaction_date` (tidak dikirim = tetap). Tipe dan wallet
tidak bisa diubah. `200` dengan transaksi terbaru `{ id, users, categories, transaction_type, amount, note, sub_categories, created_at, updated_at }`.
Transaksi bukan milik `wallet` itu → `400 "Wallet transaction not found"`.

#### `DELETE /transaction/{id}` — guard: wallet member

Body wajib `{ wallet, snapshot_id, balance }` (saldo setelah transaksi dibatalkan) → `200`, `data: null`.
Tidak ada `revision`, jadi FE membaca ulang revisi transaksinya setelah mengambil snapshot: nominal yang
sudah berubah di perangkat lain akan merusak saldo.
Tidak ditemukan di wallet itu → `400 "Transaction not found"`.

#### `POST`, `PUT`, `DELETE /transaction/transfer` — guard: member kedua wallet

Satu transfer adalah dua transaksi, satu di tiap wallet, yang ditulis, diubah, dan dihapus bersama.
`PUT` dan `DELETE /transaction/{id}` menolak satu sisi saja (`400`).

```json
{
  "transfer_id": "<UUID buatan klien>",
  "transaction_date": "<YYYY-MM-DD, opsional>",
  "key_version": "<wajib kalau salah satunya wallet family>",
  "out": {
    "transaction_id": "<UUID buatan klien>",
    "wallet": "<wallet asal>",
    "amount": "<envelope, revisi 1>",
    "description": "<envelope revisi 1, opsional>",
    "snapshot_id": "<id snapshot terakhir; null kalau belum ada>",
    "balance": "<envelope saldo SETELAH transfer>"
  },
  "in": { "…": "sama, untuk wallet tujuan" }
}
```

- `POST /transaction/transfer` → `201`. `400` dengan `data.transfer_id` atau
  `data["out.transaction_id"]`/`data["in.transaction_id"]`: percobaan sebelumnya sebenarnya tersimpan.
- `PUT /transaction/transfer/{transfer_id}`: tiap sisi `{ wallet, amount, description, revision,
snapshot_id, balance }`, `revision` = tersimpan **+ 1**. Wallet tidak bisa diubah.
- `DELETE /transaction/transfer/{transfer_id}`: tiap sisi `{ wallet, revision, snapshot_id, balance }`,
  `revision` = yang **tersimpan**.
- `409` + `data.revisions` (`{ out, in }`): diubah penulis lain. `409` + `data.key_version` dan `423`:
  seperti transaksi family. `403`: tidak punya akses ke salah satu wallet. `400 "Transfer not found"`.

Server tidak bisa membandingkan kedua nominal: klien yang menjamin keduanya sama dan **positif**.

### 4.12 Family (🔒)

Satu user hanya boleh menjadi anggota aktif **satu** family. Semua `name` dan `wrapped_private_key`
adalah envelope v3 yang ditandatangani pemanggil (backend `docs/encryption.md` §9). Endpoint yang butuh
kripto (buat family, baca family dan anggota, nama anggota, undangan, gabung, `my-key`, `secret-wrap`,
`secret`, `pending-keys`, `member-key`, rotasi, `GET /user/{id}/keys`) sudah dibungkus di
`features/family/data` (§3.4). Ganti nama family, leave, revoke, dan role admin dipakai dari halaman Family (rename perlu `key_version` dan `revision` + 1; `leave` dijawab `409` `last_admin` untuk admin terakhir).

**Kunci tulis selama rotasi (`423` + `data.expires_at`).** Berlaku untuk penulisan transaksi dan wallet
family, `PUT /family/{id}`, `profile`, `secret`, `invite`, `join`, `my-key`, dan `member-key`. Tampilkan "family sedang
dirotasi, coba lagi setelah …". Revoke dan leave **tidak** dikunci: keduanya membatalkan rotasi yang
sedang berjalan. Penulisan data family wajib mengirim `key_version` (`400` kalau tidak ada, `409` +
`data.key_version` kalau sudah dirotasi).

| Endpoint                                              | Guard                                    | Body                                                                                                                                                                                                                                                                                                                                                | Response `data`                                                                                                                                                                                                       |
| ----------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /family`                                        | —                                        | `{ id (UUID buatan klien), name, public_key, wrapped_private_key, secret_wrapped_private_key, secret_kek }`. `name` disegel ke key family untuk `(families, id, name, id, 1)`, wrap disegel ke key sendiri untuk `(family_member_keys, userId, wrapped_private_key, id, 1)`. Dua field `secret_*` untuk generasi 1                                  | family yang dibuat (HTTP 201). Sudah punya family → `400 "Users cannot create more than one family."`                                                                                                                 |
| `GET /family/{id}`                                    | family member                            | —                                                                                                                                                                                                                                                                                                                                                   | `{ id, name, revision, created_by, public_key, key_version, rotation_required_at, has_secret_key, secret_generation, member_count, member: [5 pertama] }`                                                             |
| `PUT /family/{id}`                                    | family admin                             | `{ name, revision, key_version }` (`revision` = tersimpan + 1)                                                                                                                                                                                                                                                                                      | `{ id, revision }`. `409` + `data.revision` atau `data.key_version`                                                                                                                                                   |
| `POST /family/{id}/leave`                             | family member                            | —                                                                                                                                                                                                                                                                                                                                                   | `null`. Kunci family, akses wallet family, dan role admin ikut hilang                                                                                                                                                 |
| `GET /family/{id}/member` (paginated)                 | family member                            | —                                                                                                                                                                                                                                                                                                                                                   | `[{ id, email (ciphertext server), avatar, role, status, key_status, display_name \| null, display_name_revision, created_at, updated_at }]`                                                                          |
| `PUT /family/{id}/profile`                            | family member                            | `{ display_name, revision (`display_name_revision` + 1), key_version }`                                                                                                                                                                                                                                                                             | `409` + `data.revision` atau `data.key_version`                                                                                                                                                                       |
| `GET /family/{id}/admin` (paginated)                  | family admin                             | —                                                                                                                                                                                                                                                                                                                                                   | sama, termasuk `Owner`                                                                                                                                                                                                |
| `POST /family/{id}/admin`                             | family admin                             | `{ user_id }`                                                                                                                                                                                                                                                                                                                                       | `null`. Target harus anggota aktif                                                                                                                                                                                    |
| `POST /family/{id}/admin/{userId}/revoke`             | family admin                             | —                                                                                                                                                                                                                                                                                                                                                   | `null`                                                                                                                                                                                                                |
| `POST /family/{id}/member/{userId}/revoke`            | family admin                             | —                                                                                                                                                                                                                                                                                                                                                   | `null`. Owner tidak bisa di-revoke (`400`)                                                                                                                                                                            |
| `POST /family/{id}/invite`                            | family admin                             | `{ id, totp_seed, unseal_key, sealed_preview }`                                                                                                                                                                                                                                                                                                     | undangan, lihat bawah                                                                                                                                                                                                 |
| `GET /family/invite/{id}/preview`                     | —                                        | —                                                                                                                                                                                                                                                                                                                                                   | `{ id, family, sealed_preview, member_count, expires_at }`. Sudah berakhir → `404`                                                                                                                                    |
| `POST /family/join`                                   | —                                        | `{ invitation_id, code }` (QR) atau `{ code }` (diketik)                                                                                                                                                                                                                                                                                            | `{ id, family, role, public_key, key_version, key_status: "pending", has_secret_key, unseal_key? }`                                                                                                                   |
| `GET /family/{id}/my-key`                             | family member                            | —                                                                                                                                                                                                                                                                                                                                                   | `{ public_key, key_version, wrapped_private_key \| null, key_status: "pending" \| "granted", rotation_required_at, has_secret_key, secret_generation }`                                                               |
| `GET /family/{id}/secret-wrap`                        | family member                            | —                                                                                                                                                                                                                                                                                                                                                   | `{ public_key, key_version, secret_generation, secret_wrapped_private_key, secret_kek (admin saja) }`. Tanpa Secret Key → `404`                                                                                       |
| `POST /family/{id}/my-key`                            | family member                            | `{ wrapped_private_key, recipient_public_key, key_version }`                                                                                                                                                                                                                                                                                        | `null`. `409` + `data.reason: "already_granted"`, `data.key_version`, atau `data.user_id`                                                                                                                             |
| `PUT /family/{id}/secret`                             | family admin                             | `{ secret_wrapped_private_key, secret_kek, secret_generation (tersimpan + 1), key_version }`                                                                                                                                                                                                                                                        | `409` + `data.secret_generation` atau `data.key_version`                                                                                                                                                              |
| `GET /family/{id}/pending-keys`                       | family admin                             | —                                                                                                                                                                                                                                                                                                                                                   | `[{ user_id, public_key, sign_public_key }]` (**tidak** di-paginate). Bungkus hanya untuk anggota yang pin-nya `verified`                                                                                             |
| `POST /family/{id}/member-key`                        | family admin                             | `{ user_id, wrapped_private_key, key_version, recipient_public_key }`                                                                                                                                                                                                                                                                               | `null`. `409` + `data.key_version` (sudah dirotasi) atau `data.user_id` (anggota mengganti key)                                                                                                                       |
| `GET /user/{id}/keys`                                 | diri sendiri, atau berbagi family/wallet | —                                                                                                                                                                                                                                                                                                                                                   | `{ id, public_key, sign_public_key }`. Selain itu `404`                                                                                                                                                               |
| `POST /family/{id}/rotation`                          | family admin                             | `{ key_version }` (tersimpan + 1)                                                                                                                                                                                                                                                                                                                   | `{ id, key_version, expires_at }`. Berlaku 15 menit, diperpanjang setiap ada aktivitas. `409` + `data.started_by`/`expires_at` (ada rotasi berjalan) atau `data.key_version`                                          |
| `GET /family/{id}/rotation/records?page&per_page≤200` | admin pemulai                            | —                                                                                                                                                                                                                                                                                                                                                   | `{ data: [{ table, record_id, field, scope, revision, envelope }], meta: { current_page, last_page, per_page, total } }`                                                                                              |
| `POST /family/{id}/rotation/records`                  | admin pemulai                            | `{ rotation_id, records: [{ table, record_id, field, revision (tersimpan + 1), envelope }] }`, maksimal 200                                                                                                                                                                                                                                         | `{ staged }`. `400` atau `409` menolak seluruh batch. `data.reason: "rotation_replaced"`: id itu bukan rotasi yang sedang berjalan                                                                                    |
| `POST /family/{id}/rotation/commit`                   | admin pemulai                            | `{ rotation_id, public_key, key_version, member_keys: [{ user_id, wrapped_private_key, recipient_public_key }] }` (diri sendiri dan setiap anggota yang memegang key). Family dengan Secret Key juga wajib mengirim `secret_wrapped_private_key`, `secret_kek`, `secret_generation`; `secret_change: true` kalau Secret Key-nya baru (generasi + 1) | `{ key_version }`. `409` + `data.missing` (record belum lengkap, rotasi tetap terbuka), `data.user_id`, atau `data.reason`: `rotation_replaced`, `secret_wrap_required`, `secret_generation_changed`, `no_secret_key` |
| `DELETE /family/{id}/rotation`                        | family admin                             | —                                                                                                                                                                                                                                                                                                                                                   | `null`. Tidak ada rotasi → `404`                                                                                                                                                                                      |

`POST /family/{id}/rotate-key` **sudah dihapus**: rotasi tanpa menyegel ulang data membuat data lama
tidak terbaca. Rotasi untuk admin pemulai yang sudah tidak aktif (di-revoke, keluar, atau kedaluwarsa)
menjawab `404`.

**Undangan** berlaku **5 menit** untuk satu orang, dan undangan baru menggantikan yang lama. Kode 8
karakternya berganti setiap 30 detik, dan server menerima satu langkah sebelum dan sesudahnya. Lima
kode salah mengakhiri undangan. QR dibuat di perangkat pengundang dan **tidak pernah** dikirim ke server:
isinya id undangan, kode, kunci preview, fingerprint key family, dan Family Secret Key yang tersegel.
`unseal_key` untuk membukanya hanya diberikan ke orang yang berhasil gabung.

`POST /family/join` tidak punya kode error, jadi `data/remote/mappers.ts` memetakan `message` dari `400`
ke `FamilyInviteError`.

### 4.13 Passkey

Kontrak lengkap: `docs/encryption.md` §11.2 di Uangku-BE. Masuk dan buka kunci ada di `PasskeyRepository`; daftar,
menambah, mengganti nama dan menghapus (My Account → Passkeys) di `ManagePasskeyRepository`.

| Endpoint                               | Body                                       | Sukses                                                                                                                                                    |
| -------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/passkey/login/options`     | —                                          | `{ challenge_id, options }`                                                                                                                               |
| `POST /auth/passkey/login` (web)       | `{ challenge_id, credential, can_unlock }` | Seperti `login` (§4.3) ditambah `passkey_wrapped_private_key` dan `passkey_wrapped_sign_private_key`; `can_unlock: false` → hanya `{ email }`, tanpa sesi |
| `POST /auth/passkey/unlock/options` 🔒 | —                                          | `{ challenge_id, options }`                                                                                                                               |
| `POST /auth/passkey/unlock` 🔒         | `{ challenge_id, credential }`             | Kunci terbungkus yang sama, tanpa token                                                                                                                   |

- **Output PRF passkey adalah kunci pembuka data dan tidak pernah dikirim.** `core/platform/webauthn.ts` menyusun
  `credential` sendiri dengan `clientExtensionResults: {}` (server menolak request yang memuat hasil PRF), dan
  `PasskeyRepositoryImpl` menimpa byte-nya dengan nol setelah dipakai. Jangan pakai `credential.toJSON()`.
- Passkey tanpa PRF (tergantung browser dan password manager) hanya membuktikan siapa user-nya: login mengirim
  `can_unlock: false`, lalu layar meminta password dan Secret Key untuk email dari jawaban itu.
- Challenge berlaku 5 menit dan sekali pakai. FE memintanya sebelum tombol ditekan, karena Safari mewajibkan dialog
  dibuka langsung dari klik, dan menggantinya tiap 2 menit selama halaman terlihat.
- Dialog passkey dibuka **di luar** lock `uangku-auth`; hanya `POST /auth/passkey/login` yang di dalamnya.
- `data.reason`: `410 passkey_unknown` (passkey tidak ada di akun mana pun, atau akun ini tidak punya lagi),
  `400 passkey_invalid`, `503 passkey_unavailable`. Setelah `passkey_unknown` saat masuk, FE memberi tahu password
  manager lewat `signalUnknownCredential`. Akun diblokir: `400` dengan `data: null`, seperti login.
- `localStorage` `uangku.passkey-used` berisi user id yang terakhir masuk dengan passkey di browser ini, bukan rahasia.
  Kalau itu user yang sesinya terkunci, buka kunci menawarkan passkey dulu, sebelum PIN atau password. Dihapus kalau
  passkey itu ternyata tidak bisa membuka data atau sudah tidak ada.
- Secret Key tidak dipakai, jadi `keyring.secretKey` bernilai `null` setelahnya, dan sesi ini tidak bisa mendaftarkan
  PIN (`canSealPin` bernilai `false`). Hanya online. Ganti password dan menambah passkey lalu meminta Secret Key diketik.

**Mengelola passkey** (semua 🔒):

| Endpoint                        | Body                                                                                | Sukses                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /user/passkeys`            | —                                                                                   | `{ passkeys: [{ id, credential_id, name, created_at, last_used_at }], max }`, terlama dulu |
| `POST /user/passkeys/code`      | `{ auth_key }`                                                                      | `{ email, uuid }`; panggil lagi untuk kirim ulang                                          |
| `POST /user/passkeys/options`   | `{ otp, uuid }` atau `{ grant }`                                                    | `{ challenge_id, options, grant }`                                                         |
| `POST /user/passkeys`           | `{ challenge_id, credential, name, wrapped_private_key, wrapped_sign_private_key }` | Satu passkey                                                                               |
| `PUT /user/passkeys/{id}`       | `{ name }` (maks. 40)                                                               | Satu passkey                                                                               |
| `POST /user/passkeys/{id}/code` | —                                                                                   | `{ email, uuid }`                                                                          |
| `DELETE /user/passkeys/{id}`    | `{ otp, uuid }`                                                                     | `200`, juga kalau passkey-nya sudah tidak ada                                              |

- Urutan menambah: password (`prepareLogin` → `auth_key`, diperiksa server) → kode email → dialog browser →
  `sealPasskeyUnlock` → simpan. `grant` dipakai untuk mencoba lagi selama 5 menit tanpa kode baru; setelah itu
  `code_expired`, dan FE kembali ke langkah kode. Challenge sekali pakai, juga kalau simpannya gagal.
- Banyak authenticator baru memberi output PRF saat passkey **dipakai**, bukan saat dibuat (`prf.enabled` tanpa hasil).
  FE lalu meminta passkey itu dipakai sekali, dengan challenge buatan sendiri yang tidak dikirim ke server. Tanpa PRF
  sama sekali, passkey tidak disimpan.
- Simpan yang tidak dijawab diperiksa lewat `GET /user/passkeys` (`credential_id`). Kalau tidak ada di sana, atau
  daftarnya juga gagal dibaca, simpannya masih bisa selesai belakangan: layar bilang passkey mungkin sudah tersimpan,
  dan password manager tidak disuruh menghapusnya.
- `data.reason`: `400 invalid_credentials | code_invalid | code_expired | code_burned | passkey_invalid`,
  `409 passkey_limit | passkey_exists`, `410 passkey_unknown`, `503 passkey_unavailable`.
- Nama awal ditebak dari AAGUID (`data/passkeyName.ts`) dan bisa langsung diganti.

**Tawaran setelah masuk** (`/add-passkey`, `PasskeyOfferPage`, `data/passkeyOffer.ts`):

- Muncul setelah masuk atau buka kunci dengan password, dan setelah Emergency Kit saat daftar. Hanya kalau browser
  mendukung passkey, akunnya belum punya passkey, dan akun itu belum pernah menjawab tawaran di browser ini
  (`localStorage` `uangku.passkey-offered`, daftar user id). Saat masuk, jumlahnya dari `GET /user` →
  `config.passkey_count` (tanpa angka itu tidak ditawarkan); akun yang baru dibuat pasti belum punya.
- Password tidak diminta lagi: `auth_key` dari login atau registrasi yang baru terjadi ditahan di `keyring` (memori saja)
  untuk `POST /user/passkeys/code`, dan dihapus begitu layar selain Emergency Kit dan tawaran terbuka, atau sesinya
  berakhir. Kalau tidak ada yang akan ditawarkan, `auth_key` tidak ditahan sama sekali.
- Pindah ke layar lain di app dihitung sebagai jawaban, setelah layar itu terbuka. Memuat ulang, menutup tab, atau
  keluar dari app tidak: tawarannya muncul lagi di login berikutnya. Satu tawaran per login: tawaran PIN (§4.7)
  menunggu login berikutnya.

---

## 5. Alur end-to-end

### 5.1 Registrasi

Urutan layar web: form → Secret Key → verifikasi email → Emergency Kit. Verifikasi diletakkan paling
akhir karena OTP baru diperiksa saat akun dibuat dan hanya berlaku 5 menit (§4.2).

1. Form nama + email + password → `POST /auth/pre-register`.
2. `reg = await crypto.prepareRegistration(password, null, crypto.defaultKdfIterations)` (Secret Key
   dibuat di dalamnya), lalu buang password.
3. Masuk layar verifikasi → `POST /otp/send/register` (simpan `uuid`; kalau sesi sudah habis, ulangi
   `pre-register` dulu).
4. Submit kode: `POST /auth/register` (web) dengan kedua keypair, di dalam lock `uangku-auth` → simpan
   access token, `reg.session`, dan user id di memori. `start_date_month` tidak dikirim. Lalu buat
   wallet pertama `"Cash"` saldo `"0"` lewat `POST /wallet` (§4.10), disegel dan ditandatangani dengan
   user id yang baru didapat.
5. Emergency Kit: tampilkan `reg.secretKey`, wajibkan user mengunduh atau mencetak PDF-nya (dibuat di
   browser, tidak diunggah), dan tawarkan "Remember Secret Key" (§3.5).

### 5.2 Login

1. `POST /auth/salt { email }` → `{ salt, iterations }`.
2. `{ authKey, preparation } = await crypto.prepareLogin(password, secretKey, salt, iterations)`.
3. `POST /auth/login { email, auth_key: authKey }` (web).
4. `session = await crypto.completeLogin(preparation, data.wrapped_private_key, data.public_key,
data.wrapped_sign_private_key, data.sign_public_key)` (preparation ikut di-destroy). Simpan
   `session` dan user id di memori. Public key untuk `sealEnvelope`/`openEnvelope` diambil dari
   `session`, yang sudah terbukti cocok.
5. `GET /user` untuk profil, status PIN, dan family.

### 5.3 Membuka data setelah reload

`POST /auth/refresh-token` → `200` (sesi masih ada, data terkunci) → layar "buka kunci" (password +
Secret Key).
Masalah: `wrapped_private_key` dan `public_key` hanya dikembalikan oleh `login`, dan `GET /user` tidak
menyertakannya. Jadi "buka kunci" saat ini harus menjalankan **alur login lengkap §5.2 lagi** (§7).
Lakukan di dalam lock `uangku-auth`.

### 5.4 Membaca wallet dan saldo

1. `GET /wallet` → wallet pribadi, dan `GET /wallet?family_id=<id>` → wallet family itu.
2. Wallet `personal`: pastikan `envelopeSigner(name) === userId`, lalu `openEnvelope(session, name,
(wallets, id, name, id, revision), session.signPublicKeyBase64)`. Wallet `family` dibuka dengan
   `openFamilyEnvelope(familyKeyring.get(familyId), …)` dan signing key penulis dari `keyPins`. Belum
   diimplementasikan di `WalletRepositoryImpl` (§3.4).
3. Saldo terkini: `GET /wallet/{id}/snapshot` → buka `balance` dengan konteks
   `(wallet_snapshots, id, balance, id, snapshot.revision)`, atau buka `wallet.amount` kalau snapshot
   `null`.
4. Revisi wallet atau snapshot yang lebih rendah dari yang pernah dilihat di halaman ini tidak dibuka
   (anti-rollback, hanya di memori).

### 5.5 Mencatat transaksi

1. `GET /wallet/{id}/snapshot` → `snap` (boleh `null`).
2. `saldoLama` = `openEnvelope(snap.balance)` atau `openEnvelope(wallet.amount)` kalau `snap` null.
3. `saldoBaru` = `saldoLama ± nominal` (tanda sesuai transaction type).
4. `POST /transaction` dengan `transaction_id` buatan klien, `amount` dan `description` untuk
   `(transactions, transaction_id, amount|note, wallet, 1)`, `balance` untuk
   `(wallet_snapshots, wallet, balance, wallet, (snap?.revision ?? 0) + 1)`, dan
   `snapshot_id = snap?.id ?? null`.
5. Kalau `400 "Snapshot not found or does not match…"`: ulangi dari langkah 1.
6. Edit dan hapus: sama, dengan `PUT`/`DELETE` dan `snapshot_id` wajib.

Wallet family sama, dengan semua envelope disegel ke public key family dan `key_version` di body. Kalau
`409` + `data.key_version`, buka ulang family key lalu ulangi dari langkah 1. Saldo yang terakhir ditulis
anggota yang belum diverifikasi tidak terbuka, jadi tidak ada transaksi yang bisa dibangun di atasnya.

Transfer sama, untuk dua wallet dalam satu request: saldo asal berkurang dan saldo tujuan bertambah
sebesar nominal yang sama, dan kalau salah satu snapshot basi, keduanya dihitung ulang. Hanya sisi wallet
family yang disegel ke family key. Transfer tidak dihitung sebagai pemasukan atau pengeluaran.

Di FE: `features/transaction/data/TransactionRepositoryImpl.ts` (paling banyak tiga percobaan).

### 5.6 Family

Semua langkah memakai use case dari `features/family/di.ts`. Kegagalan yang bisa ditindaklanjuti user
dilempar sebagai `FamilyKeyError` (`failure.reason`) atau `FamilyInviteError` (`reason`). Selama rotasi,
penulisan family gagal dengan `rotationInProgress` + `expiresAt`.

1. **Buat family:** `createFamily(name)` → `{ familyId, secretKey }`, dan key-nya langsung terbuka.
   Tampilkan `secretKey` di Family Kit. Setelah itu simpan nama sendiri dengan `setDisplayName`.
   Kalau browser menolak menyimpan data anti-rollback, family tetap jadi dan hasilnya sama, tetapi key-nya
   belum terbuka: `setDisplayName` gagal dengan `storageUnavailable`. Jangan membuat family lagi.
2. **Undang:** `createInvite(familyId, { familyName, inviterName, secretKey })` → handle undangan.
   - Panggil `current()` lagi setiap `validUntil` untuk kode dan QR baru, dan `close()` saat sheet ditutup.
   - `secretKey` (dari Family Kit) dicek dulu dan masuk ke QR. `wrongSecretKey`: salah ketik atau sudah
     diganti. `null`: undangan tanpa Secret Key.
   - `current()` melempar `gone` kalau undangan sudah lewat atau user sudah keluar.
3. **Gabung dengan QR:** `readInvite(frame)` untuk layar konfirmasi, lalu `joinWithQr(frame)`. Kode di QR
   hanya berlaku 30–60 detik, jadi pindai ulang kalau user lama mengonfirmasi (`codeInvalid`).
   **Dengan kode:** `joinWithCode(code)`.
   - Hasilnya `JoinedFamily`. Kalau `keyOpened: false`, user **sudah** menjadi anggota: jangan gabung lagi.
   - `failure.reason: "pending"` dan `hasSecretKey`: minta Family Secret Key, lalu panggil
     `openFamilyKeyWithSecret(familyId, secretKey, fingerprint)`.
   - `familyKeyMismatch`: family baru dirotasi, atau server memberi key yang salah. Minta QR baru dan coba
     lagi dengan fingerprint-nya, atau tunggu admin memberi key. Jangan mencoba lagi tanpa fingerprint.
4. **Daftar anggota:** `getFamily` dan `getMembers`. `name.state` bisa `shown`, `none`, atau `unverified`
   (bandingkan safety number `writerId` dulu). Panggil `refreshOwnName` saat layar dibuka: nama yang
   ditandatangani ulang oleh rotasi admin ditandatangani lagi oleh pemiliknya. `nameNeeded`: minta user
   mengetik namanya.
5. **Verifikasi anggota:** `memberSafetyNumber(userId)` menampilkan safety number (atau QR). Kedua
   orang membandingkannya langsung, lalu `confirmSafetyNumber(userId, safetyNumber)` dipanggil. Langkah
   ini wajib sebelum key dibungkus untuk anggota itu, dan sebelum data yang mereka tulis dipercaya.
6. **Beri key tanpa Secret Key:** admin memanggil `grantPendingMembers(familyId)`. Hanya anggota pending
   yang sudah `verified` yang diberi key. Anggota yang lebih dulu membuka key sendiri dilewati.
7. **Buka key:** anggota memanggil `openFamilyKey(familyId)`.
   - `pending`: belum diberi key. Kalau family punya Secret Key, minta itu. Kalau tidak, tunggu admin.
   - `untrustedGranter`: verifikasi admin pemberinya dulu.
   - `rolledBack` dan `secretRolledBack`: server menyajikan versi lama. Tampilkan sebagai peringatan
     keamanan.
   - **Ganti Family Secret Key** (hilang atau bocor ke orang luar): admin memanggil
     `changeSecretKey(familyId)` dan menampilkan hasilnya di Family Kit.
8. **Rotasi** (`rotateFamilyKey(familyId, memberIds, { changeSecretKey, onProgress })`). Untuk
   mengeluarkan anggota, **revoke dulu, baru rotasi** tanpa dia. `memberIds` adalah anggota lain yang tetap memegang key.
   - `untrustedMember`: verifikasi anggota itu dulu, lalu coba lagi. Kandidat yang sama dipakai lagi.
   - `rotationInProgress`: ada rotasi yang sedang berjalan.
     - Dimulai admin lain, atau oleh user ini dari perangkat lain atau tab yang kehilangan kandidatnya.
     - Rotasi tidak pernah dibatalkan otomatis. Tawarkan `abortRotation` secara eksplisit: `DELETE`
       tidak menyebut id, jadi yang dibatalkan bisa saja rotasi dari perangkat lain.
   - `newSecretKey`: tampilkan di Family Kit, karena Secret Key lama tidak berlaku lagi. Kalau tab
     tertutup sebelum sempat ditampilkan, ganti lagi dengan `changeSecretKey`.
   - `untrustedGranter`: admin yang terakhir menyegel Secret Key belum diverifikasi di sini. Verifikasi
     dulu, atau rotasi dengan `changeSecretKey: true`.
   - `storageUnavailable`: browser menolak menyimpan data anti-rollback, jadi versi tidak diterima. Kalau
     `failure.newSecretKey` terisi (rotasi atau `changeSecretKey`), server sudah memakai Secret Key baru
     itu: tetap tampilkan di Family Kit, karena itu satu-satunya salinannya.
   - `openFamilyKey` mengembalikan `rotationRequired: true` kalau ada pemegang key yang keluar dan belum
     ada rotasi sesudahnya, atau rotasi lanjutan di perangkat ini belum selesai. Rotasinya opsional,
     karena server sudah menolak mantan anggota. Tawarkan ke admin, jangan jalankan otomatis.
   - `unverifiedRecord`: rotasi berhenti, tetapi penulisan family tetap terkunci sampai rotasi kedaluwarsa
     (15 menit tanpa aktivitas). Verifikasi `writerId` lalu rotasi lagi, atau tawarkan `abortRotation`.
   - `rotationCancelled`: revoke, leave, atau kedaluwarsa membatalkan rotasi. Coba lagi.
   - `rotatedAgain: true`: kandidat tersimpan masih bisa dibuka anggota yang sudah keluar (lewat wrap
     atau Secret Key lama), jadi sudah dirotasi sekali lagi tanpa dia.
   - `abortRotation(familyId)` membatalkan dan melepas kunci tulis.

---

## 6. Rate limit

Lebih dari batas → `429` dengan header `Retry-After`. Body-nya bukan amplop Uangku (§1.5).

| Endpoint                                                                                           | Batas                                                      |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `POST /auth/login`                                                                                 | 10/menit                                                   |
| `POST /auth/salt`                                                                                  | 20/menit                                                   |
| `POST /auth/refresh-token`                                                                         | 20/menit (per IP, atau per user kalau Bearer ikut dikirim) |
| `POST /auth/register`, `/auth/reset-password`, `/otp/send/register`, `/otp/send/forgot-password`   | 10/menit per IP **dan** 5/menit per email                  |
| `POST /auth/change-password`, `/otp/send/change-password`, `/otp/send/pin`, `/otp/send/forgot-pin` | 5/menit per user, kuota per route                          |
| `POST /auth/pin`, `POST /auth/pin/reset`                                                           | 5/menit, kuota terpisah                                    |
| `POST /auth/pin/devices`, `POST /auth/pin/devices/{id}/unlock`                                     | 10/menit, kuota terpisah                                   |
| `POST /auth/passkey/login/options`, `POST /auth/passkey/unlock/options`                            | 20/menit, kuota terpisah                                   |
| `POST /auth/passkey/login`, `POST /auth/passkey/unlock`                                            | 10/menit, kuota terpisah                                   |
| `POST /user/passkeys/code` + `POST /user/passkeys/{id}/code`                                       | 5/menit dan 20/jam per user, **berbagi** kuota             |
| `POST /user/passkeys/options`                                                                      | 10/menit per user                                          |
| `POST /auth/pin/verify` + `DELETE /auth/pin`                                                       | 5/menit, **berbagi** kuota                                 |
| `GET /family/{id}/secret-wrap`                                                                     | 5/menit dan 30/jam per user                                |
| `POST /family/{id}/invite`, `POST /family/join`                                                    | 10/menit dan 60/jam per user, kuota per route              |
| `GET /family/invite/{id}/preview`                                                                  | 30/menit dan 300/jam per user                              |
| `member-key`, `POST /family/{id}/my-key`, `PUT /family/{id}/secret`                                | 30/menit dan 300/jam per user, **berbagi** kuota           |

Tombol "kirim ulang OTP" sebaiknya diberi cooldown di UI.

---

## 7. Known gaps & quirks BE

Daftar ini ditemukan saat menyusun kontrak. Bagian A perlu diputuskan atau diperbaiki di BE atau di
library kripto sebelum fiturnya bisa dibuat dengan benar. Bagian B cukup ditangani di FE.

### A. Perlu keputusan / perbaikan

1. ✅ **Transaksi pertama di wallet baru merusak saldo.** Sudah diperbaiki di BE: `balance` wajib dan
   disimpan apa adanya, juga tanpa `snapshot_id`.
2. ✅ **`snapshot_id` opsional di `POST /transaction`.** Sudah diperbaiki di BE: kalau dikosongkan padahal
   snapshot sudah ada, hasilnya `400` (snapshot tidak cocok).
3. ✅ **Tidak ada tanggal transaksi.** Sudah ada `transaction_date` (§4.11). FE ini **membutuhkannya**:
   BE dengan field itu harus di-deploy lebih dulu.
4. ✅ **`GET /transaction` hanya mengembalikan transaksi buatan user sendiri.** Sudah diperbaiki di BE:
   dengan `family_id` isinya transaksi semua anggota (§4.11). FE ini **membutuhkannya**: BE dengan
   perubahan itu harus di-deploy lebih dulu.
5. **Daftar member wallet tidak menyertakan nama, dan email-nya ciphertext server.** Anggota family
   punya `display_name` tersegel (§5.6), yang kosong sampai anggota itu membuka key dan mengisinya.
6. **`wrapped_private_key` dan `public_key` hanya ada di response `login`.** Untuk membuka kunci setelah
   reload, FE terpaksa memanggil login lagi (§5.3).
7. **`search` di `GET /transaction` tidak berfungsi** atas ciphertext. Pencarian harus di klien setelah
   data didekripsi (hanya atas halaman yang sudah dimuat).
8. ~~`@uangku/core-crypto` belum mendukung kunci family~~ **Selesai** (§3.4). Lapisan data dan domain-nya
   ada di `features/family`, dan dipakai layar family serta wallet family.
9. **Test vector BE belum di-commit** (`docs/test-vectors/kdf-vectors.json`). Karena web dan mobile
   memakai library yang sama, keduanya konsisten satu sama lain, tapi kecocokan dengan implementasi
   referensi PHP di BE belum dibuktikan dengan vector bersama.
10. **Tidak ada endpoint semua sub-category.** Untuk tahu kategori mana yang punya sub-category, FE
    harus bertanya per kategori. Web client memuatnya saat kategori di-expand, sehingga tombol expand
    tampil di semua kategori.
11. **Sub-category family hanya terlihat oleh pembuatnya** (§4.9).
12. **Nama sub-category tidak terenkripsi.** `docs/encryption.md` BE §10 menyebut sub-category
    memakai kunci sistem, tapi kodenya menyimpan dan mengirim plaintext.

### B. Cukup ditangani di FE

13. `body.status` ≠ HTTP status pada `/otp/send/*`; `QueryException` dibalas HTTP
    200 dengan `body.status: 500`. Pakai aturan di §1.4.
14. ~~`GET /wallet` → `meta.total_page` salah~~ **Diperbaiki** di BE. Pembaca semua halaman tetap memakai
    `ceil(total_data / 10)`, yang benar untuk semua list.
15. ~~`GET /wallet?family_id=` tidak memfilter~~ **Diperbaiki** di BE: hanya wallet family itu, dan `403`
    untuk family yang bukan milik user.
16. Hampir semua list di-paginate 10/halaman dan tidak bisa diubah (kecuali transaksi). Untuk daftar
    kecil seperti wallet, kategori, dan member, ambil semua halaman.
17. Login gagal dibalas `400`, bukan `401`.
18. Error OTP saat register `409`, sedangkan di reset/ganti password `400`.
19. Dua format timestamp (§1.6), `is_pin_enabled` berupa `0`/`1`.
20. `POST /transaction` mengembalikan `categories`/`transaction_type` berupa ID, sedangkan list
    mengembalikan objek. Setelah create, sebaiknya refetch list atau gabungkan sendiri.
21. Snapshot terakhir ditentukan dari `created_at` dengan presisi detik. Dua transaksi dalam detik yang
    sama di wallet yang sama bisa memicu bentrok `snapshot_id`. Cukup ulangi sesuai §5.5.
22. `GET /wallet/{id}/transaction` selalu `404`.
23. `429` tidak memakai amplop.
24. `GET /categories` → `meta.total_page` berisi nomor halaman saat ini. Hitung sendiri dengan
    `ceil(total_data / 10)`.
25. `GET /categories?filter=` mencocokkan nama transaction type, bukan ID (§4.1).
26. Urutan `GET /categories` tidak dijamin, jadi satu item bisa muncul di dua halaman dan item lain
    tidak muncul sama sekali. Web client menolak hasil yang item uniknya lebih sedikit dari
    `total_data` (user melihat tombol Retry). BE sebaiknya menambah `ORDER BY` pada kolom unik.
27. `GET /wallet` juga tanpa `ORDER BY` (`WalletAccessRepositoryImplement::getWalletPaging`),
    dengan risiko yang sama seperti nomor 26. Web client mengurutkan sendiri menurut `created_at`.
28. Item `GET /wallet` tidak membawa saldo terkini, jadi list wallet butuh 1 request ditambah 1
    `GET /wallet/{id}/snapshot` per wallet (diverifikasi dari kode BE, 2 Des 2026). BE sebaiknya
    menyertakan `balance` snapshot terakhir (dan role user) di item list.

---

## 8. Setup development lokal

**FE (`vite.config.ts`):** proxy membuat `/api` same-origin, jadi lokal tidak butuh CORS. Biarkan
`VITE_API_BASE_URL` kosong saat development.

```ts
server: {
  host: '::',
  port: 5173,
  strictPort: true,
  proxy: { '/api': { target: 'http://localhost:8000', changeOrigin: true } },
},
```

**BE (`.env` lokal):**

```env
AUTH_WEB_COOKIE_NAME=uangku_rt
AUTH_WEB_COOKIE_SECURE=false
AUTH_WEB_ALLOWED_ORIGINS=http://localhost:5173
```

Jebakan:

- Buka app di **`http://localhost:5173`** persis. `127.0.0.1:5173` atau `[::1]:5173` adalah origin
  berbeda, sehingga refresh/logout dibalas `403 "Origin not allowed"`.
- Web Locks dan WebCrypto (yang dipakai `@uangku/core-crypto`) hanya ada di secure context. Membuka app
  dari Windows lewat IP WSL dengan http akan mematikan keduanya. Pakai `localhost`.
- Nama cookie `__Host-` butuh HTTPS, makanya `.env` lokal memakai `uangku_rt`.
- BE: `php artisan octane:start` (port 8000) atau Docker Compose (`docker-compose-desktop.yaml`).
  Database dan Redis harus jalan.
