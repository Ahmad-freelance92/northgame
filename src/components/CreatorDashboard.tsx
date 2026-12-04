import { useEffect, useState, type FormEvent } from 'react';
import { Upload, Wallet as WalletIcon, Receipt, Percent } from 'lucide-react';
import { rupiah } from '../lib/money';
import { PayoutAccount, type Wallet } from './PayoutAccount';
import type { Game } from '../lib/types';
import { supabase } from '../lib/supabase';

interface RevenueRow {
  game_id: string;
  title: string;
  active_subscribers: number;
  gross_idr: number;
  creator_idr: number;
  platform_idr: number;
  price_idr: number | null;
  editable: boolean;
}

const usd = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'USD', currencyDisplay: 'code' });


export function CreatorDashboard({ email, onUpload, onGamesChange, games }: {
  email: string; onUpload: () => void; onGamesChange: () => void; games: Game[];
}) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [legacy, setLegacy] = useState(0);
  const [priceError, setPriceError] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);
  const [rows, setRows] = useState<RevenueRow[] | null>(null);
  const [error, setError] = useState('');
  const [request, setRequest] = useState(0);

  useEffect(() => {
    let current = true;

    async function load() {
      try {
        const [revenue, funds, oldRevenue] = await Promise.all([
          supabase.rpc('creator_idr_revenue'),
          supabase.rpc('creator_wallet').single(),
          supabase.rpc('creator_revenue'),
        ]);
        if (revenue.error || funds.error || oldRevenue.error) throw new Error('Dashboard request failed');
        if (current) {
          setRows(revenue.data as RevenueRow[]);
          setWallet(funds.data as Wallet);
          setLegacy(oldRevenue.data.reduce((sum: number, row: { creator_cents: number }) => sum + Number(row.creator_cents), 0));
        }
      } catch {
        if (current) setError('Pendapatan gagal dimuat. Coba muat ulang dasbor.');
      }
    }

    void load();
    return () => { current = false; };
  }, [request]);

  const totals = rows?.reduce((total, row) => ({
    creator: total.creator + Number(row.creator_idr),
    gross: total.gross + Number(row.gross_idr),
    platform: total.platform + Number(row.platform_idr),
  }), { creator: 0, gross: 0, platform: 0 });

  function refresh() {
    setError('');
    setRequest((previous) => previous + 1);
  }

  async function savePrice(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const price = Number(new FormData(event.currentTarget).get('price'));
    if (!Number.isInteger(price) || (price !== 0 && (price < 10000 || price > 100000000))) {
      setPriceError('Isi 0 untuk game gratis atau harga antara Rp10.000 dan Rp100.000.000.');
      return;
    }
    setPriceError('');
    setSavingPrice(true);
    try {
      const { error } = await supabase.rpc('set_game_price_idr', { p_game: id, p_price: price });
      if (error) throw error;
      refresh();
      onGamesChange();
    } catch {
      setPriceError('Harga gagal disimpan. Coba lagi.');
    } finally {
      setSavingPrice(false);
    }
  }

  async function changeMultiplayer(game: Game) {
    setPriceError('');
    setSavingPrice(true);
    try {
      const { error } = await supabase.rpc('set_game_multiplayer', { p_game: game.id, p_enabled: !game.multiplayer });
      if (error) throw error;
      onGamesChange();
    } catch {
      setPriceError('Pengaturan mabar gagal disimpan.');
    } finally {
      setSavingPrice(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dasbor Kreator</h1>
          <p className="mt-2 text-sm text-slate-600">{email}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={refresh} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">Muat ulang</button>
          <button onClick={onUpload} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
            <Upload className="h-4 w-4" /> Unggah game
          </button>
        </div>
      </div>

      {error ? <p role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-red-700">{error}</p> :
        !rows || !totals || !wallet ? <p role="status" className="mt-6 text-slate-600">Memuat pendapatan…</p> : (
          <>
            <dl className="mt-7 grid gap-4 sm:grid-cols-3">
              {[
                { label: 'Saldo tersedia', amount: Number(wallet.balance), icon: WalletIcon, style: 'bg-emerald-900 text-white' },
                { label: 'Pendapatan kreator', amount: totals.creator, icon: Receipt, style: 'bg-white ring-1 ring-slate-200' },
                { label: 'Komisi platform (20%)', amount: totals.platform, icon: Percent, style: 'bg-white ring-1 ring-slate-200' },
              ].map(({ label, amount, icon: Icon, style }) => (
                <div key={label} className={`rounded-2xl p-5 ${style}`}>
                  <dt className="flex items-center gap-2 text-sm font-medium"><Icon className="h-4 w-4" />{label}</dt>
                  <dd className="mt-3 text-2xl font-bold tabular-nums">{rupiah(amount)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-slate-600">Pembayaran langganan terverifikasi berjumlah {rupiah(totals.gross)}. Saldo tersedia sudah memperhitungkan biaya aktivasi serta pencairan berjalan dan selesai.</p>
            {legacy > 0 && <p className="mt-3 text-sm text-slate-600">Pendapatan lama dalam {usd.format(legacy / 100)} tercatat terpisah dari pencairan rupiah.</p>}
            <PayoutAccount wallet={wallet} onSaved={refresh} />
            {priceError && <p role="alert" className="mt-5 text-sm text-red-700">{priceError}</p>}
            <section className="mt-8 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
              <h2 className="p-5 text-lg font-bold">Pendapatan per game</h2>
              {rows.length === 0 ? <p className="border-t border-slate-200 p-5 text-sm text-slate-600">Belum ada game yang terhubung dengan akun ini.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full whitespace-nowrap text-left text-sm">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th scope="col" className="px-5 py-3">Game</th>
                        <th scope="col" className="px-5 py-3">Harga untuk pelanggan baru</th>
                        <th scope="col" className="px-5 py-3">Mabar</th>
                        <th scope="col" className="px-5 py-3 text-right">Pelanggan aktif</th>
                        <th scope="col" className="px-5 py-3 text-right">Pembayaran</th>
                        <th scope="col" className="px-5 py-3 text-right">Komisi</th>
                        <th scope="col" className="px-5 py-3 text-right">Bagian kreator</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((row) => {
                        const game = games.find((entry) => entry.id === row.game_id);
                        return (
                        <tr key={row.game_id}>
                          <th scope="row" className="px-5 py-3 font-semibold">{row.title}</th>
                          <td className="px-5 py-3">
                            {row.editable ? <form onSubmit={(event) => void savePrice(event, row.game_id)} className="flex items-center gap-2">
                              <input key={row.price_idr} name="price" type="number" min={0} max={100000000} step={1} required defaultValue={row.price_idr ?? ''} placeholder="Harga dalam Rp" aria-label={`Harga IDR ${row.title}`} className="w-32 rounded-lg border border-slate-300 px-2 py-1" />
                              <button type="submit" disabled={savingPrice} className="text-sm font-semibold text-emerald-700">Simpan</button>
                            </form> : '—'}
                          </td>
                          <td className="px-5 py-3">
                            {row.editable && game ? <button disabled={savingPrice} aria-pressed={game.multiplayer}
                              onClick={() => void changeMultiplayer(game)} className="text-sm font-semibold text-emerald-700">
                              {game.multiplayer ? 'Nonaktifkan' : 'Aktifkan'}
                            </button> : '—'}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">{row.active_subscribers}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{rupiah(row.gross_idr)}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{rupiah(row.platform_idr)}</td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums text-emerald-800">{rupiah(row.creator_idr)}</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
    </main>
  );
}
