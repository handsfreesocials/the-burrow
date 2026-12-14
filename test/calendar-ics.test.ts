import { describe, expect, test } from 'bun:test';
import { eventsFromIcs, IcsError } from '../server/modules/calendar/ics.ts';
import { syncWindow, toRow } from '../server/modules/calendar/sync.ts';

// Shaped like Google's secret iCal address: a London zone, then the events.
const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'X-WR-TIMEZONE:Europe/London',
  'BEGIN:VTIMEZONE', 'TZID:Europe/London',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0000', 'TZOFFSETTO:+0100', 'TZNAME:BST', 'DTSTART:19700329T010000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0000', 'TZNAME:GMT', 'DTSTART:19701025T020000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
  // A timed event in London time.
  'BEGIN:VEVENT', 'UID:hair@google.com', 'DTSTART;TZID=Europe/London:20261218T090000', 'DTEND;TZID=Europe/London:20261218T100000', 'SUMMARY:Kissa hair appt', 'DTSTAMP:20261214T090000Z', 'END:VEVENT',
  // A day note: an all-day event.
  'BEGIN:VEVENT', 'UID:jumper@google.com', 'DTSTART;VALUE=DATE:20261216', 'DTEND;VALUE=DATE:20261217', 'SUMMARY:Christmas lunch + jumper day', 'DTSTAMP:20261214T090000Z', 'END:VEVENT',
  // Every Sunday at 11, the 3rd of January skipped, the 27th of December moved to noon.
  'BEGIN:VEVENT', 'UID:church@google.com', 'DTSTART;TZID=Europe/London:20261206T110000', 'DTEND;TZID=Europe/London:20261206T120000', 'RRULE:FREQ=WEEKLY;BYDAY=SU', 'EXDATE;TZID=Europe/London:20270103T110000', 'SUMMARY:Church', 'DTSTAMP:20261214T090000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:church@google.com', 'RECURRENCE-ID;TZID=Europe/London:20261227T110000', 'DTSTART;TZID=Europe/London:20261227T120000', 'DTEND;TZID=Europe/London:20261227T130000', 'SUMMARY:Church (late)', 'DTSTAMP:20261214T090000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:church@google.com', 'RECURRENCE-ID;TZID=Europe/London:20261220T110000', 'DTSTART;TZID=Europe/London:20261220T110000', 'DTEND;TZID=Europe/London:20261220T120000', 'STATUS:CANCELLED', 'SUMMARY:Church', 'DTSTAMP:20261214T090000Z', 'END:VEVENT',
  // Far outside the window.
  'BEGIN:VEVENT', 'UID:old@google.com', 'DTSTART;VALUE=DATE:20200101', 'DTEND;VALUE=DATE:20200102', 'SUMMARY:Long ago', 'DTSTAMP:20200101T090000Z', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const at = Date.parse('2026-12-14T09:00:00Z');
const window = syncWindow(at, 'Europe/London');

describe('the family calendar from its secret iCal address', () => {
  const events = eventsFromIcs(ICS, window);
  const rows = events.map((e) => toRow('family', e)).filter((r) => r !== null);

  test('a timed event keeps its London time', () => {
    const hair = rows.find((r) => r!.title === 'Kissa hair appt')!;
    expect(hair.all_day).toBe(0);
    expect(new Date(hair.start_at!).toISOString()).toBe('2026-12-18T09:00:00.000Z');
    expect(hair.end_at! - hair.start_at!).toBe(3_600_000);
  });

  test('an all-day event is a day note on its own day', () => {
    const jumper = rows.find((r) => r!.title === 'Christmas lunch + jumper day')!;
    expect(jumper).toMatchObject({ all_day: 1, start_date: '2026-12-16', end_date: '2026-12-17' });
  });

  test('a weekly event repeats, skips its excluded day, moves its moved day and drops its cancelled day', () => {
    const church = rows.filter((r) => r!.title.startsWith('Church')).map((r) => [new Date(r!.start_at!).toISOString(), r!.title]);
    expect(church).toContainEqual(['2026-12-13T11:00:00.000Z', 'Church']);
    expect(church).toContainEqual(['2026-12-27T12:00:00.000Z', 'Church (late)']);
    expect(church.some(([when]) => when === '2026-12-20T11:00:00.000Z')).toBe(false);
    expect(church.some(([when]) => when === '2027-01-03T11:00:00.000Z')).toBe(false);
    expect(church.some(([when]) => when === '2027-01-10T11:00:00.000Z')).toBe(true);
    // Each occurrence its own row.
    expect(new Set(rows.map((r) => r!.id)).size).toBe(rows.length);
  });

  test('nothing outside the window is kept', () => {
    expect(rows.some((r) => r!.title === 'Long ago')).toBe(false);
  });

  test('a page that is not a calendar is refused in words', () => {
    expect(() => eventsFromIcs('<html>nope</html>', window)).toThrow(IcsError);
  });
});

