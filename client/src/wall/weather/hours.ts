import type { MapWeather, MapWeatherHour } from '../../api.ts';
import { houseTimeZone } from '../home/header.ts';

/**
 * The weather sheet's hours (the Peters' build, mockup approved 2026-12-14):
 * from this hour to midnight, and never fewer than MIN_HOURS, so late in the
 * evening it still shows the night ahead. At most MAX_HOURS, the columns the
 * sheet holds at arm's length. Pure: the sheet and the tests share it.
 */
export const MIN_HOURS = 8;
export const MAX_HOURS = 10;
/** A chance of rain this high or more says "rain likely". */
export const RAIN_LIKELY = 50;

export type SheetHour = MapWeatherHour & { label: string; now: boolean };

function hourLabel(at: string, zone: string): { label: string; day: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  const h = Number(part('hour'));
  return { label: `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`, day: `${part('year')}-${part('month')}-${part('day')}` };
}

export function sheetHours(weather: MapWeather | undefined, now: Date, zone: string = houseTimeZone()): SheetHour[] {
  const hours = weather?.hours ?? [];
  const start = now.getTime() - (now.getTime() % 3_600_000);
  const today = hourLabel(now.toISOString(), zone).day;
  const out: SheetHour[] = [];
  for (const hour of hours) {
    const at = Date.parse(hour.at);
    if (!Number.isFinite(at) || at < start) continue;
    const { label, day } = hourLabel(hour.at, zone);
    if (out.length >= MAX_HOURS || (day !== today && out.length >= MIN_HOURS)) break;
    out.push({ ...hour, label, now: out.length === 0 && at === start });
  }
  return out;
}

/** One plain line: the temperature now, when rain is likely, and the windiest hour. */
export function weatherSummary(hours: readonly SheetHour[]): string {
  if (!hours.length) return '';
  const lines: string[] = [];
  const first = hours[0]!;
  if (first.temperature !== null) lines.push(`${Math.round(first.temperature)}° ${first.now ? 'now' : `at ${first.label}`}.`);
  const wet = hours.filter((hour) => (hour.rain ?? 0) >= RAIN_LIKELY);
  if (wet.length) {
    const from = wet[0]!;
    const to = wet[wet.length - 1]!;
    lines.push(from === to ? `Rain likely around ${from.label}.` : `Rain likely ${from.now ? 'now' : from.label} to ${to.label}.`);
  } else {
    const most = Math.max(...hours.map((hour) => hour.rain ?? 0));
    lines.push(most >= 20 ? `A small chance of rain, ${most}% at most.` : 'Dry.');
  }
  const gusty = hours.reduce<SheetHour | null>((best, hour) => ((hour.gust ?? -1) > (best?.gust ?? -1) ? hour : best), null);
  if (gusty?.gust !== null && gusty?.gust !== undefined) lines.push(`Windiest ${gusty.now ? 'now' : `around ${gusty.label}`}, gusts to ${gusty.gust} mph.`);
  return lines.join(' ');
}
