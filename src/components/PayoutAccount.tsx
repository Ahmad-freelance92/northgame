import { useState, type FormEvent } from 'react';
import { Landmark } from 'lucide-react';
import { rupiah } from '../lib/money';
import { supabase } from '../lib/supabase';

export interface Wallet {
  balance: number;
  bank_code: string | null;
  last_digits: string | null;
  activation_paid: boolean;
  available_at: string | null;
  requires_verification: boolean;
  payout_history: { id: string; amount: number; status: string; created_at: string }[];
}

const banks = { '014': 'BCA', '009': 'BNI', '002': 'BRI', '008': 'Mandiri', '022': 'CIMB Niaga', '451': 'BSI' };
const wallets = { DANA: 'DANA', OVO: 'OVO', GOPAY: 'GoPay', SHOPEEPAY: 'ShopeePay' };
const channels: Record<string, string> = { ...banks, ...wallets };
const statuses: Record<string, string> = {
  queued: 'Menunggu pengiriman', submitted: 'Dalam proses', paid: 'Berhasil', failed: 'Gagal', reversed: 'Dana dikembalikan',
};
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

export function PayoutAccount({ wallet, onSaved }: { wallet: Wallet; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [channel, setChannel] = useState(wallet.bank_code ?? '');
  const [factor, setFactor] = useState<{ id: string; qrCode?: string } | null>(null);
  const isWallet = Object.prototype.hasOwnProperty.call(wallets, channel);
  const coolingDown = wallet.available_at && Date.parse(wallet.available_at) > Date.now();

  async function edit() {
    setError('');
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      const existing = data.totp[0];
      if (existing) setFactor({ id: existing.id });
      setChannel(wallet.bank_code ?? '');
      setEditing(true);
    } catch {
      setError('Status autentikasi dua faktor gagal diperiksa.');
    } finally {
      setBusy(false);
    }
  }

  async function enroll() {
    setError('');
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (error) throw error;
      setFactor({ id: data.id, qrCode: data.totp.qr_code });
    } catch {
      setError('Autentikator gagal disiapkan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function cancelEdit() {
    setBusy(true);
    setError('');
    try {
      if (factor?.qrCode) {
        const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
        if (error) throw error;
      }
      setEditing(false);
      setFactor(null);
    } catch {
      setError('Pendaftaran autentikator belum dapat dibatalkan.');
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!factor || busy) return;
    setError('');
    setBusy(true);
    const fields = new FormData(event.currentTarget);
    try {
      const verification = await supabase.auth.mfa.challengeAndVerify({
        factorId: factor.id, code: String(fields.get('otp')),
      });
      if (verification.error) {
        setError('Kode autentikator tidak valid atau kedaluwarsa. Coba kode terbaru.');
        return;
      }
      setFactor({ id: factor.id });
      const { error } = await supabase.rpc('save_creator_payout_account', {
        p_bank_code: channel,
        p_account_holder: fields.get('holder'),
        p_account_number: fields.get('number'),
        p_accept_fee: wallet.activation_paid || fields.get('acceptFee') === 'on',
      });
      if (error) {
        setError(error.message === 'Payout in progress'
          ? 'Tujuan baru bisa disimpan setelah status pencairan yang sedang berjalan dikonfirmasi.'
          : 'Tujuan gagal disimpan. Periksa nomor, nama pemilik, dan status verifikasi email.');
        return;
      }
      setEditing(false);
      setFactor(null);
      onSaved();
    } catch {
      setError('Tujuan pencairan gagal disimpan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold"><Landmark className="h-5 w-5 text-emerald-700" /> Tujuan pencairan</h2>
          <p className="mt-2 text-sm text-slate-600">
            {wallet.bank_code ? `${channels[wallet.bank_code]} •••• ${wallet.last_digits}` : 'Tambahkan rekening bank atau dompet digital atas nama Anda.'}
          </p>
        </div>
        {!editing && <button onClick={() => void edit()} disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">
          {wallet.requires_verification ? 'Verifikasi ulang tujuan' : wallet.bank_code ? 'Ubah tujuan' : 'Tambah tujuan'}
        </button>}
      </div>
      <p className="mt-3 text-sm text-slate-600">
        {wallet.activation_paid ? 'Biaya aktivasi Rp10.000 sudah dipotong.' : 'Biaya aktivasi Rp10.000 dipotong sekali saat saldo mencukupi.'}
        {' '}Pencairan berjalan otomatis saat saldo mencapai ambang dan tujuan aktif.
      </p>
      {wallet.requires_verification && <p className="mt-2 text-sm font-medium text-amber-800">Verifikasi ulang tujuan untuk melanjutkan pencairan otomatis.</p>}
      {!wallet.requires_verification && coolingDown && wallet.available_at && <p className="mt-2 text-sm font-medium text-amber-800">Tujuan aktif mulai {dateTime.format(new Date(wallet.available_at))} WIB.</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {editing && !factor && <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="w-full text-sm text-slate-600">Siapkan aplikasi autentikator untuk mengamankan tujuan pencairan.</p>
        <button onClick={() => void enroll()} disabled={busy} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Siapkan autentikator</button>
        <button onClick={() => void cancelEdit()} disabled={busy} className="text-sm font-semibold">Batal</button>
      </div>}
      {editing && factor && (
        <form onSubmit={save} className="mt-5 grid gap-4 sm:grid-cols-3">
          {factor.qrCode && <div className="sm:col-span-3">
            <p className="text-sm text-slate-600">Pindai kode QR dengan aplikasi autentikator, lalu masukkan kode enam digit. Simpan akses ke aplikasi autentikator Anda.</p>
            <img src={factor.qrCode} alt="Kode QR untuk menyiapkan autentikator" className="mt-2 h-40 w-40" />
          </div>}
          <label className="text-sm font-medium">
            Bank atau dompet digital
            <select name="channel" value={channel} onChange={(event) => setChannel(event.target.value)} required className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2">
              <option value="" disabled>Pilih tujuan</option>
              <optgroup label="Rekening bank">
                {Object.entries(banks).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </optgroup>
              <optgroup label="Dompet digital">
                {Object.entries(wallets).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </optgroup>
            </select>
          </label>
          <label className="text-sm font-medium">
            Nama pemilik sesuai akun
            <input name="holder" required minLength={2} maxLength={120} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            {isWallet ? 'Nomor HP terdaftar' : 'Nomor rekening'}
            <input key={isWallet ? 'wallet' : 'bank'} name="number" type={isWallet ? 'tel' : 'text'} inputMode="numeric" pattern={isWallet ? '08[1-9][0-9]{7,10}' : '[0-9]{5,25}'} placeholder={isWallet ? '08…' : undefined} required className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Kode autentikator
            <input name="otp" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <p className="self-end text-sm text-slate-600 sm:col-span-2">Tujuan baru atau yang diverifikasi ulang aktif setelah 24 jam.</p>
          {!wallet.activation_paid && <label className="flex items-center gap-2 text-sm sm:col-span-3">
            <input name="acceptFee" type="checkbox" required /> Saya menyetujui potongan biaya aktivasi satu kali sebesar Rp10.000.
          </label>}
          <div className="flex gap-4 sm:col-span-3">
            <button type="submit" disabled={busy} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Verifikasi dan simpan</button>
            <button type="button" disabled={busy} onClick={() => void cancelEdit()} className="text-sm font-semibold">Batal</button>
          </div>
        </form>
      )}
      {wallet.payout_history.length > 0 && (
        <div className="mt-6 border-t border-slate-200 pt-5">
          <h3 className="font-semibold">Riwayat pencairan</h3>
          <ul className="mt-2 divide-y divide-slate-100">
            {wallet.payout_history.map((payout) => <li key={payout.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span>{date.format(new Date(payout.created_at))}</span>
              <span>{statuses[payout.status] ?? payout.status}</span>
              <strong>{rupiah(payout.amount)}</strong>
            </li>)}
          </ul>
          {['failed', 'reversed'].includes(wallet.payout_history[0].status) && <p className="mt-2 text-sm text-amber-800">Periksa lalu simpan ulang tujuan untuk mencoba kembali.</p>}
        </div>
      )}
    </section>
  );
}
