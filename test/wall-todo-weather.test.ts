import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HubDayTodo, MapWeather } from '../client/src/api.ts';
import { houseClock, shortDayName, todoList, TODO_BUDGET } from '../client/src/wall/home/todo.ts';
import { TodoCard } from '../client/src/wall/home/TodoCard.tsx';
import { MIN_HOURS, sheetHours, weatherSummary } from '../client/src/wall/weather/hours.ts';

/** The Peters' build (mockups approved 2026-12-14): the home board's To-do card and today's weather, hour by hour. */

const todo = (id: string, item: string, day: string | null, time: string | null = null, done = false): HubDayTodo =>
  ({ id: id.padEnd(32, '0'), item, day, time, done, details: null });

describe('the To-do card', () => {
  const todos = [
    todo('a', 'Return library books', '2026-12-11'),
    todo('b', 'Old and done', '2026-12-10', null, true),
    todo('c', 'Reindeer', '2026-12-14', '08:00', true),
    todo('d', 'Garden + BBQ area', '2026-12-14', '09:00'),
    todo('f', 'ASDA Xmas bed', '2026-12-17'),
    todo('g', 'Done later', '2026-12-18', null, true),
    todo('h', 'Book the MOT', null),
  ];

  test('groups every open job: overdue, today, coming up, any time', () => {
    const list = todoList(todos, '2026-12-14', '15:13');
    expect(list.sections.map((s) => [s.label, s.rows.map((r) => r.todo.item)])).toEqual([
      ['Overdue', ['Return library books']],
      ['Today', ['Reindeer', 'Garden + BBQ area']],
      ['Coming up', ['ASDA Xmas bed']],
      ['Any time', ['Book the MOT']],
    ]);
    // Today's ticked job stays to be seen; it does not count as open.
    expect(list.open).toBe(4);
    expect(list.more).toBe(0);
  });

  test('names the day for jobs on other days, the time for today, and marks what is late', () => {
    const rows = todoList(todos, '2026-12-14', '15:13').sections.flatMap((s) => s.rows);
    const by = (item: string) => rows.find((row) => row.todo.item === item)!;
    expect(by('Return library books')).toMatchObject({ when: 'Fri 11', late: true });
    expect(by('Reindeer')).toMatchObject({ when: '8 AM', late: false });
    expect(by('Garden + BBQ area')).toMatchObject({ when: '9 AM', late: true });
    expect(todoList([todo('e', 'Bins', '2026-12-14', '18:00')], '2026-12-14', '15:13').sections[0]!.rows[0]).toMatchObject({ when: '6 PM', late: false });
    expect(by('ASDA Xmas bed')).toMatchObject({ when: 'Thu 17', late: false });
    expect(by('Book the MOT').when).toBeNull();
    expect(shortDayName('2026-12-25')).toBe('Fri 25');
    expect(houseClock(new Date('2026-07-01T14:05:00Z'), 'Europe/London')).toBe('15:05');
  });

  test('a long list keeps to its room and says how many more, with room for that line', () => {
    const many = Array.from({ length: 20 }, (_, i) => todo(`m${i}`, `Job ${i}`, '2026-12-20'));
    const list = todoList(many, '2026-12-14', '09:00');
    const rows = list.sections.reduce((n, s) => n + s.rows.length, 0);
    expect(rows).toBeGreaterThan(3);
    expect(rows + list.more).toBe(20);
    expect(37 + rows * 65).toBeLessThanOrEqual(TODO_BUDGET - 50);
  });

  test('renders tick rows, the empty words, and the not-connected words', () => {
    const now = new Date('2026-12-14T15:13:00Z');
    const html = renderToStaticMarkup(createElement(TodoCard, { hub: { configured: true, live: true, inbox: [], shopping: [], todos }, now }));
    expect(html).toContain('data-wall-card="tasks"');
    expect(html).toContain('4 open');
    expect((html.match(/data-todo="/g) ?? []).length).toBe(5);
    expect(html).toContain('aria-pressed="true"');
    const empty = renderToStaticMarkup(createElement(TodoCard, { hub: { configured: true, live: true, inbox: [], shopping: [], todos: [] }, now }));
    expect(empty).toContain('Nothing to do');
    expect(renderToStaticMarkup(createElement(TodoCard, { hub: { configured: false }, now }))).toContain('No to-do list yet');
  });
});

describe('today\'s weather, hour by hour', () => {
  const hours = Array.from({ length: 30 }, (_, i) => ({
    at: new Date(Date.UTC(2026, 11, 14, 14 + i)).toISOString(),
    condition: 'rainy',
    temperature: 6 - i * 0.3,
    rain: [20, 35, 70, 85, 80, 60, 35, 20, 10][i] ?? 5,
    wind: 12 + (i === 4 ? 6 : 0),
    gust: 22 + (i === 4 ? 14 : 0),
  }));
  const weather = { now: null, forecast: [], forecast_at: null, hours } as MapWeather;

  test('runs from this hour to midnight, at least eight hours', () => {
    const shown = sheetHours(weather, new Date('2026-12-14T15:20:00Z'), 'Europe/London');
    expect(shown[0]).toMatchObject({ label: '3 PM', now: true });
    expect(shown.at(-1)!.label).toBe('11 PM');
    const late = sheetHours(weather, new Date('2026-12-14T22:10:00Z'), 'Europe/London');
    expect(late).toHaveLength(MIN_HOURS);
    expect(late[1]!.label).toBe('11 PM');
    expect(late[2]!.label).toBe('12 AM');
    expect(sheetHours(undefined, new Date())).toEqual([]);
  });

  test('says it in one line', () => {
    const shown = sheetHours(weather, new Date('2026-12-14T15:20:00Z'), 'Europe/London');
    expect(weatherSummary(shown)).toBe('6° now. Rain likely 4 PM to 7 PM. Windiest around 6 PM, gusts to 36 mph.');
    const dry = shown.map((hour) => ({ ...hour, rain: 5, gust: null }));
    expect(weatherSummary(dry)).toBe('6° now. Dry.');
  });
});
