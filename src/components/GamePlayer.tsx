import { useState } from 'react';
import { Crown } from 'lucide-react';
import { GameFrame } from './GameFrame';
import { rupiah } from '../lib/money';
import type { Game } from '../lib/types';

export function GamePlayer({ game, onBack, onSubscribe }: { game: Game; onBack: () => void; onSubscribe: () => void }) {
  const [confirmClose, setConfirmClose] = useState(false);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <button
        onClick={() => setConfirmClose(true)}
        className="mb-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 transition hover:bg-slate-50"
      >
        ← Kembali ke galeri
      </button>

      <GameFrame game={game} />

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h1 className="text-2xl font-bold text-slate-900">{game.title}</h1>
        <p className="mt-1 text-sm text-slate-500">
          oleh {game.creator} · {game.subject} · {game.grade_level}
          {game.language ? ` · ${game.language === 'Both' ? 'Indonesia / English' : game.language}` : ''}
        </p>
        {game.description && (
          <p className="mt-4 leading-relaxed text-slate-700">{game.description}</p>
        )}
        <p className="mt-4 text-sm text-slate-500">{game.plays} kali dimainkan</p>

        {game.price_idr !== null && game.price_idr > 0 && <div className="mt-5 flex flex-col gap-3 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 p-5 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Crown className="h-4 w-4 text-amber-500" />
              Langganan khusus game ini
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Bermain tanpa batas di game ini seharga {rupiah(game.price_idr)} per bulan.
            </p>
          </div>
          <button onClick={onSubscribe} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Kelola langganan</button>
        </div>}
      </div>

      {confirmClose && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Tutup game?</h2>
            <p className="mt-2 text-sm text-slate-600">
              Progres di dalam game mungkin tidak tersimpan.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setConfirmClose(false)}
                className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Lanjut main
              </button>
              <button
                onClick={onBack}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
