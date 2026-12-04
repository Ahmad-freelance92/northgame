import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { GameFrame } from './GameFrame';
import { AccountForm } from './AccountForm';
import { supabase } from '../lib/supabase';
import type { Game } from '../lib/types';

interface Member { id: string; nickname: string; isHost: boolean }
interface RoomEvent { seq: number; playerId: string; payload: unknown }
interface RoomState {
  gameId: string;
  status: 'waiting' | 'playing' | 'closed';
  isHost: boolean;
  me: string;
  members: Member[];
  events: RoomEvent[];
}

const roomErrors: Record<string, string> = {
  ROOM_MISSING: 'Kode ruang tidak ditemukan, sudah ditutup, atau kedaluwarsa.',
  ROOM_ACCESS: 'Game harus mendukung mabar dan setiap peserta perlu akses ke game tersebut.',
  ROOM_NEEDS_PLAYERS: 'Minimal dua peserta diperlukan untuk mulai.',
  ROOM_ALREADY_OPEN: 'Anda masih memiliki ruang aktif untuk game lain. Tutup ruang itu terlebih dahulu.',
  ROOM_STARTED: 'Permainan sudah dimulai. Peserta baru tidak bisa masuk.',
  ROOM_FULL: 'Ruang sudah penuh (32 peserta).',
};

