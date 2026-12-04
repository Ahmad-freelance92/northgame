# NorthPineGame

## Menjalankan proyek

1. Siapkan Supabase dengan autentikasi email dan kata sandi. Masukkan URL aplikasi dalam pengaturan Auth.
2. Terapkan migrasi dalam `supabase/migrations` secara berurutan. Jika proyek sudah menjalankan migrasi dasbor kreator, tambahkan migrasi yang mengikuti `20261127083700_creator_revenue.sql`.
3. Salin `.env.example` ke `.env`. Isi URL Supabase dan kunci publik. Jalankan `npm ci` dan `npm run dev`. Gunakan `npm run build` untuk membangun aplikasi.

## Langganan dan pencairan

- Kreator menetapkan harga bulanan dalam rupiah di formulir unggahan atau di Dasbor Kreator. Harga nol menjadikan game gratis. Untuk game lama yang berbayar, pemilik menetapkan harga rupiah terlebih dahulu. Untuk unggahan lama yang belum memiliki pemilik, admin mengisi `public.games.creator_id` setelah memverifikasi kepemilikan.
- Pemain memilih **Langganan** pada kartu game, masuk, lalu menyelesaikan checkout di Xendit. Siklus yang dibayar dan dikonfirmasi oleh webhook menghasilkan akses bermain untuk game tersebut, dengan masa berlaku satu bulan dari tanggal jadwal siklus. Pemain dapat menghentikan perpanjangan dari halaman yang sama.
- Dari setiap pembayaran yang dikonfirmasi, komisi platform adalah 20% dibulatkan ke bawah ke rupiah terdekat. Sisanya masuk ke saldo kreator. Riwayat pendapatan USD lama disimpan sebagai USD, di luar pencairan rupiah.
- Kreator memilih rekening bank atau dompet digital dan menyetujui biaya aktivasi Rp10.000. Pilihan dompet digital mencakup DANA, OVO, GoPay, dan ShopeePay jika kanal tersebut tersedia pada akun Xendit. Biaya dipotong sekali ketika saldo kreator cukup, termasuk jika rekening diubah setelah aktivasi. Pencairan dikirim otomatis ketika saldo yang tersedia setelah biaya mencapai ambang. Nilai awalnya Rp50.000, dapat disesuaikan di server.
- Dana yang sedang dicairkan langsung dicadangkan. Pencairan yang dilaporkan gagal atau dikembalikan menambah dana kembali ke saldo. Simpan ulang rekening setelah memeriksa detailnya untuk mencoba lagi. Biaya transfer dari Xendit, apabila ada, ditagihkan kepada akun bisnis dan tidak dikurangkan dari saldo kreator oleh aplikasi.

## Menyambungkan Xendit

Mulai dengan akun dan kunci Xendit mode tes. Aktifkan Payment Sessions, Subscriptions, dan Payouts v2 untuk bisnis Indonesia. Simpan nilai berikut sebagai **Supabase Edge Function Secrets**.

| Nama | Nilai |
| --- | --- |
| `APP_URL` | URL HTTPS aplikasi, termasuk jalur bila aplikasi di-host pada subdirektori |
| `XENDIT_PAYMENT_KEY` | Kunci API yang diizinkan membuat Payment Sessions dan mengelola langganan |
| `XENDIT_PAYOUT_KEY` | Kunci API yang diizinkan membuat dan membaca Payouts |
| `XENDIT_CALLBACK_TOKEN` | Token verifikasi webhook dari dasbor Xendit |
| `XENDIT_BUSINESS_ID` | ID bisnis dari akun Xendit yang sama |
| `PAYOUT_JOB_SECRET` | Rahasia acak untuk melindungi pemanggilan tugas pencairan |
| `PAYOUT_MIN_IDR` | Ambang rupiah setelah biaya aktivasi, dari 10000 hingga 50000000. Jika kosong, hilangkan setelan ini untuk memakai 50000 |

