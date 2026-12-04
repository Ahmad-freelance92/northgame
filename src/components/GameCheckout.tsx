import { useEffect, useState, type FormEvent } from 'react';
import { AccountForm } from './AccountForm';
import { supabase } from '../lib/supabase';
import { rupiah } from '../lib/money';
import type { Game } from '../lib/types';

async function checkout(gameId: string, action: string, name?: string) {
  const { data, error } = await supabase.functions.invoke('checkout', { body: { gameId, action, name } });
  if (error) {
    const response = 'context' in error ? error.context : undefined;
    const details = response instanceof Response ? await response.json().catch(() => null) : null;
    throw new Error(details?.message ?? 'Layanan pembayaran gagal dihubungi.');
  }
  return data as { status?: string; url?: string };
}

export function GameCheckout({ game, signedIn, onBack }: { game: Game; signedIn: boolean; onBack: () => void }) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmCancellation, setConfirmCancellation] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    checkout(game.id, 'status').then(
      (result) => { if (current) setStatus(result.status ?? 'none'); },
      (err: Error) => { if (current) setError(err.message); },
    );
    return () => { current = false; };
  }, [game.id, signedIn]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await checkout(game.id, 'start', String(form.get('customerName')));
      if (!result.url || new URL(result.url).protocol !== 'https:') throw new Error('Tautan checkout tidak valid.');
      window.location.assign(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout gagal dibuka.');
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError('');
    try {
      await checkout(game.id, 'cancel');
      setStatus('closed');
      setConfirmCancellation(false);
      setNotice('Perpanjangan dihentikan. Anda masih bisa bermain sampai periode yang sudah dibayar berakhir.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Langganan gagal dibatalkan.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6">
      <button onClick={onBack} className="mb-4 text-sm font-semibold text-emerald-700">← Kembali ke galeri</button>
      <section className="mb-5 rounded-3xl bg-slate-900 p-7 text-white">
        <h1 className="text-2xl font-bold">{game.title}</h1>
        <p className="mt-2 text-emerald-300">{game.price_idr ? `${rupiah(game.price_idr)} per bulan` : 'Harga langganan belum tersedia'}</p>
      </section>
      {!signedIn ? <AccountForm /> : (
        <section className="rounded-3xl bg-white p-7 ring-1 ring-slate-200">
          {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
          {status === 'active' ? (
            <>
              <h2 className="text-lg font-semibold">Langganan aktif</h2>
              <p className="mt-2 text-sm text-slate-600">Akses bermain diperbarui setelah pembayaran dikonfirmasi oleh Xendit.</p>
              {confirmCancellation ? (
                <div className="mt-4 flex flex-wrap gap-3">
                  <button onClick={() => void cancel()} disabled={busy} className="rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white">Hentikan perpanjangan</button>
                  <button onClick={() => setConfirmCancellation(false)} disabled={busy} className="text-sm font-semibold">Kembali</button>
                </div>
              ) : <button onClick={() => setConfirmCancellation(true)} className="mt-4 text-sm font-semibold text-red-700">Batalkan perpanjangan</button>}
            </>
          ) : status && !!game.price_idr && (
            <form onSubmit={submit} className="space-y-4">
              <h2 className="text-lg font-semibold">Checkout Xendit</h2>
              <p className="text-sm text-slate-600">Langganan diperpanjang setiap bulan. Anda dapat menghentikan perpanjangan dari halaman ini.</p>
              {(status === 'pending' || status === 'creating') && <p className="text-sm font-medium text-amber-800">Pembayaran masih menunggu konfirmasi. Muat ulang halaman jika Anda sudah membayar.</p>}
              <label className="block text-sm font-medium">
                Nama pelanggan
                <input name="customerName" autoComplete="name" required minLength={2} maxLength={70} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <button type="submit" disabled={busy} className="rounded-xl bg-emerald-700 px-5 py-2.5 font-semibold text-white disabled:opacity-60">
                {busy ? 'Membuka checkout…' : status === 'pending' ? 'Lanjutkan pembayaran' : 'Lanjut ke Xendit'}
              </button>
            </form>
          )}
          {!status && !error && <p role="status" className="text-sm text-slate-600">Memuat status langganan…</p>}
        </section>
      )}
    </main>
  );
}
