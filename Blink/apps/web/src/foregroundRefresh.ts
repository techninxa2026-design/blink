import { useEffect, useRef } from 'react';

/** Foreground-only, read-only polling. Never retry writes or interrupt editors. */
export function startForegroundRefresh(refresh: () => Promise<void>, interval = 12000) {
  let active = true;
  let busy = false;
  const run = async () => {
    if (!active || busy || document.visibilityState !== 'visible') return;
    busy = true;
    try { await refresh(); } catch { /* Keep last successful data on network failure. */ }
    finally { busy = false; }
  };
  const tick = () => { void run(); };
  const timer = window.setInterval(tick, interval);
  window.addEventListener('focus', tick);
  document.addEventListener('visibilitychange', tick);
  return () => {
    active = false;
    window.clearInterval(timer);
    window.removeEventListener('focus', tick);
    document.removeEventListener('visibilitychange', tick);
  };
}

export function useForegroundRefresh(refresh: () => Promise<void>, enabled = true) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; }, [refresh]);
  useEffect(() => {
    if (!enabled) return;
    return startForegroundRefresh(() => latest.current());
  }, [enabled]);
}
