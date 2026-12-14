import { useMemo, useRef, useState } from 'react';
import { api, type CalendarEvent } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { addDays, wallToday } from '../views/month.ts';
import { buildWeek, clockWords, rangeClock, weekOf, type WeekModel, type WeekPart } from '../views/week/week.ts';
import { useWallWeek, withChosen, WhoPicker } from '../views/week/WallWeek.tsx';
import { dayNotes, dayTodos, todoTime, useTodoTicks } from '../views/week/DayNotes.tsx';
import { eventFaces } from '../people/match.ts';
import { useWallPeople } from '../people/faces.tsx';
import { houseTimeZone } from '../home/header.ts';
import './wall-compact.css';

/**
 * The small-screen week: three days at a time (mockup var/mockup-fire7-week.html),
 * from today, moved three days by the arrows or a swipe. Each day keeps its
 * timed events, and its notes and to-dos underneath. A tap on an event opens
 * it, with who's going. It reads the same week answers as the big Week page:
 * the week the first day is in, and the next when the three days cross into it.
 */

export const COMPACT_DAYS = 3;
/** The hours drawn: 7 AM to 9 PM, as the big week; events outside them say so in the day's notes. */
const HOURS = { from: 7 * 60, to: 21 * 60 };
const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

type Placed = { part: WeekPart; lane: number; lanes: number };