describe('a family feed set to an iCal address syncs into the mirror', () => {
  test('one tick reads the address and fills the family window; no Google key is needed', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { openDb } = await import('../server/db.ts');
    const { allMigrations } = await import('../server/modules/index.ts');
    const { seedUsers } = await import('../server/seed.ts');
    const { tick } = await import('../server/modules/calendar/sync.ts');
    const { seedFeeds, feedRow } = await import('../server/modules/calendar/feeds.ts');
    const { setCalendarFetch, resetCalendarFetch } = await import('../server/modules/calendar/google.ts');

    const dir = mkdtempSync(join(tmpdir(), 'burrow-ics-'));
    const saved = { ...process.env };
    const restore = () => {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      for (const [k, v] of Object.entries(saved)) process.env[k] = v;
    };
    for (const k of Object.keys(process.env)) if (k.startsWith('BURROW_CAL_')) delete process.env[k];
    process.env.BURROW_CAL_FAMILY_ICS_URL = 'webcal://calendar.google.com/calendar/ical/x/private-abc/basic.ics';
    process.env.BURROW_TZ = 'Europe/London';
    const asked: string[] = [];
    setCalendarFetch(async (input) => { asked.push(String(input)); return new Response(ICS, { status: 200 }); });
    try {
      const db = openDb(join(dir, 't.sqlite'), allMigrations());
      seedUsers(db);
      seedFeeds(db, at);
      const outcomes = await tick(db, at);
      expect(outcomes.find((o) => o.feed === 'family')?.result).toBe('synced');
      expect(asked).toEqual(['https://calendar.google.com/calendar/ical/x/private-abc/basic.ics']);
      expect(feedRow(db, 'family')?.state).toBe('connected');
      const titles = db.query<{ title: string }, []>("SELECT title FROM calendar_events WHERE feed_id = 'family'").all().map((r) => r.title);
      expect(titles).toContain('Kissa hair appt');
      expect(titles).toContain('Christmas lunch + jumper day');
      expect(outcomes.find((o) => o.feed === 'work')?.result).toBe('dormant');
      db.close();
    } finally {
      resetCalendarFetch();
      restore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the wall may write as the shared family account, only when told to', () => {
  test('without the switch, the calendar named by the wall account is refused; with it, allowed', async () => {
    const { wallDestination, ownCalendarMode, WallRefusal } = await import('../server/modules/calendar/write/writer.ts');
    const saved = { ...process.env };
    const restore = () => {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      for (const [k, v] of Object.entries(saved)) process.env[k] = v;
    };
    try {
      for (const k of Object.keys(process.env)) if (k.startsWith('BURROW_CAL_')) delete process.env[k];
      Object.assign(process.env, {
        BURROW_CAL_CLIENT_ID: 'id', BURROW_CAL_CLIENT_SECRET: 'secret',
        BURROW_CAL_WALL_REFRESH_TOKEN: 'r', BURROW_CAL_WALL_ACCOUNT: 'peters.family@gmail.com',
        BURROW_CAL_FAMILY_CALENDAR_ID: 'peters.family@gmail.com',
      });
      const fakeDb = {} as never;
      expect(ownCalendarMode()).toBe(false);
      expect(() => wallDestination(fakeDb)).toThrow(WallRefusal);
      process.env.BURROW_CAL_WALL_OWN_CALENDAR = '1';
      expect(ownCalendarMode()).toBe(true);
      expect(() => wallDestination(fakeDb)).not.toThrow(/own calendar/);
    } finally {
      restore();
    }
  });
});
