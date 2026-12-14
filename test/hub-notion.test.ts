import { describe, expect, test } from 'bun:test';
import { dayAndTime, hubConfig, inboxFrom, pageId, shoppingFrom, todosFrom } from '../server/modules/hub/notion.ts';

const t = (s: string) => ({ type: 'title', title: [{ plain_text: s }] });
const sel = (s: string) => ({ type: 'select', select: { name: s } });

describe('the Family Hub reads Notion', () => {
  test('it is set up only with a token and two database ids', () => {
    expect(hubConfig({})).toBeNull();
    expect(hubConfig({ BURROW_NOTION_TOKEN: 'x', BURROW_NOTION_INBOX_DB: 'nope', BURROW_NOTION_SHOPPING_DB: '435331cc3b8e81aea144f7e1737f8ccf' })).toBeNull();
    expect(hubConfig({ BURROW_NOTION_TOKEN: 'x', BURROW_NOTION_INBOX_DB: '435331cc-3b8e-81fa-867e-e7346d8f7f3b', BURROW_NOTION_SHOPPING_DB: '435331cc3b8e81aea144f7e1737f8ccf' }))
      .toEqual({ token: 'x', inboxDb: '435331cc3b8e81fa867ee7346d8f7f3b', shoppingDb: '435331cc3b8e81aea144f7e1737f8ccf', todosDb: null });
  });
  test('waiting items keep their words, type, sender and date; untitled pages are dropped', () => {
    const items = inboxFrom([
      { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', properties: { Item: t("Jonah's nativity"), Type: sel('Calendar'), From: sel('Beth WhatsApp'), When: { type: 'date', date: { start: '2026-12-18T14:00:00' } } } },
      { id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2', properties: { Item: t(''), Type: sel('Shopping') } },
      { id: 'bad', properties: { Item: t('x') } },
    ]);
    expect(items).toEqual([{ id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', item: "Jonah's nativity", type: 'Calendar', from: 'Beth WhatsApp', when: '2026-12-18T14:00:00', details: null }]);
  });
  test('shopping items keep their aisle', () => {
    expect(shoppingFrom([{ id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1', properties: { Item: t('Milk'), Aisle: sel('Fridge') } }]))
      .toEqual([{ id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1', item: 'Milk', aisle: 'Fridge' }]);
  });
  test('only a Notion page id is taken back from the wall', () => {
    expect(pageId('../../etc')).toBeNull();
    expect(pageId('BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBB1')).toBe('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1');
  });
});

describe('a failed Notion read says why', () => {
  const cfg = { token: 't', inboxDb: 'a'.repeat(32), shoppingDb: 'b'.repeat(32), todosDb: null };
  const answering = (status: number) => (async () => new Response('{}', { status })) as unknown as typeof fetch;

  test('a refused key, an unshared page and a dead line each get their own reason', async () => {
    const { refreshHub, held } = await import('../server/modules/hub/notion.ts');
    const quiet = console.warn; console.warn = () => {};
    try {
      for (const [status, words] of [[401, 'refused the key'], [404, 'Add the connection'], [503, 'not answering']] as const) {
        held.view = null; held.triedAt = null; held.ok = false; held.problem = null;
        await refreshHub(cfg, () => 0, answering(status));
        expect(held.ok).toBe(false);
        expect(String(held.problem)).toContain(words);
      }
    } finally { console.warn = quiet; }
  });

  test('a good read clears the reason', async () => {
    const { refreshHub, held } = await import('../server/modules/hub/notion.ts');
    held.problem = 'Notion is not answering right now.';
    const ok = (async () => new Response(JSON.stringify({ results: [] }), { status: 200 })) as unknown as typeof fetch;
    await refreshHub(cfg, () => 0, ok);
    expect(held.ok).toBe(true);
    expect(held.problem).toBeNull();
  });
});

describe('day to-dos', () => {
  test('a dated to-do lands on its day; a timed one keeps its London clock, even across midnight UTC', () => {
    expect(dayAndTime('2026-12-17', 'Europe/London')).toEqual({ day: '2026-12-17', time: null });
    expect(dayAndTime('2026-12-14T08:00:00.000+00:00', 'Europe/London')).toEqual({ day: '2026-12-14', time: '08:00' });
    expect(dayAndTime('2026-07-01T23:30:00.000+00:00', 'Europe/London')).toEqual({ day: '2026-07-02', time: '00:30' });
  });
  test('to-dos come back by day, timed first, ticked ones kept with their tick; undated ones last, as any-time jobs', () => {
    const page = (id: string, item: string, start: string | null, done = false) => ({
      id, properties: { Item: t(item), Done: { type: 'checkbox', checkbox: done }, Date: { type: 'date', date: start ? { start } : null } },
    });
    const todos = todosFrom([
      page('c'.repeat(32), 'ASDA Xmas bed', '2026-12-17'),
      page('d'.repeat(32), 'Garden + BBQ area', '2026-12-14T09:00:00.000+00:00'),
      page('e'.repeat(32), 'Reindeer', '2026-12-14T08:00:00.000+00:00', true),
      page('f'.repeat(32), 'Some day', null),
    ], 'Europe/London');
    expect(todos.map((x) => [x.day, x.time, x.item, x.done])).toEqual([
      ['2026-12-14', '08:00', 'Reindeer', true],
      ['2026-12-14', '09:00', 'Garden + BBQ area', false],
      ['2026-12-17', null, 'ASDA Xmas bed', false],
      [null, null, 'Some day', false],
    ]);
  });
  test('the to-do list is optional: set, it is read', () => {
    expect(hubConfig({ BURROW_NOTION_TOKEN: 'x', BURROW_NOTION_INBOX_DB: 'a'.repeat(32), BURROW_NOTION_SHOPPING_DB: 'b'.repeat(32), BURROW_NOTION_TODOS_DB: '436331cc3b8e81f89445c5f338bfcf46' })?.todosDb)
      .toBe('436331cc3b8e81f89445c5f338bfcf46');
  });
});

describe('the hub\'s wall taps', () => {
  test('answer only the house\'s own networks', async () => {
    const { hub } = await import('../server/modules/hub/index.ts');
    const saved = { nets: process.env.BURROW_WALL_NETS, token: process.env.BURROW_NOTION_TOKEN };
    process.env.BURROW_WALL_NETS = '127.0.0.1';
    delete process.env.BURROW_NOTION_TOKEN;
    try {
      const tap = (ip: string) => hub.panelApi!({
        db: null as never,
        req: new Request('http://wall/x', { method: 'POST' }),
        ip,
        method: 'POST',
        subPath: `/todo/${'a'.repeat(32)}/tick`,
        body: (async () => ({})) as never,
      });
      expect((await tap('203.0.113.9'))!.status).toBe(404);
      // From the house it gets as far as asking for Notion, which this test has not set.
      expect((await tap('127.0.0.1'))!.status).toBe(409);
    } finally {
      if (saved.nets === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = saved.nets;
      if (saved.token !== undefined) process.env.BURROW_NOTION_TOKEN = saved.token;
    }
  });
});
