import { describe, expect, test } from 'bun:test';
import { openDb } from '../server/db.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { allMigrations } from '../server/modules/index.ts';
import { exportWho, restoreWho, setWho, whoMap, whoPanelApi, withWho } from '../server/modules/calendar/who.ts';
import type { CalendarEvent } from '../server/modules/calendar/types.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { eventFaces } from '../client/src/wall/people/match.ts';
import { withChosen } from '../client/src/wall/views/week/WallWeek.tsx';

/**
 * Who is going (the Peters' build, "Option A"): a parent narrows an event at
 * the wall, the list is kept on the house's computer, and Google's copy is
 * never touched. Everyone, or nobody, puts the event back to the family's.
 */

function fresh() {
  const db = openDb(':memory:', allMigrations());
  seedUsers(db);
  return db;
}

const ALEX = userId('Alex');
const LEO = userId('Leo');
const EVENT = 'family:rugby@google';

function post(db: ReturnType<typeof fresh>, body: unknown, ip = '127.0.0.1') {
  return whoPanelApi({
    db,
    req: new Request('http://wall/api/panel/m/calendar/who', { method: 'POST' }),
    ip,
    method: 'POST',
    subPath: '/who',
    body: (async () => body) as never,
  });
}

function event(id: string): CalendarEvent {
  return { id, feed: 'family', title: 'Rugby', start: '2026-12-20T11:00:00Z', end: '2026-12-20T12:00:00Z', all_day: false } as unknown as CalendarEvent;
}

describe('who is going', () => {
  test('narrowing keeps the chosen people, in the family order', () => {
    const db = fresh();
    expect(setWho(db, EVENT, [LEO, ALEX], 1)).toEqual([ALEX, LEO]);
    expect(whoMap(db).get(EVENT)).toEqual([ALEX, LEO]);
    const [narrowed, untouched] = withWho(db, [event(EVENT), event('family:other@google')]);
    expect(narrowed!.who).toEqual([ALEX, LEO]);
    expect('who' in untouched!).toBe(false);
  });

  test('everyone, or nobody, puts the event back to the family', () => {
    const db = fresh();
    setWho(db, EVENT, [ALEX], 1);
    const everyone = db.query<{ id: string }, []>("SELECT id FROM users WHERE role <> 'guest'").all().map(({ id }) => id);
    expect(setWho(db, EVENT, everyone, 2)).toBeNull();
    expect(whoMap(db).size).toBe(0);
    setWho(db, EVENT, [ALEX], 3);
    expect(setWho(db, EVENT, [], 4)).toBeNull();
    expect(whoMap(db).size).toBe(0);
  });

  test('refuses strangers and anything that is not an event id', () => {
    const db = fresh();
    expect(() => setWho(db, EVENT, ['user_nobody'], 1)).toThrow();
    expect(() => setWho(db, 'not an id', [ALEX], 1)).toThrow();
    expect(whoMap(db).size).toBe(0);
  });

  test('the wall route writes from the house and audits; elsewhere it is not there', async () => {
    const saved = process.env.BURROW_WALL_NETS;
    process.env.BURROW_WALL_NETS = '127.0.0.1';
    try {
      const db = fresh();
      const ok = await post(db, { event: EVENT, people: [ALEX] });
      expect(ok!.status).toBe(200);
      expect(await ok!.json()).toEqual({ ok: true, who: [ALEX] });
      expect(db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'calendar.panel.who'").get()!.n).toBe(1);
      await expect(post(db, { event: EVENT, people: [LEO] }, '203.0.113.9')).rejects.toBeDefined();
      expect(whoMap(db).get(EVENT)).toEqual([ALEX]);
      await expect(post(db, { event: EVENT, people: 'Alex' })).rejects.toBeDefined();
    } finally {
      if (saved === undefined) delete process.env.BURROW_WALL_NETS;
      else process.env.BURROW_WALL_NETS = saved;
    }
  });

  test('exports by username and restores to the same people', () => {
    const db = fresh();
    expect(exportWho(db)).toEqual([]);
    setWho(db, EVENT, [ALEX, LEO], 5);
    const files = exportWho(db);
    expect(JSON.parse(files[0]!.content!)).toEqual({ who: [{ event: EVENT, people: ['alex', 'leo'], set_at: 5 }] });
    const again = fresh();
    restoreWho(again, files, peopleInDb(again));
    expect(whoMap(again).get(EVENT)).toEqual([ALEX, LEO]);
    expect(() => restoreWho(again, [{ path: 'calendar/who.json', content: '{"who":[{"event":"family:x","people":["ghost"],"set_at":1}]}' }], peopleInDb(again))).toThrow();
  });
});

describe('the faces follow who is going', () => {
  const people = [{ id: 'a', names: ['Alex'] }, { id: 'l', names: ['Leo'] }, { id: 'm', names: ['Maya'] }];

  test('the chosen people win over names in the title', () => {
    expect(eventFaces('Maya swimming', people, null, ['a', 'l'])).toEqual({ kind: 'people', ids: ['a', 'l'] });
    expect(eventFaces('Maya swimming', people, null, null)).toEqual({ kind: 'people', ids: ['m'] });
  });

  test('a choice made at the wall shows before the next read', () => {
    const data = { events: [{ id: EVENT, title: 'Rugby' }, { id: 'family:b', title: 'B' }] } as never;
    const out = withChosen(data, new Map([[EVENT, ['a']], ['family:b', null]])) as { events: { id: string; who?: string[] }[] };
    expect(out.events[0]!.who).toEqual(['a']);
    expect(out.events[1]!.who).toBeUndefined();
  });
});
