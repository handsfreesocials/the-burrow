/**
 * The family feed read from a calendar's private iCal address (the Peters'
 * build, 2026-12-14), as the no-Google-project way in.
 *
 * Google Calendar gives every calendar a "Secret address in iCal format": a
 * read-only link that needs no OAuth client and no refresh token. Set
 * BURROW_CAL_FAMILY_ICS_URL to it and the family feed reads that link instead
 * of the Google API. The wall can then show the calendar but not add to it;
 * the OAuth route stays the way to let the wall write.
 *
 * The file is turned into the same Google-shaped events `toRow` already reads,
 * one per occurrence inside the sync window: repeating events are expanded,
 * their moved and cancelled occurrences honoured, so everything downstream
 * (the mirror, the views, the wall) is unchanged.
 */

import ICAL from 'ical.js';
import { readIcsAddress, type GoogleEvent } from './google.ts';
import type { SyncWindow } from './sync.ts';

/** A repeating event yields at most this many occurrences per read. */
const MAX_OCCURRENCES = 500;

export class IcsError extends Error {}

/** Read the address. A failed read says why in words, never with the address in it (the link is a secret). */
export async function fetchIcs(url: string): Promise<string> {
  let reply: { status: number; text: string };
  try {
    reply = await readIcsAddress(url);
  } catch {
    throw new IcsError('the calendar link did not answer');
  }
  if (reply.status === 404 || reply.status === 403 || reply.status === 401) {
    throw new IcsError(`the calendar link was refused (${reply.status}); copy the secret iCal address again`);
  }
  if (reply.status < 200 || reply.status >= 300) throw new IcsError(`the calendar link answered ${reply.status}`);
  if (!reply.text.includes('BEGIN:VCALENDAR')) throw new IcsError('the calendar link did not send a calendar');
  return reply.text;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dateOnly = (t: ICAL.Time) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;

function when(t: ICAL.Time): { date?: string; dateTime?: string } {
  return t.isDate ? { date: dateOnly(t) } : { dateTime: t.toJSDate().toISOString() };
}

/** Does this occurrence touch the window? Dates against days, instants against instants. */
function inWindow(start: ICAL.Time, end: ICAL.Time, window: SyncWindow): boolean {
  if (start.isDate) {
    const from = dateOnly(start);
    const to = dateOnly(end); // exclusive
    return from <= window.toDay && to > window.fromDay;
  }
  const s = start.toJSDate().getTime();
  const e = end.toJSDate().getTime();
  return s < Date.parse(window.timeMax) && Math.max(s, e) >= Date.parse(window.timeMin);
}

function updatedOf(event: ICAL.Event): string | undefined {
  const value = event.component.getFirstPropertyValue('last-modified') ?? event.component.getFirstPropertyValue('dtstamp');
  return value instanceof ICAL.Time ? value.toJSDate().toISOString() : undefined;
}

function cancelled(event: ICAL.Event): boolean {
  const status = event.component.getFirstPropertyValue('status');
  return typeof status === 'string' && status.toUpperCase() === 'CANCELLED';
}

/** A Google event's own end rule: no end means an all-day event lasts its day, a timed one has no length. */
function endOf(start: ICAL.Time, end: ICAL.Time | null): ICAL.Time {
  if (end && end.compare(start) > 0) return end;
  const out = start.clone();
  if (start.isDate) out.day += 1;
  return out;
}

/**
 * Every occurrence inside the window, as the Google event `toRow` reads.
 * Ids are the event's UID, with the occurrence's start added for a repeating one.
 */
export function eventsFromIcs(text: string, window: SyncWindow): GoogleEvent[] {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new IcsError('the calendar link sent a file that could not be read');
  }

  // Zones first, so a TZID start reads as that zone's time.
  for (const zone of root.getAllSubcomponents('vtimezone')) {
    const tz = new ICAL.Timezone(zone);
    if (!ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.register(zone);
  }

  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const component of root.getAllSubcomponents('vevent')) {
    const event = new ICAL.Event(component);
    if (!event.uid || !event.startDate) continue;
    if (event.isRecurrenceException()) exceptions.push(event);
    else masters.set(event.uid, event);
  }
  const orphans: ICAL.Event[] = [];
  for (const ex of exceptions) {
    const master = masters.get(ex.uid);
    if (master && master.isRecurring()) master.relateException(ex);
    else orphans.push(ex);
  }

  const out: GoogleEvent[] = [];
  const windowEnd = ICAL.Time.fromJSDate(new Date(window.timeMax), true);

  const push = (source: ICAL.Event, id: string, start: ICAL.Time, end: ICAL.Time) => {
    if (cancelled(source)) return;
    if (!inWindow(start, end, window)) return;
    out.push({
      id,
      status: 'confirmed',
      summary: source.summary ?? undefined,
      location: source.location ?? undefined,
      updated: updatedOf(source),
      start: when(start),
      end: when(end),
    } as GoogleEvent);
  };

  for (const event of masters.values()) {
    if (!event.isRecurring()) {
      push(event, event.uid, event.startDate, endOf(event.startDate, event.endDate));
      continue;
    }
    const it = event.iterator();
    let next: ICAL.Time | null;
    let count = 0;
    while ((next = it.next()) && count < MAX_OCCURRENCES) {
      if (next.compare(windowEnd) >= 0) break;
      const detail = event.getOccurrenceDetails(next);
      const start = detail.startDate;
      const end = endOf(start, detail.endDate);
      const stamp = next.isDate ? dateOnly(next).replace(/-/g, '') : next.toJSDate().toISOString().replace(/[-:]|\.\d{3}/g, '');
      push(detail.item, `${event.uid}_${stamp}`, start, end);
      count += 1;
    }
  }
  // A moved occurrence whose series is not in the file still stands on its own.
  for (const ex of orphans) push(ex, `${ex.uid}_${ex.recurrenceId?.toString() ?? ''}`, ex.startDate, endOf(ex.startDate, ex.endDate));

  return out;
}
