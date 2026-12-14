import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { COMPACT_H, COMPACT_W, compactScale, isSmallScreen } from '../client/src/wall/compact/compact.ts';
import { CompactHome } from '../client/src/wall/compact/CompactHome.tsx';
import { todoList } from '../client/src/wall/home/todo.ts';
import type { HubDayTodo } from '../client/src/api.ts';

/** The Peters' build (mockups approved 2026-12-14): the small-screen wall for a 7 or 8 inch tablet. */

describe('which screens are small', () => {
  test('a Fire 7 and a Fire HD 8 are small, either way up; a 10 inch tablet and a monitor are not', () => {
    expect(isSmallScreen(1024, 600)).toBe(true);
    expect(isSmallScreen(600, 1024)).toBe(true);
    expect(isSmallScreen(1280, 800)).toBe(true);
    expect(isSmallScreen(962, 601)).toBe(true);
    expect(isSmallScreen(1920, 1200)).toBe(false);
    expect(isSmallScreen(1920, 1080)).toBe(false);
    expect(isSmallScreen(1366, 1024)).toBe(false);
  });
  test('the small stage is drawn one to one on a Fire 7', () => {
    expect([COMPACT_W, COMPACT_H]).toEqual([1024, 600]);
    expect(compactScale(1024, 600)).toBe(1);
    expect(compactScale(1280, 800)).toBe(1.25);
  });
});

describe('the small home board', () => {
  const todo = (id: string, item: string, day: string | null, time: string | null = null): HubDayTodo => ({ id: id.padEnd(32, '0'), item, day, time, done: false, details: null });
  const todos = [todo('a', 'Return books', '2026-12-11'), todo('b', 'Garden', '2026-12-14', '09:00'), todo('c', 'Bed', '2026-12-17'), todo('d', 'MOT', null)];

  test('draws Today, To do and five doors', () => {
    const panel = { blocks: { hub: { configured: true, live: true, inbox: [{ id: 'x', item: 'Nativity', type: 'Calendar', from: null, when: null, details: null }], shopping: [], todos } } } as never;
    const html = renderToStaticMarkup(createElement(CompactHome, { panel, now: new Date('2026-12-14T15:00:00Z'), onDoor: () => {}, onNote: () => {} }));
    expect(html).toContain('aria-label="Today"');
    expect(html).toContain('aria-label="To do"');
    expect((html.match(/data-cw-door="/g) ?? []).length).toBe(5);
    expect(html).toContain('1 waiting');
    expect((html.match(/data-todo="/g) ?? []).length).toBe(4);
    expect(html).toContain('The calendar is not on the wall');
  });

  test('the small To-do card sizes its list by its own row heights', () => {
    const many = Array.from({ length: 12 }, (_, i) => todo(`m${i}`, `Job ${i}`, '2026-12-20'));
    const list = todoList(many, '2026-12-14', '09:00', (t) => t.done, 372, { row: 57, head: 34, more: 34 });
    const rows = list.sections.reduce((n, s) => n + s.rows.length, 0);
    expect(rows).toBe(5);
    expect(list.more).toBe(7);
  });
});
