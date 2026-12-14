/**
 * The Peters' build (2026-12-14, approved mockup var/mockup-week-notes.html):
 * the strip under each day of the week, as on their paper calendar. It holds
 * the day's notes (the calendar's all-day events, opened with a tap) and its
 * to-dos (the family's "Day to-dos" list, ticked with a tap). A tick shows at
 * once and is written to the list through the Pi; if that fails it goes back.
 */
import { useState, type CSSProperties } from 'react';
import { api, type HubDayTodo } from '../../../api.ts';
import type { WeekModel } from './week.ts';
import { LONG_EVENT_DAYS } from '../month.ts';

/** One note in a day's strip: an all-day event (or one over several days), with its dates when it began before this week. */
export type NoteLine = { id: string; title: string; extra: string | null };

/** Every all-day thing on a column of the week: the bars that cross it, then those past the band's lanes. */
export function dayNotes(model: WeekModel, column: number): NoteLine[] {
  const bars = model.bars
    .filter((bar) => bar.from <= column && column <= bar.to)
    .map((bar) => ({ id: bar.id, title: bar.title, extra: bar.range && !bar.startsHere && bar.event.days.length >= LONG_EVENT_DAYS ? bar.range : null }));
  const rest = (model.bandMore[column]?.events ?? []).map((event) => ({ id: event.id, title: event.title, extra: null }));
  return [...bars, ...rest];
}
import './wall-week.css';

/** The day's to-dos, timed ones first in clock order, then the rest as written. */
export function dayTodos(todos: readonly HubDayTodo[], day: string): HubDayTodo[] {
  return todos.filter((todo) => todo.day === day);
}

/** '08:00' as the wall writes a time: '8 AM', '9:30 AM'. */
export function todoTime(time: string | null): string | null {
  if (!time) return null;
  const [h, m] = time.split(':').map(Number) as [number, number];
  const twelve = h % 12 || 12;
  return `${twelve}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

export type TodoTicks = {
  /** Whether a to-do shows ticked: the tap just made, else what the list last said. */
  done: (todo: HubDayTodo) => boolean;
  busy: (todo: HubDayTodo) => boolean;
  toggle: (todo: HubDayTodo) => void;
};

/** The ticks made on this wall since the last read, so a tap shows at once. */
export function useTodoTicks(): TodoTicks {
  const [made, setMade] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  return {
    done: (todo) => made.get(todo.id) ?? todo.done,
    busy: (todo) => busy.has(todo.id),
    toggle: (todo) => {
      const id = todo.id;
      const next = !(made.get(id) ?? todo.done);
      if (busy.has(id)) return;
      setMade((prev) => new Map(prev).set(id, next));
      setBusy((prev) => new Set(prev).add(id));
      void api.panelHub('todo', id, next ? 'tick' : 'untick')
        .then((res) => { if (!res.ok) setMade((prev) => new Map(prev).set(id, !next)); })
        .catch(() => setMade((prev) => new Map(prev).set(id, !next)))
        .finally(() => setBusy((prev) => { const out = new Set(prev); out.delete(id); return out; }));
    },
  };
}

/** At most this many lines fit the strip; the rest are counted. */
export const NOTES_SHOWN = 4;

export function DayNotes({ day, notes, todos, ticks, style, onOpen }: {
  day: string;
  notes: readonly NoteLine[];
  todos: readonly HubDayTodo[];
  ticks: TodoTicks;
  style: CSSProperties;
  onOpen: (id: string) => void;
}) {
  const lines = [
    ...todos.map((todo) => ({ kind: 'todo' as const, todo })),
    ...notes.map((note) => ({ kind: 'note' as const, note })),
  ];
  const shown = lines.slice(0, NOTES_SHOWN);
  const more = lines.length - shown.length;
  return (
    <section className="wall-week-notes" data-week-notes={day} style={style} aria-label="Notes and to-dos">
      <h4>Notes &amp; to-dos</h4>
      {shown.length === 0 ? <p className="wall-week-notes-none">Nothing written</p> : null}
      {shown.map((line) => {
        if (line.kind === 'todo') {
          const { todo } = line;
          const done = ticks.done(todo);
          const time = todoTime(todo.time);
          return (
            <button
              key={todo.id}
              type="button"
              className={`wall-week-todo${done ? ' is-done' : ''}`}
              data-week-todo={todo.id}
              aria-pressed={done}
              aria-label={`${done ? 'Untick' : 'Tick'} ${todo.item}${time ? ` at ${time}` : ''}`}
              disabled={ticks.busy(todo)}
              onClick={() => ticks.toggle(todo)}
            >
              <span className="wall-week-box" aria-hidden="true">{done ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}</span>
              <span className="wall-week-todo-words">{time ? <em>{time}</em> : null}<b>{todo.item}</b></span>
            </button>
          );
        }
        const { note } = line;
        return (
          <button key={note.id} type="button" className="wall-week-note" data-week-note={note.id} onClick={() => onOpen(note.id)}>
            <span className="wall-week-dot" aria-hidden="true" />
            <span>{note.title}{note.extra ? <small> · {note.extra}</small> : null}</span>
          </button>
        );
      })}
      {more > 0 ? <p className="wall-week-notes-more">+{more} more</p> : null}
    </section>
  );
}
