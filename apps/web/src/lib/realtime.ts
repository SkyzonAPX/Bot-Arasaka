'use client';

import { useEffect, useRef } from 'react';

/** Écoute le flux temps réel (reconnexion avec attente croissante). Les événements reçus sont déjà filtrés par permission côté serveur. */
export function useRealtime(types: string[], onEvent: (type: string, data: unknown) => void): void {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const key = types.join(',');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    const wanted = new Set(key.split(','));
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let closed = false;

    const connect = () => {
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${scheme}://${window.location.host}/api/v1/ws`);
      socket.onopen = () => (attempt = 0);
      socket.onmessage = (message: MessageEvent<string>) => {
        try {
          const event = JSON.parse(message.data) as { type: string; data: unknown };
          if (wanted.has(event.type)) handler.current(event.type, event.data);
        } catch {
          // message illisible ignoré
        }
      };
      socket.onclose = (e) => {
        if (closed || e.code === 4403) return;
        attempt += 1;
        timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [key]);
}
