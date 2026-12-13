import { describe, expect, test } from 'bun:test';
import { openMeteoPlace, openMeteoUrl, parseOpenMeteo, skyFromCode } from '../server/modules/map/open-meteo.ts';

describe('Open-Meteo weather (no Home Assistant)', () => {
  test('a place is read only when both numbers are set and on Earth', () => {
    expect(openMeteoPlace({})).toBeNull();
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: '55.83' })).toBeNull();
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: '95', BURROW_WEATHER_LON: '0' })).toBeNull();
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: '55.83', BURROW_WEATHER_LON: '-3.22' })).toEqual({ lat: 55.83, lon: -3.22 });
  });
  test('WMO codes become Home Assistant sky words', () => {
    expect(skyFromCode(0)).toBe('sunny');
    expect(skyFromCode(0, false)).toBe('clear-night');
    expect(skyFromCode(2)).toBe('partlycloudy');
    expect(skyFromCode(61)).toBe('rainy');
    expect(skyFromCode(65)).toBe('pouring');
    expect(skyFromCode(73)).toBe('snowy');
    expect(skyFromCode(95)).toBe('lightning-rainy');
    expect(skyFromCode('x')).toBeNull();
  });
  test('an answer is narrowed to the reading now and the days ahead, in °C', () => {
    const parsed = parseOpenMeteo({
      current: { time: '2026-12-13T23:00', temperature_2m: 5.4, weather_code: 61, is_day: 0 },
      daily: { time: ['2026-12-13', '2026-12-14'], weather_code: [3, 0], temperature_2m_max: [7, 8.5], temperature_2m_min: [2, 1] },
    }, new Date('2026-12-13T23:05:00Z'));
    expect(parsed.now).toEqual({ condition: 'rainy', temperature: 5.4, observedAt: '2026-12-13T23:00:00.000Z' });
    expect(parsed.days).toHaveLength(2);
    expect(parsed.days[1]).toEqual({ datetime: '2026-12-14T12:00:00Z', condition: 'sunny', temperature: 8.5, templow: 1 });
    expect(parseOpenMeteo(null, new Date())).toEqual({ now: null, days: [] });
  });
  test('the request asks for Celsius', () => {
    expect(openMeteoUrl({ lat: 55.83, lon: -3.22 })).toContain('temperature_unit=celsius');
  });
});