/** Side by side where events overlap: each takes the first free lane, and a cluster shares its width. */
function placeDay(parts: readonly WeekPart[]): Placed[] {
  const sorted = [...parts].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const close = () => { const n = Math.max(1, ...cluster.map((p) => p.lane + 1)); for (const p of cluster) p.lanes = n; out.push(...cluster); cluster = []; };
  for (const part of sorted) {
    if (part.start >= clusterEnd && cluster.length) close();
    const used = new Set(cluster.filter((p) => p.part.end > part.start).map((p) => p.lane));
    let lane = 0;
    while (used.has(lane)) lane += 1;
    cluster.push({ part, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, part.end);
  }
  if (cluster.length) close();
  return out;
}

function dayIn(models: readonly WeekModel[], day: string): { model: WeekModel; column: number } | null {
  for (const model of models) {
    const column = model.days.findIndex((head) => head.day === day);
    if (column >= 0) return { model, column };
  }
  return null;
}

export function CompactWeek({ panel, now, onHome, onMonth }: { panel: WallPanel | null; now: Date; onHome: () => void; onMonth: () => void }) {
  const at = now.getTime();
  const today = wallToday(at);
  const [start, setStart] = useState(today);
  const people = useWallPeople();
  const weekA = weekOf(start);
  const weekB = weekOf(addDays(start, COMPACT_DAYS - 1));
  const readA = useWallWeek(weekA);
  const readB = useWallWeek(weekB);
  const [chosen, setChosen] = useState<ReadonlyMap<string, string[] | null>>(new Map());
  const dataA = useMemo(() => withChosen(readA.data, chosen), [readA.data, chosen]);
  const dataB = useMemo(() => withChosen(readB.data, chosen), [readB.data, chosen]);
  const models = [
    buildWeek({ from: weekA, data: dataA, now: at, failed: readA.failed, person: null, people }),
    ...(weekB === weekA ? [] : [buildWeek({ from: weekB, data: dataB, now: at, failed: readB.failed, person: null, people })]),
  ];
  const hub = panel?.blocks.hub;
  const todos = hub?.configured ? hub.todos ?? [] : [];
  const ticks = useTodoTicks();
  const [open, setOpen] = useState<{ event: CalendarEvent; day: string; part: WeekPart | null } | null>(null);
  const swipe = useRef<number | null>(null);
  const days = Array.from({ length: COMPACT_DAYS }, (_, i) => addDays(start, i));
  const move = (by: number) => { setStart((day) => addDays(day, by)); setOpen(null); };

  const choose = (event: CalendarEvent, who: string[]) => {
    const all = who.length === 0 || who.length >= people.length;
    const before = chosen.has(event.id) ? chosen.get(event.id)! : (event.who ?? null);
    setChosen((prev) => new Map(prev).set(event.id, all ? null : who));
    setOpen((current) => current && current.event.id === event.id ? { ...current, event: { ...current.event, who: all ? undefined : who } } : current);
    void api.panelCalendarWho(event.id, who).catch(() => setChosen((prev) => new Map(prev).set(event.id, before)));
  };

  const first = new Date(`${days[0]}T12:00:00Z`), last = new Date(`${days[COMPACT_DAYS - 1]}T12:00:00Z`);
  const title = `${DAY_NAMES[first.getUTCDay()]!.slice(0, 1)}${DAY_NAMES[first.getUTCDay()]!.slice(1).toLowerCase()} ${first.getUTCDate()} – ${DAY_NAMES[last.getUTCDay()]!.slice(0, 1)}${DAY_NAMES[last.getUTCDay()]!.slice(1).toLowerCase()} ${last.getUTCDate()}`;
  const span = HOURS.to - HOURS.from;
  const pct = (minutes: number) => `${(Math.min(Math.max(minutes, HOURS.from), HOURS.to) - HOURS.from) / span * 100}%`;
  const nowMinutes = (() => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: houseTimeZone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    return Number(parts.find((p) => p.type === 'hour')?.value ?? 0) * 60 + Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  })();

  return (
    <div className="cw-week" data-compact="week"
      onPointerDown={(e) => { swipe.current = e.clientX; }}
      onPointerUp={(e) => {
        const from = swipe.current; swipe.current = null;
        if (from === null || open) return;
        const dx = e.clientX - from;
        if (Math.abs(dx) > 80) move(dx < 0 ? COMPACT_DAYS : -COMPACT_DAYS);
      }}>
      <div className="cw-wbar">
        <button type="button" className="cw-btn" data-cw-home="" onClick={onHome}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M30 10L16 24l14 14" /></svg>Home
        </button>
        <button type="button" className="cw-btn cw-arrow" aria-label="The three days before" data-cw-prev="" onClick={() => move(-COMPACT_DAYS)}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M30 8L14 24l16 16" /></svg>
        </button>
        <div className="cw-wtitle">{title}<small>Swipe for more days</small></div>
        <button type="button" className="cw-btn cw-arrow" aria-label="The next three days" data-cw-next="" onClick={() => move(COMPACT_DAYS)}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M18 8l16 16-16 16" /></svg>
        </button>
        <button type="button" className={`cw-btn${start === today ? ' is-on' : ''}`} data-cw-today="" onClick={() => { setStart(today); setOpen(null); }}>Today</button>
        <button type="button" className="cw-btn" data-cw-month="" onClick={onMonth}>Month</button>
      </div>

      <div className="cw-grid">
        <div />
        {days.map((day, i) => {
          const date = new Date(`${day}T12:00:00Z`);
          return (
            <div key={`h${day}`} className={`cw-dh${day === today ? ' is-today' : ''}`} data-weekday={(date.getUTCDay() + 6) % 7} data-cw-day={day} style={{ gridColumn: i + 2 }}>
              {DAY_NAMES[date.getUTCDay()]} <b>{date.getUTCDate()}</b>
            </div>
          );
        })}
        <div className="cw-gutter">
          {Array.from({ length: span / 120 }, (_, i) => HOURS.from + i * 120).map((m) => (
            <span key={m} style={{ top: pct(m) }}>{(Math.floor(m / 60) + 11) % 12 + 1} {m < 720 ? 'AM' : 'PM'}</span>
          ))}
        </div>
        {days.map((day) => {
          const found = dayIn(models, day);
          const placed = found ? placeDay(found.model.timed[found.column] ?? []) : [];
          const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
          return (
            <div key={`c${day}`} className="cw-col" data-weekday={weekday}>
              {Array.from({ length: span / 60 + 1 }, (_, i) => <i key={i} className="cw-hl" style={{ top: pct(HOURS.from + i * 60) }} />)}
              {placed.map(({ part, lane, lanes }) => {
                const short = part.end - part.start <= 75;
                return (
                  <button key={`${part.id}@${part.day}`} type="button" className={`cw-blk${short ? ' is-short' : ''}${part.work ? ' is-work' : ''}`} data-cw-event={part.id}
                    style={{ top: pct(part.start), height: `calc(${pct(part.end)} - ${pct(part.start)})`, left: `calc(${(lane / lanes) * 100}% + 4px)`, width: `calc(${100 / lanes}% - 8px)` }}
                    aria-label={`${rangeClock(part.start, part.end)}: ${part.event.title}`}
                    onClick={() => setOpen({ event: part.event, day, part })}>
                    {short
                      ? <b><i>{clockWords(part.start)}</i> {part.event.title}</b>
                      : <><i>{rangeClock(part.start, part.end)}</i><b>{part.event.title}</b></>}
                  </button>
                );
              })}
              {day === today && nowMinutes >= HOURS.from && nowMinutes <= HOURS.to ? <i className="cw-now" style={{ top: pct(nowMinutes) }} /> : null}
            </div>
          );
        })}
        <div />
        {days.map((day) => {
          const found = dayIn(models, day);
          const notes = found ? dayNotes(found.model, found.column) : [];
          const outside = found ? [found.model.earlier[found.column], found.model.later[found.column]].filter((line) => line !== null) : [];
          const jobs = dayTodos(todos, day);
          const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
          return (
            <section key={`n${day}`} className="cw-notes" data-weekday={weekday} aria-label="Notes and to-dos">
              <h4>Notes &amp; to-dos</h4>
              {jobs.map((todo) => {
                const done = ticks.done(todo);
                const time = todoTime(todo.time);
                return (
                  <button key={todo.id} type="button" className={`cw-nt${done ? ' is-done' : ''}`} data-todo={todo.id} aria-pressed={done} disabled={ticks.busy(todo)} onClick={() => ticks.toggle(todo)}>
                    <span className="cw-box" aria-hidden="true">{done ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}</span>
                    <span>{time ? `${time} ` : ''}{todo.item}</span>
                  </button>
                );
              })}
              {notes.map((note) => <p key={note.id} className="cw-nn">{note.title}{note.extra ? <em> · {note.extra}</em> : null}</p>)}
              {outside.map((line) => line ? (
                <button key={`o${line.first.id}`} type="button" className="cw-nn cw-outside" onClick={() => setOpen({ event: line.first.event, day, part: line.first })}>
                  {rangeClock(line.first.start, line.first.end)} {line.first.event.title}{line.more ? ` +${line.more}` : ''}
                </button>
              ) : null)}
              {!jobs.length && !notes.length && !outside.length ? <p className="cw-none">Nothing written</p> : null}
            </section>
          );
        })}
      </div>

      {open ? (
        <>
          <button type="button" className="wall-wxs-scrim" aria-label="Close this event" tabIndex={-1} onClick={() => setOpen(null)} />
          <div className="cw-sheet cw-event" role="dialog" aria-modal="true" aria-label={open.event.title} data-cw-sheet={open.event.id}>
            <div className="cw-sheet-head">
              <div>
                <p className="cw-over">{new Date(`${open.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</p>
                <h2>{open.event.title}</h2>
              </div>
              <button type="button" className="cw-close" data-cw-close="" autoFocus onClick={() => setOpen(null)}>Close</button>
            </div>
            <p className="cw-fact"><span>When</span>{open.part ? rangeClock(open.part.start, open.part.end) : 'All day'}</p>
            {open.event.location ? <p className="cw-fact"><span>Where</span>{open.event.location}</p> : null}
            {people.length ? (
              <div className="cw-who">
                <span>Who's going</span>
                <WhoPicker faces={eventFaces(open.event.title, people, null, open.event.who)} people={people} onPick={(who) => choose(open.event, who)} />
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
