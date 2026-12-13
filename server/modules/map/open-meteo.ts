/**
 * THE WEATHER WITHOUT HOME ASSISTANT (the Peters' build, 2026-12-13).
 *
 * When no Home Assistant weather entity is named but the house's place is
 * (`BURROW_WEATHER_LAT` and `BURROW_WEATHER_LON`), the wall's weather comes
 * from Open-Meteo: free, no key, no account. The reading is shaped exactly
 * like the Home Assistant one (`WeatherView`), so the wall draws it the same
 * way, in °C.
 *
 * Held in memory and read again every FORECAST_EVERY_MS while the wall is
 * read; a panel read never waits for it. No table, nothing exported.
 */

import type { HAForecastDay, HAWeatherCondition } from '../../ha.ts';

export type OpenMeteoPlace = { lat: number; lon: number };

/** The place named in the environment, or null when it is not (or not a place on Earth). */
export function openMeteoPlace(env: Record<string, string | undefined> = process.env): OpenMeteoPlace | null {
  const lat = Number(env.BURROW_WEATHER_LAT);
  const lon = Number(env.BURROW_WEATHER_LON);
  if (!env.BURROW_WEATHER_LAT?.trim() || !env.BURROW_WEATHER_LON?.trim()) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

/** A WMO weather code, as Open-Meteo gives it, in Home Assistant's sky words. */
export function skyFromCode(code: unknown, isDay = true): HAWeatherCondition | null {
  if (typeof code !== 'number' || !Number.isFinite(code)) return null;
  if (code === 0) return isDay ? 'sunny' : 'clear-night';
  if (code === 1 || code === 2) return 'partlycloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 67) return code === 65 || code === 67 ? 'pouring' : 'rainy';
  if (code >= 71 && code <= 77) return 'snowy';
  if (code >= 80 && code <= 82) return code === 82 ? 'pouring' : 'rainy';
  if (code === 85 || code === 86) return 'snowy';
  if (code >= 95) return code === 95 ? 'lightning-rainy' : 'hail';
  return null;
}

export type OpenMeteoHeld = {
  now: { condition: HAWeatherCondition; temperature: number | null; observedAt: string } | null;
  days: HAForecastDay[];
  fetchedAt: number | null;
  triedAt: number | null;
  ok: boolean;
  reading?: Promise<void>;
};

export const held: OpenMeteoHeld = { now: null, days: [], fetchedAt: null, triedAt: null, ok: false };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 200 ? v : null);

/** Open-Meteo's answer, narrowed to what the wall reads; anything unexpected is dropped. */
export function parseOpenMeteo(body: unknown, at: Date): Pick<OpenMeteoHeld, 'now' | 'days'> {
  const out: Pick<OpenMeteoHeld, 'now' | 'days'> = { now: null, days: [] };
  if (!body || typeof body !== 'object') return out;
  const b = body as Record<string, any>;
  const cur = b.current;
  if (cur && typeof cur === 'object') {
    const sky = skyFromCode(cur.weather_code, cur.is_day !== 0);
    if (sky) {
      const when = typeof cur.time === 'string' ? Date.parse(cur.time.endsWith('Z') ? cur.time : `${cur.time}Z`) : NaN;
      out.now = {
        condition: sky,
        temperature: num(cur.temperature_2m),
        observedAt: new Date(Number.isFinite(when) ? when : at.getTime()).toISOString(),
      };
    }
  }
  const d = b.daily;
  if (d && Array.isArray(d.time)) {
    for (let i = 0; i < d.time.length && i < 16; i++) {
      const day = d.time[i];
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      out.days.push({
        datetime: `${day}T12:00:00Z`,
        condition: skyFromCode(d.weather_code?.[i]),
        temperature: num(d.temperature_2m_max?.[i]),
        templow: num(d.temperature_2m_min?.[i]),
      });
    }
  }
  return out;
}

/** The request for one place, in °C, with times in UTC. */
export function openMeteoUrl(place: OpenMeteoPlace): string {
  const q = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    current: 'temperature_2m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    timezone: 'GMT',
    forecast_days: '10',
    temperature_unit: 'celsius',
  });
  return `https://api.open-meteo.com/v1/forecast?${q.toString()}`;
}

/** Read the weather once now; one read at a time; a failure keeps what was held. Never throws. */
export function readOpenMeteo(place: OpenMeteoPlace, at: () => number = Date.now, fetcher: typeof fetch = fetch): Promise<void> {
  if (held.reading) return held.reading;
  held.triedAt = at();
  held.reading = fetcher(openMeteoUrl(place), { signal: AbortSignal.timeout(10_000) })
    .then(async (res) => {
      if (!res.ok) throw new Error(`open-meteo ${res.status}`);
      const parsed = parseOpenMeteo(await res.json(), new Date(at()));
      held.now = parsed.now;
      held.days = parsed.days;
      held.fetchedAt = at();
      held.ok = true;
    })
    .catch(() => { held.ok = false; })
    .finally(() => { held.reading = undefined; });
  return held.reading;
}

/** Whether a read is due: never read, older than `every`, or `retry` after a failure. */
export function openMeteoDue(at: number, every: number, retry: number): boolean {
  if (held.reading) return false;
  if (held.triedAt === null) return true;
  return at - held.triedAt >= (held.ok ? every : retry);
}
