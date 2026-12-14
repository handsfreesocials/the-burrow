/**
 * Who is going to an event (the Peters' build, 2026-12-14, "Option A").
 *
 * Every event starts as the whole family's. At the kitchen wall a parent can
 * take people off one event ("only Nic and Jonah go to rugby"), and the wall's
 * faces and its person filter then follow that list. The list is kept here on
 * the house's own computer, keyed by the event's id: Google's copy of the event
 * is never changed, so phones do not see it, by the family's choice.
 *
 * A row exists only for an event someone has narrowed. Ticking everyone back
 * on, or nobody at all, removes it, and the event is the family's again.
 */

import type { DB, Migration } from '../../db.ts';
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { exactKeys, fileText } from '../../lib/restore.ts';
import type { ExportFile, PanelApiCtx, RestorePeople } from '../../module.ts';
import type { CalendarEvent } from './types.ts';
import { wallNetsOnly } from './write/fence.ts';

export const READY: boolean = true;

export const MIGRATIONS: Migration[] = [
  {
    name: 'calendar/006_who.sql',
    sql: `CREATE TABLE IF NOT EXISTS calendar_event_who (
  event_id TEXT PRIMARY KEY,
  people TEXT NOT NULL,
  set_at INTEGER NOT NULL
);`,
  },
];

const FILE = 'calendar/who.json';
export const FILES: readonly string[] = [FILE];

/** An event's id as the wall knows it: `${feed}:${googleEventId}`. */
const EVENT_ID = /^(family|work):[^\s]{1,1024}$/;

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

/** The family's members, in their usual order: everyone an event can be for. */
function family(db: DB): string[] {
  // guests: already filters guests: hands out ids only, never a name, and skips guests by role
  return db
    .query<{ id: string }, []>("SELECT id FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, name")
    .all()
    .map(({ id }) => id);
}

function hasTable(db: DB): boolean {
  return !!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='calendar_event_who'").get();
}

/** Every narrowed event's people, by event id. */
export function whoMap(db: DB): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!hasTable(db)) return out;
  for (const row of db.query<{ event_id: string; people: string }, []>('SELECT event_id, people FROM calendar_event_who').all()) {
    try {
      const people = JSON.parse(row.people);
      if (Array.isArray(people) && people.every((p) => typeof p === 'string')) out.set(row.event_id, people);
    } catch { /* a bad row is the family's */ }
  }
  return out;
}

/** The events with `who` added where someone narrowed them; the rest stay exactly as they were. */
export function withWho<T extends CalendarEvent>(db: DB, events: T[]): T[] {
  const map = whoMap(db);
  if (!map.size) return events;
  const members = new Set(family(db));
  return events.map((event) => {
    const who = map.get(event.id)?.filter((id) => members.has(id));
    return who && who.length ? { ...event, who } : event;
  });
}

/**
 * Set who is going. Unknown ids are refused; the whole family, or nobody,
 * clears the row. Returns the people now kept, or null for the whole family.
 */
export function setWho(db: DB, eventId: string, people: readonly string[], at: number): string[] | null {
  if (!EVENT_ID.test(eventId)) throw badRequest('event must be an event id');
  const members = family(db);
  const chosen = members.filter((id) => people.includes(id));
  if (chosen.length !== new Set(people).size) throw badRequest('people must be family members');
  if (chosen.length === 0 || chosen.length === members.length) {
    db.query('DELETE FROM calendar_event_who WHERE event_id = ?').run(eventId);
    return null;
  }
  db.query(
    `INSERT INTO calendar_event_who (event_id, people, set_at) VALUES (?, ?, ?)
     ON CONFLICT(event_id) DO UPDATE SET people = excluded.people, set_at = excluded.set_at`,
  ).run(eventId, JSON.stringify(chosen), at);
  return chosen;
}

/** POST /api/panel/m/calendar/who {event, people}: the wall's tap on a face. Wall networks only. */
export async function whoPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.subPath !== '/who') return null;
  if (ctx.method !== 'POST') return null;
  if (!wallNetsOnly(ctx.ip)) throw notFound('no such panel route');
  const body = await ctx.body<unknown>();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('send {event, people}');
  const { event, people } = body as { event?: unknown; people?: unknown };
  if (typeof event !== 'string') throw badRequest('event must be an event id');
  if (!Array.isArray(people) || people.length > 50 || !people.every((p) => typeof p === 'string')) throw badRequest('people must be a list of ids');
  const kept = setWho(ctx.db, event, people as string[], Date.now());
  audit(ctx.db, PANEL_ACTOR, 'calendar.panel.who', event, { people: kept ?? 'family' });
  return json({ ok: true, who: kept });
}

/** `calendar/who.json`: each narrowed event by id, its people by username. No file while there are none. */
export function exportWho(db: DB): ExportFile[] {
  if (!hasTable(db)) return [];
  const names = new Map(
    // guests: export/restore/migration: durable export keeps each person's real username
    db.query<{ id: string; who: string }, []>('SELECT id, COALESCE(username, name) AS who FROM users').all().map(({ id, who }) => [id, who]),
  );
  const rows = db
    .query<{ event_id: string; people: string; set_at: number }, []>('SELECT event_id, people, set_at FROM calendar_event_who ORDER BY event_id')
    .all()
    .map((row) => ({ event: row.event_id, people: (JSON.parse(row.people) as string[]).map((id) => names.get(id) ?? id), set_at: row.set_at }));
  if (!rows.length) return [];
  return [{ path: FILE, content: `${JSON.stringify({ who: rows }, null, 2)}\n` }];
}

/** Reads exactly `calendar/who.json`; called inside the calendar's one restore transaction. */
export function restoreWho(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const content = fileText(files, FILE);
  if (content === undefined) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(`${FILE} must contain valid JSON`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !exactKeys(parsed as Record<string, unknown>, ['who'])) {
    throw new Error(`${FILE} must hold { who }`);
  }
  const list = (parsed as { who: unknown }).who;
  if (!Array.isArray(list)) throw new Error(`${FILE} must hold a list`);
  const insert = db.query('INSERT OR REPLACE INTO calendar_event_who (event_id, people, set_at) VALUES (?, ?, ?)');
  list.forEach((raw, index) => {
    const where = `${FILE} entry ${index}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !exactKeys(raw as Record<string, unknown>, ['event', 'people', 'set_at'])) throw new Error(`${where} is malformed`);
    const row = raw as { event: unknown; people: unknown; set_at: unknown };
    if (typeof row.event !== 'string' || !EVENT_ID.test(row.event)) throw new Error(`${where} has no event id`);
    if (!Array.isArray(row.people) || !row.people.length) throw new Error(`${where} names no one`);
    const ids = row.people.map((who) => people.byUsername(who) ?? people.byName(who));
    if (ids.some((id) => !id)) throw new Error(`${where} names someone who is not in the family`);
    if (typeof row.set_at !== 'number' || !Number.isFinite(row.set_at)) throw new Error(`${where} has no time`);
    insert.run(row.event, JSON.stringify(ids), row.set_at);
  });
}
