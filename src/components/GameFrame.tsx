import { useCallback, useEffect, useRef, useState } from 'react';
import { incrementPlays } from '../lib/queries';
import { supabase, GAME_FILES_BUCKET } from '../lib/supabase';
import type { Game } from '../lib/types';

/**
 * Loads an HTML5 game (single html file upload) into a sandboxed iframe.
 */
interface MultiplayerBridge {
  playerId: string;
  isHost: boolean;
  members: { id: string; nickname: string; isHost: boolean }[];
  events: { seq: number; playerId: string; payload: unknown }[];
  send: (payload: unknown) => Promise<boolean>;
}

export function GameFrame({ game, multiplayer }: { game: Game; multiplayer?: MultiplayerBridge }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef(multiplayer);
  const ready = useRef(false);
  const sentThrough = useRef(0);
  const lastSendAt = useRef(0);

  const deliver = useCallback(() => {
    const bridge = bridgeRef.current;
    const target = frameRef.current?.contentWindow;
    if (!ready.current || !bridge || !target) return;
    for (const event of bridge.events) {
      if (event.seq <= sentThrough.current) continue;
      target.postMessage({ ...event, type: 'northpine:room-event' }, '*');
      sentThrough.current = event.seq;
    }
  }, []);

  useEffect(() => {
    bridgeRef.current = multiplayer;
    deliver();
  }, [multiplayer, deliver]);

  useEffect(() => {
    function receive(event: MessageEvent) {
      const target = frameRef.current?.contentWindow;
      const bridge = bridgeRef.current;
      if (!target || !bridge || event.source !== target || event.origin !== 'null') return;
      if (event.data?.type === 'northpine:ready') {
        if (ready.current) return;
        ready.current = true;
        target.postMessage({
          type: 'northpine:room', playerId: bridge.playerId, isHost: bridge.isHost, members: bridge.members,
        }, '*');
        deliver();
      } else if (event.data?.type === 'northpine:send' && ready.current) {
        const now = Date.now();
        if (now - lastSendAt.current < 220) return;
        let encoded: string | undefined;
        try { encoded = JSON.stringify(event.data.payload); } catch { return; }
        if (!encoded || new TextEncoder().encode(encoded).length > 1000) return;
        lastSendAt.current = now;
        void bridge.send(JSON.parse(encoded)).catch(() => false).then((ok) => {
          target.postMessage({ type: 'northpine:send-result', ok }, '*');
        });
      }
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [deliver]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [iframeUrl, setIframeUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;

    async function load() {
      try {
        const { data, error } = await supabase.storage.from(GAME_FILES_BUCKET).download(game.file_path);
        if (error) throw error;
        if (cancelled) return;
        const blob = new Blob([data], { type: 'text/html' });
        objectUrl = URL.createObjectURL(blob);
        setIframeUrl(objectUrl);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Terjadi kesalahan');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [game.file_path]);

  const countedRef = useRef(false);
  const onFirstInteraction = useCallback(() => {
    if (bridgeRef.current) {
      ready.current = false;
      sentThrough.current = 0;
      frameRef.current?.contentWindow?.postMessage({ type: 'northpine:connect' }, '*');
    }
    if (countedRef.current) return;
    countedRef.current = true;
    void incrementPlays(game.id).catch(() => undefined);
  }, [game.id]);

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-lg">
      {loading && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />
        </div>
      )}
      {iframeUrl && (
        <iframe
          ref={frameRef}
          title={game.title}
          src={iframeUrl}
          onLoad={onFirstInteraction}
          className="h-full w-full"
          allow="autoplay; fullscreen; gamepad; microphone; keyboard-lock"
          allowFullScreen
          sandbox="allow-scripts allow-pointer-lock"
        />
      )}
    </div>
  );
}