Jalankan `supabase functions deploy` pada proyek tertaut. Konfigurasi di `supabase/config.toml` mematikan verifikasi JWT pada gateway karena checkout memvalidasi token sesi menggunakan Supabase Auth, sedangkan webhook dan tugas pencairan memeriksa rahasia masing-masing.

Atur webhook **Subscriptions/Recurring** Xendit ke `https://PROJECT_REF.supabase.co/functions/v1/xendit-webhook`. Pembayaran saat redirect browser belum dihitung. Dana hanya dicatat setelah siklus sukses diterima dengan token dan ID bisnis yang sesuai.

### Keamanan tujuan pencairan

Aktifkan pendaftaran dan verifikasi TOTP di Supabase Auth serta konfirmasi alamat email. Pada saat menyimpan tujuan, server memeriksa alamat email terkonfirmasi, level sesi AAL2, dan kode autentikator yang diverifikasi dalam lima menit terakhir. Nomor penerima hanya terlihat empat digit terakhir di dasbor.

Tujuan baru, perubahan, dan verifikasi ulang memiliki masa tunggu 24 jam. Tujuan bank lama perlu diverifikasi ulang. Perubahan ke tujuan berbeda diblokir jika pencairan masih berjalan. Pekerja memeriksa ulang tujuan dan autentikator sebelum menggunakan detail penerima. Jika faktor dihapus, pengiriman baru ditahan sampai kreator memverifikasi ulang tujuan dengan autentikator aktif. Pencairan dengan ID penyedia yang sudah tercatat tetap dapat direkonsiliasi.

Gunakan nomor HP dalam format Indonesia, misalnya `081234567890`, untuk dompet digital. Setiap transfer dompet digital dibatasi aplikasi hingga Rp2.000.000 dan diperiksa terhadap batas nominal kanal Xendit. Sisa saldo tetap dicatat untuk pencairan berikutnya jika ambang tercapai. Jika kanal atau nominal tidak didukung pada pemeriksaan pertama, dana dikembalikan ke saldo dan kreator bisa memperbarui tujuan. Jika pengiriman sebelumnya belum terkonfirmasi, dana tetap dicadangkan untuk rekonsiliasi.

Terapkan migrasi dan deploy ulang fungsi `creator-payouts` sebelum melanjutkan jadwal. Untuk pencairan lama yang masih menunggu konfirmasi, periksa Xendit berdasarkan referensi pekerjaan sebelum melepas saldo atau mengganti tujuan.

### Jadwal pencairan

Aktifkan Supabase Cron dan `pg_net`. Simpan URL lengkap fungsi `creator-payouts` di Supabase Vault dengan nama `creator_payout_job_url`. Simpan nilai yang sama dengan `PAYOUT_JOB_SECRET` sebagai `creator_payout_job_secret`. Jalankan SQL ini sekali untuk memeriksa dan mencairkan saldo setiap lima menit.

```sql
select cron.schedule(
  'northpine-creator-payouts',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets
            where name = 'creator_payout_job_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-payout-job-secret', (select decrypted_secret from vault.decrypted_secrets
                              where name = 'creator_payout_job_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
```

Pekerja mengecek status pencairan dengan API Xendit. Permintaan pengiriman ulang memakai referensi dan kunci idempotensi yang sama. Jika pengiriman belum terkonfirmasi setelah 23 jam, saldo tetap dicadangkan. Admin perlu mencari transaksi di Xendit berdasarkan UUID baris `creator_payouts.id` sebelum mengubah status atau melepas saldo. Cocokkan jumlah, tujuan, dan statusnya. Pengembalian dana pelanggan dan chargeback memerlukan rekonsiliasi operator sebelum saldo terkait dicairkan.

Sebelum memakai kunci produksi, uji satu transaksi mode tes hingga masuk ke saldo, satu perpanjangan, pembatalan, dan satu pencairan. Pastikan saldo Xendit tersedia, rekening tujuan didukung, dan status transaksi di dasbor aplikasi cocok dengan dasbor Xendit.

## Ruang mabar

Terapkan migrasi `20261127084100_multiplayer.sql` sebelum menjalankan frontend terbaru.

