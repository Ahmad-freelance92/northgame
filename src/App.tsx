import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LayoutDashboard, Search, Gamepad2, Upload, Users, Crown, Sparkles, Globe, Languages } from 'lucide-react';
import { GameCard } from './components/GameCard';
import { GamePlayer } from './components/GamePlayer';
import { UploadForm } from './components/UploadForm';
import { TrialGate } from './components/TrialGate';
import { PricingPlans } from './components/PricingPlans';
import { fetchGames } from './lib/queries';
import { consumePlay, getTrial } from './lib/trial';
import type { Game } from './lib/types';

import { supabase } from './lib/supabase';
import { AccountForm } from './components/AccountForm';
import { MultiplayerRoom } from './components/MultiplayerRoom';
import { GameCheckout } from './components/GameCheckout';
import { CreatorDashboard } from './components/CreatorDashboard';

type View = 'gallery' | 'upload' | 'play' | 'plans' | 'creator' | 'checkout' | 'mabar';

export default function App() {
  const [checkoutId, setCheckoutId] = useState(() => new URLSearchParams(window.location.search).get('langganan'));
  const [roomCode, setRoomCode] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('mabar')?.toUpperCase() ?? '';
    return /^[A-F0-9]{10}$/.test(code) ? code : '';
  });
  const [roomGame, setRoomGame] = useState('');
  const [view, setView] = useState<View>(() => roomCode ? 'mabar' : checkoutId ? 'checkout' : 'gallery');
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [playPending, setPlayPending] = useState(false);
  const [playError, setPlayError] = useState('');
  const [signOutError, setSignOutError] = useState('');
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('Semua');
  const [languageFilter, setLanguageFilter] = useState('Semua');
  const [activeGame, setActiveGame] = useState<Game | null>(null);
  const [showTrialGate, setShowTrialGate] = useState(false);
  const [trialPlays, setTrialPlays] = useState(() => getTrial().plays);

  async function load() {
    try {
      setLoadError(null);
      const data = await fetchGames();
      setGames(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal memuat galeri.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const subjects = useMemo(() => {
    const set = new Set(games.map((g) => g.subject));
    return ['Semua', ...Array.from(set).sort()];
  }, [games]);

  const languages = useMemo(() => {
    const set = new Set(games.map((g) => g.language));
    return ['Semua', ...Array.from(set).sort()];
  }, [games]);

  const filtered = useMemo(
    () =>
      games.filter((g) => {
        const matchesQuery =
          !query.trim() ||
          g.title.toLowerCase().includes(query.toLowerCase()) ||
          g.creator.toLowerCase().includes(query.toLowerCase()) ||
          g.description.toLowerCase().includes(query.toLowerCase());
        const matchesSubject = subjectFilter === 'Semua' || g.subject === subjectFilter;
        const matchesLanguage =
          languageFilter === 'Semua' ||
          g.language === languageFilter ||
          (languageFilter === 'English' && g.language === 'Both') ||
          (languageFilter === 'Indonesia' && g.language === 'Both');
        return matchesQuery && matchesSubject && matchesLanguage;
      }),
    [games, query, subjectFilter, languageFilter],
  );

  function openCheckout(game: Game) {
    setCheckoutId(game.id);
    const location = new URL(window.location.href);
    location.searchParams.delete('mabar');
    location.searchParams.set('langganan', game.id);
    window.history.replaceState(null, '', location);
    setView('checkout');
    window.scrollTo({ top: 0 });
  }

  function leaveCheckout() {
    const location = new URL(window.location.href);
    location.searchParams.delete('langganan');
    location.searchParams.delete('mabar');
    window.history.replaceState(null, '', location);
    setView('gallery');
  }

  function updateRoomLink(code: string) {
    setRoomCode(code);
    const url = new URL(window.location.href);
    url.searchParams.delete('langganan');
    if (code) url.searchParams.set('mabar', code);
    else url.searchParams.delete('mabar');
    window.history.replaceState(null, '', url);
  }

  function openRoom(game?: Game) {
    setRoomGame(game?.id ?? '');
    updateRoomLink(game ? '' : roomCode);
    setView('mabar');
    window.scrollTo({ top: 0 });
  }

  async function play(game: Game) {
    if (playPending) return;
    setPlayPending(true);
    setPlayError('');
    try {
      let unlimited = game.price_idr === 0;
      if (session && !unlimited) {
        const { data, error } = await supabase.rpc('has_game_subscription', { p_game: game.id });
        if (error) throw error;
        unlimited = data === true;
      }

      if (!unlimited) {
        if (getTrial().remaining <= 0) {
          setActiveGame(game);
          setShowTrialGate(true);
          return;
        }
        consumePlay();
        setTrialPlays(getTrial().plays);
      }

      setActiveGame(game);
      setView('play');
      window.scrollTo({ top: 0 });
    } catch {
      setPlayError('Akses game gagal diperiksa. Silakan coba lagi.');
    } finally {
      setPlayPending(false);
    }
  }

  async function signOut() {
    setSignOutError('');
    const { error } = await supabase.auth.signOut();
    if (error) setSignOutError('Gagal keluar. Silakan coba lagi.');
  }

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <button
            onClick={() => {
              leaveCheckout();
              setActiveGame(null);
            }}
            className="flex items-center gap-2.5"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <Gamepad2 className="h-5 w-5" />
            </span>
            <span className="text-lg font-bold tracking-tight">
              North<span className="text-emerald-600">Pine</span>Game
            </span>
          </button>

          <nav className="flex flex-wrap items-center gap-2">
            <button
              onClick={leaveCheckout}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                view === 'gallery'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Galeri
            </button>
            <button onClick={() => openRoom()} aria-current={view === 'mabar' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ${view === 'mabar' ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-100'}`}>
              <Users className="h-4 w-4" /> Mabar
            </button>
            <button
              onClick={() => setView('plans')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
            >
              <Crown className="h-4 w-4 text-amber-500" />
              <span className="hidden sm:inline">Langganan</span>
            </button>
            <button
              onClick={() => setView('creator')}
              aria-current={view === 'creator' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ${view === 'creator' ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              <LayoutDashboard className="h-4 w-4" />
              Kreator
            </button>
            <button
              onClick={() => setView('upload')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
            >
              <Upload className="h-4 w-4" />
              <span className="hidden sm:inline">Unggah Game</span>
              <span className="sm:hidden">Unggah</span>
            </button>
          </nav>
        </div>
      </header>

      {view === 'mabar' ? (
        <MultiplayerRoom key={`${session?.user.id ?? 'guest'}:${roomGame}`} initialCode={roomGame ? '' : roomCode}
          initialGame={roomGame} games={games} signedIn={!!session} authReady={authReady} onCodeChange={updateRoomLink} onExit={leaveCheckout} />
      ) : view === 'checkout' ? (
        (() => {
          const game = games.find((entry) => entry.id === checkoutId);
          if (game && authReady) return <GameCheckout key={`${game.id}-${session?.user.id ?? 'guest'}`} game={game} signedIn={!!session} onBack={leaveCheckout} />;
          return <main className="mx-auto max-w-2xl px-4 py-10">
            <p role="status">{loading || !authReady ? 'Memuat langganan…' : loadError || 'Game tidak ditemukan.'}</p>
            <button onClick={leaveCheckout} className="mt-3 text-sm font-semibold text-emerald-700">Kembali ke galeri</button>
          </main>;
        })()
      ) : (view === 'creator' || view === 'upload') && !session ? (
        <main className="mx-auto w-full px-4 py-10">
          {authReady ? <AccountForm /> : <p role="status" className="text-center">Memuat akun…</p>}
        </main>
      ) : view === 'creator' && session ? (
        <>
          <div className="mx-auto flex max-w-6xl items-center justify-end gap-3 px-4 pt-4 sm:px-6">
            {signOutError && <p role="alert" className="text-sm text-red-700">{signOutError}</p>}
            <button onClick={() => void signOut()} className="text-sm font-semibold text-slate-600 hover:text-slate-900">Keluar</button>
          </div>
          <CreatorDashboard key={session.user.id} email={session.user.email ?? ''} onUpload={() => setView('upload')} onGamesChange={() => void load()} games={games} />
        </>
      ) : view === 'plans' ? (
        <PricingPlans onBrowseGames={() => setView('gallery')} />
      ) : view === 'play' && activeGame ? (
        <GamePlayer
          game={activeGame}
          onSubscribe={() => openCheckout(activeGame)}
          onBack={() => {
            setView('gallery');
            setActiveGame(null);
            void load();
          }}
        />
      ) : view === 'upload' ? (
        <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
          <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-10">
            <h1 className="text-2xl font-bold sm:text-3xl">Unggah Game Edukasi</h1>
            <p className="mt-2 text-slate-600">
              Bagikan game  buatan Anda kepada pelajar di seluruh dunia. Unggahan
              langsung tayang di galeri.
            </p>
            <div className="mt-6">
              <UploadForm onUploaded={() => void load()} />
            </div>
          </div>
        </main>
      ) : (
        <>
          {/* Hero */}
          <section className="border-b border-slate-200 bg-gradient-to-b from-emerald-50 to-slate-50">
            <div className="mx-auto max-w-6xl px-4 py-14 text-center sm:px-6 sm:py-20">
              <h1 className="mx-auto max-w-2xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
                Belajar Lewat Bermain, Bersama{' '}
                <span className="text-emerald-600">NorthPineGame</span>
              </h1>
              <p className="mx-auto mt-4 max-w-xl text-slate-600">
                Kumpulan game edukasi HTML5 dari kreator di seluruh dunia. Mainkan langsung
                di browser — dan jika Anda seorang kreator, unggahkan karya Anda di sini.
              </p>
              <p className="mx-auto mt-3 flex items-center justify-center gap-1.5 text-sm font-medium text-emerald-700">
                <Globe className="h-4 w-4" />
                Dapat diakses dari seluruh dunia
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => setView('upload')}
                  className="rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                >
                  Unggah Game Anda
                </button>
                <a
                  href="#galeri"
                  className="rounded-xl bg-white px-6 py-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50"
                >
                  Jelajahi Galeri
                </a>
              </div>
              <div className="mx-auto mt-10 flex max-w-md items-center justify-center gap-8 text-sm text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Gamepad2 className="h-4 w-4 text-emerald-600" /> {games.length} game
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-emerald-600" /> Uji coba gratis 3x / hari
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Globe className="h-4 w-4 text-emerald-600" /> Global
                </span>
              </div>
            </div>
          </section>

          {/* Gallery */}
          <main id="galeri" className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <h2 className="text-xl font-bold sm:text-2xl">Galeri Game</h2>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                  <Sparkles className="h-3 w-3" />
                  Sisa uji coba hari ini: {Math.max(0, 3 - trialPlays)}x
                </span>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cari game atau kreator…"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200 sm:w-64"
                  />
                </div>
                <select
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                >
                  {subjects.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <div className="relative">
                  <Languages className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <select
                    value={languageFilter}
                    onChange={(e) => setLanguageFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                  >
                    {languages.map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {playError && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{playError}</p>}
            {playPending && <p role="status" className="mb-4 text-sm text-slate-600">Memeriksa akses game…</p>}
            {loading ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-64 animate-pulse rounded-2xl bg-slate-200/70"
                  />
                ))}
              </div>
            ) : loadError ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {loadError}
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
                <Gamepad2 className="mx-auto h-10 w-10 text-slate-300" />
                <p className="mt-3 font-medium text-slate-700">
                  {games.length === 0
                    ? 'Belum ada game. Jadilah kreator pertama!'
                    : 'Tidak ada game yang cocok dengan pencarian Anda.'}
                </p>
                {games.length === 0 && (
                  <button
                    onClick={() => setView('upload')}
                    className="mt-4 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                  >
                    Unggah game pertama
                  </button>
                )}
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((g) => (
                  <GameCard key={g.id} game={g} onPlay={play} onSubscribe={openCheckout} onMabar={openRoom} />
                ))}
              </div>
            )}
          </main>

          {/* For creators */}
          <section className="border-t border-slate-200 bg-white">
            <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
              <div className="grid items-center gap-8 lg:grid-cols-2">
                <div>
                  <h2 className="text-2xl font-bold sm:text-3xl">Untuk Kreator Game</h2>
                  <p className="mt-3 leading-relaxed text-slate-600">
                    NorthPineGame membuka pintu bagi kreator game edukasi dari seluruh
                    dunia. Cukup siapkan satu file HTML5, lengkapi info game, dan unggahkan.
                    Game Anda akan langsung bisa dimainkan oleh pelajar dari berbagai negara.
                  </p>
                  <button
                    onClick={() => setView('upload')}
                    className="mt-6 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
                  >
                    Mulai Unggah
                  </button>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  {[
                    { step: '1', text: 'Siapkan file game HTML5 dalam satu file.' },
                    { step: '2', text: 'Isi judul, kategori, dan deskripsi.' },
                    { step: '3', text: 'Unggah dan langsung tayang di galeri.' },
                  ].map((s) => (
                    <div
                      key={s.step}
                      className="rounded-2xl bg-emerald-50 p-5 ring-1 ring-emerald-100"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
                        {s.step}
                      </span>
                      <p className="mt-3 text-sm text-slate-700">{s.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </>
      )}

      {showTrialGate && (
        <TrialGate
          onPlayFree={() => {
            setShowTrialGate(false);
            setView('gallery');
            setActiveGame(null);
          }}
          onSignIn={session ? undefined : () => {
            setShowTrialGate(false);
            setView('creator');
            window.scrollTo({ top: 0 });
          }}
          onViewPlans={() => {
            setShowTrialGate(false);
            if (activeGame && Number(activeGame.price_idr) > 0) openCheckout(activeGame);
            else setView('plans');
            window.scrollTo({ top: 0 });
          }}
        />
      )}

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-8 text-sm text-slate-500 sm:flex-row sm:px-6">
          <span className="flex items-center gap-2 font-medium text-slate-700">
            <Gamepad2 className="h-4 w-4 text-emerald-600" />
            NorthPineGame
          </span>
          <span>Platform game edukasi HTML5 untuk pelajar di seluruh dunia.</span>
        </div>
      </footer>
    </div>
  );
}
