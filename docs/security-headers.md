# Content-Security-Policy & header keamanan

Uangku Zero-Knowledge: kunci ada di memori browser, dan Secret Key bisa tersimpan di perangkat
(`api-contract.md` §3.5). Script yang disusupkan ke halaman (XSS) bisa memakai keduanya. CSP adalah
lapis pertahanan kedua setelah kode yang tidak punya celah.

## Keputusan (1 Des 2026)

App belum pernah di-deploy dan host-nya belum ditentukan, jadi:

1. `bun run build` menyisipkan CSP sebagai `<meta http-equiv>` di `dist/index.html`. Berlaku di host
   mana pun.
2. `vite preview` mengirimnya sebagai **header**, ditambah `frame-ancestors 'none'`, supaya e2e di CI
   menguji bentuk yang sama dengan produksi.
3. **Saat deploy, host wajib mengirim header itu** (lihat bawah). Meta tag tidak bisa memakai
   `frame-ancestors`, jadi tanpa header app masih bisa dibingkai situs lain (clickjacking).
4. Dev server (`bun dev`) tidak memakai CSP: hot reload dan devtools Vite butuh script dan style
   inline.

Sumber kebijakan: `build/contentSecurityPolicy.ts`. Jangan menulis ulang daftarnya di tempat lain.

## Kebijakan

Build dengan API di origin yang sama (tanpa env tambahan):

```text
default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src blob:; base-uri 'none'; form-action 'none'
```

| Directive | Isi | Alasan |
|---|---|---|
| `default-src` | `'none'` | Yang tidak disebut ditolak (frame, media, …) |
| `script-src` | `'self'` | Hanya bundle app. Tanpa `unsafe-inline` dan `unsafe-eval` |
| `style-src` | `'self'` | CSS hasil build. `:style` di Vue tetap jalan karena lewat CSSOM |
| `font-src` | `'self'` | File font Poppins dan Montserrat, ikut di build (`@fontsource`) |
| `img-src` | `'self'`, `data:`, storage | `data:` untuk aset kecil yang di-inline Vite |
| `connect-src` | `'self'`, origin API | Tujuan `fetch`. Membatasi ke mana data bisa dikirim |
| `worker-src` | `'self'` | Service worker `sw.js`, yang membuka app tanpa koneksi |
| `manifest-src` | `'self'` | `manifest.webmanifest` untuk instal ke home screen |
| `object-src` | `blob:` | PDF Emergency Kit dibuka untuk dicetak dari URL `blob:`, yang mewarisi CSP ini, dan browser bisa menampilkan PDF lewat objek tersemat |
| `base-uri` | `'none'` | URL relatif tidak bisa dibelokkan |
| `form-action` | `'none'` | Semua form ditangani app. Submit native akan menaruh password di request |
| `frame-ancestors` | `'none'` (header saja) | Anti-clickjacking |

## Env saat build

| Variabel | Pengaruh |
|---|---|
| `VITE_API_BASE_URL` | URL penuh (`https://uangku.com/api`) menambah origin-nya ke `connect-src`. Kosong atau path berarti `'self'` |
| `VITE_STORAGE_ORIGIN` | Origin storage BE (MinIO/S3) ditambahkan ke `img-src`. Wajib diisi begitu app menampilkan avatar atau ikon kategori |

Nilai yang bukan path atau URL http(s) menggagalkan build. File `.env` lokal ikut terbaca, jadi build di
komputer developer bisa memuat `http://localhost:8000` di `connect-src`. **Build produksi harus
dijalankan dengan env produksi** (di CI file itu tidak ada).

## Memasang header di host

`server.ts` (`bun start`) sudah mengirimnya: kebijakannya dibaca dari `dist/index.html`. Host lain juga
harus menyajikan `index.html` dan `sw.js` dengan `Cache-Control: no-cache`, supaya versi baru ditemukan.

Nilai header = isi `content` pada meta CSP di `dist/index.html` hasil build produksi, ditambah
`; frame-ancestors 'none'`. Contoh di bawah untuk topologi same-origin; ganti nilainya kalau build
memakai env di atas. Tiga header tambahan (`nosniff`, `Referrer-Policy`, HSTS) disarankan; contoh ini
belum diuji di host sungguhan.

### Nginx

```nginx
location / {
    try_files $uri $uri/ /index.html;

    add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Strict-Transport-Security "max-age=31536000" always;
}
```

- `add_header` di dalam sebuah `location` **menggantikan** semua header dari level di atasnya. Ulangi
  di setiap `location` yang menyajikan file app.
- Pada topologi same-origin, **jangan** kenakan CSP ini ke Laravel (`/api`, panel admin, Swagger UI di
  `/api/documentation`): halaman-halaman itu butuh kebijakan lain.

### Cloudflare Pages / Netlify (`dist/_headers`)

```text
/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000
```

Simpan sebagai `public/_headers` supaya ikut tersalin ke `dist/`.

### Vercel (`vercel.json`)

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        {
          "key": "Content-Security-Policy",
          "value": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        },
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "Referrer-Policy", "value": "no-referrer" },
        { "key": "Strict-Transport-Security", "value": "max-age=31536000" }
      ]
    }
  ]
}
```

Setelah deploy, cek: `curl -I https://<domain-app>/` harus memuat `Content-Security-Policy` dengan
`frame-ancestors 'none'`, dan console browser bersih saat daftar, login, dan mencetak Emergency Kit.

## Pengujian

- `build/__tests__/contentSecurityPolicy.spec.ts`: isi kebijakan dan pembacaan env.
- `e2e/support/test.ts`: setiap spec yang memakai `test` dari file ini gagal kalau halaman melanggar
  CSP. Spec baru harus mengimpor dari sana, bukan dari `@playwright/test`.
- `e2e/csp.spec.ts`: header dan meta ada, script inline ditolak, dan semua layar dibuka tanpa
  pelanggaran.
- CSP hanya ada di hasil build, jadi e2e baru mengujinya dengan `bun run build` lalu
  `CI=1 bun test:e2e`.

## Batasan

- CSP tidak menahan kode jahat yang masuk **ke dalam bundle** (dependency yang disusupi): script itu
  berasal dari origin sendiri. `connect-src` mempersempit pengiriman data lewat `fetch`, tapi tidak
  mencegah pengiriman lewat navigasi ke URL luar.
- Mencetak Emergency Kit di browser sungguhan (penampil PDF bawaan) belum diverifikasi: e2e headless
  tidak menampilkan PDF.
- Tidak ada pihak ketiga yang diizinkan.
- Menambah sumber baru (CDN, analytics, gambar dari domain lain) berarti mengubah
  `build/contentSecurityPolicy.ts` dan header di host.