- Guru membuka menu **Mabar**, memilih **Buat ruang sebagai guru**, memilih game, lalu membagikan kode atau tautan undangan. Hanya host yang dapat memulai atau menutup ruang.
- Pemain masuk dengan akun NorthPineGame, memilih **Gabung sebagai pemain**, lalu memasukkan kode dan nama panggilan. Akun yang sama bisa berperan sebagai guru di satu ruang dan pemain di ruang lain.
- Ruang mendukung 2–32 peserta dan kedaluwarsa empat jam setelah dibuat. Peserta yang sudah bergabung bisa kembali lewat tautan yang sama. Peserta baru hanya bisa masuk sebelum permainan dimulai.
- Game gratis bisa langsung digunakan. Untuk game berbayar, host dan setiap pemain memerlukan akses langganan aktif masing-masing.
- Kreator mengaktifkan opsi mabar saat unggah, atau dari Dasbor Kreator untuk game yang sudah menerapkan integrasi di bawah ini. Game lama tetap menggunakan mode solo sampai opsi diaktifkan.

### Integrasi HTML5 untuk kreator

Frame game menerima pesan `northpine:connect` saat dimuat. Balas dengan `northpine:ready` setelah game memasang listener. Platform mengirim `northpine:room` dengan `playerId`, `isHost`, dan `members`. Setiap anggota memiliki `id`, `nickname`, dan `isHost` yang berlaku di ruang itu.

Untuk mengirim aksi, panggil `parent.postMessage({ type: 'northpine:send', payload }, originPlatform)`. Payload berupa data JSON hingga sekitar 1 KB. Platform meneruskan aksi sebagai `northpine:room-event` dengan `seq`, `playerId` pengirim, dan `payload`, termasuk untuk pengirim sendiri. Game yang dimuat ulang dapat menerima ulang riwayat ruang. Gunakan `seq` untuk mengurutkan atau mengabaikan duplikat jika game sudah mempunyai keadaan lokal.

```js
const originPlatform = 'https://alamat-aplikasi-anda.example';
let room;

window.addEventListener('message', ({ source, origin, data }) => {
  if (source !== window.parent || origin !== originPlatform) return;

  if (data?.type === 'northpine:connect') {
    window.parent.postMessage({ type: 'northpine:ready' }, originPlatform);
  } else if (data?.type === 'northpine:room') {
    room = data;
  } else if (data?.type === 'northpine:room-event') {
    // Terapkan aksi dari data.playerId dan data.payload sesuai aturan game.
  } else if (data?.type === 'northpine:send-result' && !data.ok) {
    // Tampilkan kegagalan pengiriman kepada pemain.
  }
});

function kirimJawaban(jawaban) {
  if (!room) return;
  window.parent.postMessage({
    type: 'northpine:send',
    payload: { jenis: 'jawaban', jawaban },
  }, originPlatform);
}
```

Platform menyinkronkan aksi dengan polling, dengan interval sekitar 750 milidetik selama permainan. Gunakan integrasi ini untuk kuis, permainan bergiliran, dan aksi berkala. Server membatasi lima aksi per detik per peserta dan 5.000 aksi per ruang. Kreator menentukan aturan permainan, pemeriksaan aksi, dan skor. Untuk aksi khusus host, bandingkan `playerId` pengirim dengan anggota yang memiliki `isHost`. Gunakan nama panggilan dan hindari memasukkan data pribadi ke dalam payload.

## Batas unggah game

Setiap game tetap berupa satu file `.html` maksimal **1 GB (1.000.000.000 byte)**. Terapkan migrasi `20261127084200_raise_game_upload_limit.sql` dan pastikan **Global file size limit** di pengaturan Storage Supabase paling sedikit 1 GB. Paket Free membatasi unggahan hingga 50 MB, sehingga batas 1 GB membutuhkan paket Pro atau lebih tinggi pada Supabase terkelola.

Unggahan besar memakai protokol TUS dengan progres. Jika koneksi terputus, pilih **Unggah game** lagi dengan file yang sama selama formulir masih terbuka. Browser pemain tetap harus mengunduh file game sebelum memuatnya.