export function MultiplayerRoom({ initialCode, initialGame, games, signedIn, authReady, onCodeChange, onExit }: {
  initialCode: string;
  initialGame: string;
  games: Game[];
  signedIn: boolean;
  authReady: boolean;
  onCodeChange: (code: string) => void;
  onExit: () => void;
}) {
  const [code, setCode] = useState(initialCode);
  const [activeCode, setActiveCode] = useState(initialCode);
  const [gameId, setGameId] = useState(initialGame);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [mode, setMode] = useState<'join' | 'host'>(initialGame ? 'host' : 'join');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [connectionLost, setConnectionLost] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const cursor = useRef(0);
  const game = games.find((item) => item.id === room?.gameId);

  useEffect(() => {
    if (!activeCode || !signedIn) return;
    let stopped = false;
    let timer: number;
    cursor.current = 0;

    async function poll() {
      const { data, error } = await supabase.rpc('read_game_room', { p_code: activeCode, p_after: cursor.current });
      if (stopped) return;
      if (error) {
        setConnectionLost(true);
      } else if (data) {
        const next = data as RoomState;
        if (next.events.length) cursor.current = next.events[next.events.length - 1].seq;
        setRoom((previous) => ({
          ...next, events: previous ? [...previous.events, ...next.events] : next.events,
        }));
        setConnectionLost(false);
        if (next.status === 'closed') return;
      } else {
        setRoom(null);
        setConnectionLost(false);
        setActiveCode('');
        setNotice('Masukkan nama panggilan untuk bergabung, atau periksa kembali kode dan akses game.');
        return;
      }
      timer = window.setTimeout(() => void poll(), roomPollDelay(data?.status));
    }

    void poll();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [activeCode, signedIn]);

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nickname = String(new FormData(event.currentTarget).get('nickname')).trim();
    setBusy(true);
    setError('');
    setNotice('');
    const { data, error } = mode === 'host'
      ? await supabase.rpc('create_game_room', { p_game: gameId, p_nickname: nickname })
      : await supabase.rpc('join_game_room', { p_code: code, p_nickname: nickname });
    if (error) {
      setError(roomErrors[error.message] ?? 'Ruang tidak dapat dibuka. Periksa data dan coba lagi.');
    } else {
      setCode(data);
      setActiveCode(data);
      setRoom(null);
      onCodeChange(data);
    }
    setBusy(false);
  }

  async function control(action: 'start' | 'close') {
    setBusy(true);
    setError('');
    const { error } = await supabase.rpc('control_game_room', { p_code: activeCode, p_action: action });
    if (error) setError(roomErrors[error.message] ?? 'Perubahan ruang gagal.');
    setConfirmClose(false);
    setBusy(false);
  }

  async function copyInvite() {
    const url = new URL(window.location.href);
    url.searchParams.set('mabar', activeCode);
    try {
      await navigator.clipboard.writeText(url.href);
      setNotice('Tautan undangan disalin.');
    } catch {
      setNotice(`Bagikan kode ruang ${activeCode} kepada peserta.`);
    }
  }

  function resetRoom() {
    setRoom(null);
    setActiveCode('');
    setConfirmClose(false);
    setMode('join');
    setCode('');
    onCodeChange('');
  }

  const send = useCallback(async (payload: unknown) => {
    const { error } = await supabase.rpc('send_game_room_event', { p_code: activeCode, p_payload: payload });
    return !error;
  }, [activeCode]);

  const inputClass = 'mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2';
  const primaryClass = 'rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <button onClick={onExit} className="mb-4 text-sm font-semibold text-emerald-800">← Kembali ke galeri</button>
      <h1 className="text-3xl font-bold tracking-tight">Ruang Mabar</h1>
      {!authReady ? <p role="status" className="mt-4">Memuat akun…</p> : !signedIn ? (
        <div className="mt-5"><AccountForm /></div>
      ) : !room ? (
        <section className="mt-5 max-w-lg rounded-2xl bg-white p-5 ring-1 ring-slate-200">
          {activeCode ? <p role="status">Membuka ruang {activeCode}…</p> : (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                <button onClick={() => { setMode('join'); setError(''); }} aria-pressed={mode === 'join'} className={mode === 'join' ? primaryClass : 'rounded-xl border px-4 py-2 text-sm font-semibold'}>Gabung sebagai pemain</button>
                <button onClick={() => { setMode('host'); setError(''); }} aria-pressed={mode === 'host'} className={mode === 'host' ? primaryClass : 'rounded-xl border px-4 py-2 text-sm font-semibold'}>Buat ruang sebagai guru</button>
              </div>
              <form onSubmit={(event) => void enter(event)} className="space-y-4">
                {mode === 'join' ? (
                  <label className="block text-sm font-medium">Kode undangan
                    <input required minLength={10} maxLength={10} pattern="[A-Fa-f0-9]{10}" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} className={inputClass} />
                  </label>
                ) : (
                  <label className="block text-sm font-medium">Game mabar
                    <select required value={gameId} onChange={(event) => setGameId(event.target.value)} className={inputClass}>
                      <option value="">Pilih game</option>
                      {games.filter((item) => item.multiplayer).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                    </select>
                    {!games.some((item) => item.multiplayer) && <span className="mt-2 block text-slate-600">Belum ada game yang diaktifkan untuk mabar.</span>}
                  </label>
                )}
                <label className="block text-sm font-medium">Nama panggilan
                  <input required name="nickname" maxLength={24} className={inputClass} />
                </label>
                <button className={primaryClass} disabled={busy}>{mode === 'host' ? 'Buat ruang' : 'Gabung ruang'}</button>
              </form>
            </>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        </section>
      ) : (
        <section className="mt-5 space-y-5">
          <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">{game?.title ?? 'Game mabar'}</h2>
                <p className="mt-1 text-sm text-slate-600">Kode ruang <strong className="font-mono">{activeCode}</strong> · {room.members.length}/32 peserta</p>
              </div>
              {room.status === 'waiting' && <button onClick={() => void copyInvite()} className="rounded-lg border px-3 py-2 text-sm font-semibold">Salin undangan</button>}
            </div>
            {room.status === 'closed' ? <div className="mt-4">
              <p role="status">Ruang sudah ditutup.</p>
              <button onClick={resetRoom} className="mt-2 text-sm font-semibold text-emerald-800">Buka ruang lain</button>
            </div> : (
              <>
                <ul className="mt-4 flex flex-wrap gap-2" aria-label="Peserta ruang">
                  {room.members.map((member) => <li key={member.id} className="rounded-full bg-slate-100 px-3 py-1 text-sm">{member.nickname}{member.isHost ? ' (Host)' : ''}{member.id === room.me ? ' (Anda)' : ''}</li>)}
                </ul>
                {room.status === 'waiting' && !room.isHost && <p className="mt-4 text-sm">Menunggu guru memulai permainan.</p>}
                {room.isHost && (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {room.status === 'waiting' && <button onClick={() => void control('start')} disabled={busy || room.members.length < 2} className={primaryClass}>Mulai mabar</button>}
                    <button onClick={() => confirmClose ? void control('close') : setConfirmClose(true)} disabled={busy} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700">{confirmClose ? 'Ya, tutup untuk semua' : 'Tutup ruang'}</button>
                    {confirmClose && <button onClick={() => setConfirmClose(false)} disabled={busy} className="text-sm">Batal</button>}
                  </div>
                )}
              </>
            )}
            {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
          </div>
          {room.status === 'playing' && game && (
            <GameFrame key={activeCode} game={game} multiplayer={{ playerId: room.me, isHost: room.isHost, members: room.members, events: room.events, send }} />
          )}
        </section>
      )}
      {connectionLost && <p role="status" className="mt-3 text-sm text-amber-800">Sambungan ruang terputus. Sedang mencoba lagi…</p>}
      {notice && <p role="status" className="mt-3 text-sm text-slate-700">{notice}</p>}
    </main>
  );
}

function roomPollDelay(status: unknown) {
  return status === 'playing' ? 750 : 2500;
}
