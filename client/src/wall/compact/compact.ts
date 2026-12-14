import { useEffect, useState } from 'react';

/**
 * THE SMALL-SCREEN WALL (the Peters' build, mockups approved 2026-12-14).
 *
 * The big board is a 1920 by 1080 stage fitted to the screen. On a 7 or 8 inch
 * tablet that makes its words about 1.6 mm tall, so a small screen gets its own
 * 1024 by 600 stage for the two pages it lives on: the home board and a
 * three-day week. Every other door keeps the big board, fitted as before.
 *
 * Which one shows is decided by the window: a screen no bigger than an 8 inch
 * tablet's (1280 by 820 CSS px or less, either way up) is small. `?layout=compact`
 * or `?layout=full` in the address overrides it, and the choice is kept in this
 * browser so a kiosk's start page needs no query.
 */
export const COMPACT_W = 1024;
export const COMPACT_H = 600;

const KEY = 'homehub.layout';
type Choice = 'compact' | 'full' | null;

function chosen(): Choice {
  try {
    const asked = new URLSearchParams(window.location.search).get('layout');
    if (asked === 'compact' || asked === 'full') {
      window.localStorage.setItem(KEY, asked);
      return asked;
    }
    if (asked === 'auto') window.localStorage.removeItem(KEY);
    const kept = window.localStorage.getItem(KEY);
    return kept === 'compact' || kept === 'full' ? kept : null;
  } catch {
    return null;
  }
}

/** Whether a window this size is a small screen. */
export function isSmallScreen(width: number, height: number): boolean {
  const long = Math.max(width, height), short = Math.min(width, height);
  return long <= 1280 && short <= 820;
}

export function compactScale(width: number, height: number): number {
  return Math.min(width / COMPACT_W, height / COMPACT_H) || 1;
}

/** The small-screen choice for this window, kept current as it turns or resizes. */
export function useCompactLayout(): boolean {
  const decide = () => {
    if (typeof window === 'undefined') return false;
    const choice = chosen();
    const w = window.innerWidth || document.documentElement.clientWidth || window.screen?.width || 0;
    const h = window.innerHeight || document.documentElement.clientHeight || window.screen?.height || 0;
    return choice ? choice === 'compact' : (w > 0 && h > 0 ? isSmallScreen(w, h) : false);
  };
  const [compact, setCompact] = useState(decide);
  useEffect(() => {
    const fit = () => setCompact(decide());
    const later = [window.setTimeout(fit, 400), window.setTimeout(fit, 1500)];
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    return () => {
      for (const id of later) window.clearTimeout(id);
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
    };
  }, []);
  return compact;
}
