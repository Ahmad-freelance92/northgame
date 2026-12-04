import { Check, Crown, Gamepad2 } from 'lucide-react';

export function PricingPlans({ onBrowseGames }: { onBrowseGames: () => void }) {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Langganan Per Game
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-slate-600">
          Tidak ada paket all-in-one. Anda hanya berlangganan game yang benar-benar Anda
          mainkan — masing-masing dengan harga yang ditentukan kreatornya.
        </p>
        <p className="mx-auto mt-3 flex items-center justify-center gap-1.5 text-sm font-medium text-emerald-700">
          <Gamepad2 className="h-4 w-4" />
          Pembayaran langganan melalui Xendit dalam rupiah
        </p>
      </div>

      <div className="mx-auto mt-10 max-w-2xl">
        {/* Free trial card */}
        <div className="rounded-3xl bg-white p-7 shadow-sm ring-1 ring-slate-200">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Gamepad2 className="h-5 w-5" />
            </span>
            <h2 className="text-lg font-semibold">Semua game — uji coba gratis</h2>
          </div>
          <div className="mt-5 flex items-baseline gap-1.5">
            <span className="text-3xl font-bold tracking-tight">$0</span>
            <span className="text-slate-500">3x bermain / hari, untuk semua game</span>
          </div>
          <ul className="mt-6 space-y-3">
            {[
              'Bermain 3x setiap hari di game mana pun',
              'Tanpa registrasi, langsung main',
            ].map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-sm">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span className="text-slate-700">{f}</span>
              </li>
            ))}
          </ul>
          <button
            onClick={onBrowseGames}
            className="mt-7 w-full rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
          >
            Jelajahi Galeri
          </button>
        </div>

        {/* Per-game subscription card */}
        <div className="relative mt-6 flex flex-col rounded-3xl bg-slate-900 p-7 text-white shadow-xl ring-1 ring-slate-900">
          <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-white">
            Tanpa Batas
          </span>
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
              <Crown className="h-5 w-5" />
            </span>
            <h2 className="text-lg font-semibold">Langganan game pilihan Anda</h2>
          </div>
          <div className="mt-5 flex items-baseline gap-1.5">
            <span className="text-3xl font-bold tracking-tight">Mulai Rp10.000</span>
            <span className="text-slate-400">/ bulan / game</span>
          </div>
          <p className="mt-2 text-sm text-slate-400">
            Harga pasti ditetapkan sendiri oleh kreator di halaman masing-masing game.
          </p>
          <ul className="mt-6 flex-1 space-y-3">
            {[
              'Bermain tanpa batas di game yang Anda langgani',
              'Bayar hanya untuk game yang Anda suka',
              'Langsung mendukung kreator game tersebut',
            ].map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-sm">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span className="text-slate-200">{f}</span>
              </li>
            ))}
          </ul>
          <button
            onClick={onBrowseGames}
            className="mt-7 w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-600"
          >
            Lihat harga game di galeri
          </button>
        </div>
      </div>

      <p className="mt-8 flex items-center justify-center gap-2 text-center text-sm text-slate-500">
        Masuk untuk membuka checkout atau mengelola langganan dari kartu game.
      </p>
    </main>
  );
}
