import { Gamepad2, GraduationCap, Play } from 'lucide-react';
import { rupiah } from '../lib/money';
import type { Game } from '../lib/types';

export function GameCard({ game, onPlay, onSubscribe, onMabar }: { game: Game; onPlay: (g: Game) => void; onSubscribe: (g: Game) => void; onMabar: (g: Game) => void }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
    <button
      onClick={() => onPlay(game)}
      className="group flex flex-col overflow-hidden flex-1 text-left"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-gradient-to-br from-emerald-500 to-teal-700">
        {game.thumbnail_url ? (
          <img
            src={game.thumbnail_url}
            alt={game.title}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Gamepad2 className="h-12 w-12 text-white/70" />
          </div>
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-slate-900/0 opacity-0 transition group-hover:bg-slate-900/30 group-hover:opacity-100">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-lg">
            <Play className="ml-0.5 h-5 w-5 text-emerald-600" />
          </span>
        </span>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-semibold text-slate-900">{game.title}</h3>
        <p className="mt-0.5 text-sm text-slate-500">oleh {game.creator}</p>
        {game.description && (
          <p className="mt-2 line-clamp-2 text-sm text-slate-600">{game.description}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
            <GraduationCap className="h-3 w-3" />
            {game.subject}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
            {game.grade_level}
          </span>
          {game.language && (
            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 ring-1 ring-sky-200">
              {game.language === 'Both' ? 'ID / EN' : game.language}
            </span>
          )}
          <span className="ml-auto text-xs text-slate-400">{game.plays}x dimainkan</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-sm font-semibold text-slate-900">
            {game.price_idr === null ? 'Harga belum tersedia' : game.price_idr === 0 ? 'Gratis' : `${rupiah(game.price_idr)} / bulan`}
          </span>
        </div>
      </div>
    </button>
    {Number(game.price_idr) > 0 && (
      <button onClick={() => onSubscribe(game)} className="mx-4 mb-4 rounded-lg border border-emerald-200 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">
        Langganan
      </button>
    )}
    {game.multiplayer && (
      <button onClick={() => onMabar(game)} className="mx-4 mb-4 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
        Buat ruang mabar
      </button>
    )}
    </article>
  );
}
