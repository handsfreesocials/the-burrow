import type { HubDayTodo } from '../../api.ts';
import { todoTime } from '../views/week/DayNotes.tsx';
import { houseTimeZone } from './header.ts';

/**
 * The home board's To-do card (the Peters' build, approved 2026-12-14): every
 * job in the family's "Day to-dos" list that still needs doing, in four
 * groups: Overdue, Today, Coming up, Any time. Today's ticked jobs stay, struck
 * through, so a tap can be seen and undone; other ticked jobs leave the list.
 * Pure, so the card renders the same on the server and in a test.
 */

export type TodoGroup = 'late' | 'today' | 'coming' | 'any';
export type TodoRow = { todo: HubDayTodo; group: TodoGroup; when: string | null; late: boolean };
export type TodoSection = { group: TodoGroup; label: string; rows: TodoRow[] };
export type TodoList = { sections: TodoSection[]; open: number; more: number };

export const TODO_LABELS: Readonly<Record<TodoGroup, string>> = { late: 'Overdue', today: 'Today', coming: 'Coming up', any: 'Any time' };

/** The room the card gives its rows, in px: its height less its padding, heading and foot. */
export const TODO_BUDGET = 520;
/** The "+N more" line's room, taken from the budget only when some rows do not fit. */
export const TODO_MORE_PX = 50;
export const TODO_ROW_PX = 65;
export const TODO_HEAD_PX = 37;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** '2026-12-17' reads 'Thu 17'. */
export function shortDayName(day: string): string {
  const at = new Date(`${day}T12:00:00Z`);
  return `${DAYS[at.getUTCDay()]} ${at.getUTCDate()}`;
}

/** The house's clock now, '15:13', for which of today's timed jobs are already late. */
export function houseClock(now: Date, zone: string = houseTimeZone()): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '00';
  return `${part('hour')}:${part('minute')}`;
}

const ORDER: readonly TodoGroup[] = ['late', 'today', 'coming', 'any'];

/** The heights a card draws its rows, group heads and "+N more" line at. */
export type TodoSizes = { row: number; head: number; more: number };
const BIG: TodoSizes = { row: TODO_ROW_PX, head: TODO_HEAD_PX, more: TODO_MORE_PX };

export function todoList(todos: readonly HubDayTodo[], today: string, clock: string, isDone: (todo: HubDayTodo) => boolean = (todo) => todo.done, budget = TODO_BUDGET, sizes: TodoSizes = BIG): TodoList {
  const rows: TodoRow[] = [];
  for (const todo of todos) {
    const done = isDone(todo);
    if (todo.day === null) {
      if (!done) rows.push({ todo, group: 'any', when: null, late: false });
    } else if (todo.day < today) {
      if (!done) rows.push({ todo, group: 'late', when: shortDayName(todo.day), late: true });
    } else if (todo.day === today) {
      rows.push({ todo, group: 'today', when: todoTime(todo.time), late: !done && todo.time !== null && todo.time < clock });
    } else if (!done) {
      rows.push({ todo, group: 'coming', when: shortDayName(todo.day), late: false });
    }
  }
  rows.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
  const all = fit(rows, budget, sizes);
  const shown = all.shown === rows.length ? all : fit(rows, budget - sizes.more, sizes);
  return { sections: shown.sections, open: rows.filter((row) => !isDone(row.todo)).length, more: rows.length - shown.shown };
}

function fit(rows: readonly TodoRow[], budget: number, sizes: TodoSizes): { sections: TodoSection[]; shown: number } {
  const sections: TodoSection[] = [];
  let used = 0;
  let shown = 0;
  for (const row of rows) {
    const last = sections[sections.length - 1];
    const cost = sizes.row + (last?.group === row.group ? 0 : sizes.head);
    if (used + cost > budget) break;
    used += cost;
    shown += 1;
    if (last?.group === row.group) last.rows.push(row);
    else sections.push({ group: row.group, label: TODO_LABELS[row.group], rows: [row] });
  }
  return { sections, shown };
}
