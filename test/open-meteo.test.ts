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
    expect(parseOpenMeteo(null, new Date())).toEqual({ now: null, days: [], hours: [] });
  });
  test('the request asks for Celsius', () => {
    expect(openMeteoUrl({ lat: 55.83, lon: -3.22 })).toContain('temperature_unit=celsius');
  });
  test('the hours come with their rain chance and wind in mph (the weather sheet)', () => {
    const url = openMeteoUrl({ lat: 55.83, lon: -3.22 });
    expect(url).toContain('wind_speed_unit=mph');
    expect(url).toContain('precipitation_probability');
    const parsed = parseOpenMeteo({
      hourly: {
        time: ['2026-12-14T15:00', '2026-12-14T16:00', 'nonsense'],
        temperature_2m: [6.2, 5.1, 1], precipitation_probability: [20, 140, 1], weather_code: [61, 3, 0],
        wind_speed_10m: [12.4, 9.6, 1], wind_gusts_10m: [27.9, null, 1], is_day: [1, 0, 1],
      },
    }, new Date('2026-12-14T15:10:00Z'));
    expect(parsed.hours).toEqual([
      { at: '2026-12-14T15:00:00.000Z', condition: 'rainy', temperature: 6.2, rain: 20, wind: 12, gust: 28 },
      { at: '2026-12-14T16:00:00.000Z', condition: 'cloudy', temperature: 5.1, rain: null, wind: 10, gust: null },
    ]);
  });
});
