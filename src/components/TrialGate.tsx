import { Lock, Crown } from 'lucide-react';
import { TRIAL_LIMIT, getTrial } from '../lib/trial';

export function TrialGate({
  onPlayFree,
  onViewPlans,
  onSignIn,
}: {
  onPlayFree: () => void;
  onViewPlans: () => void;
  onSignIn?: () => void;
}) {
  const trial = getTrial();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 ring-1 ring-amber-200">
          <Lock className="h-6 w-6 text-amber-600" />
        </span>
        <h2 className="mt-5 text-xl font-bold text-slate-900">Kuota uji coba habis</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Anda sudah bermain {trial.plays}x hari ini (batas gratis {TRIAL_LIMIT}x per hari).
          Aktifkan langganan game untuk bermain tanpa batas, atau kembali besok.
        </p>

        <div className="mt-7 flex flex-col gap-3">
          <button
            onClick={onViewPlans}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            <Crown className="h-4 w-4 text-amber-400" />
            Lihat Info Langganan
          </button>
          {onSignIn && (
            <button onClick={onSignIn} className="w-full rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold text-emerald-700">
              Masuk dengan akun pelanggan
            </button>
          )}
          <button
            onClick={onPlayFree}
            className="w-full rounded-xl px-5 py-3 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
          >
            Kembali ke galeri
          </button>
        </div>
      </div>
    </div>
  );
}
