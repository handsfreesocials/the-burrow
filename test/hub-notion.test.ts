import { describe, expect, test } from 'bun:test';
import { hubConfig, inboxFrom, pageId, shoppingFrom } from '../server/modules/hub/notion.ts';

const t = (s: string) => ({ type: 'title', title: [{ plain_text: s }] });
const sel = (s: string) => ({ type: 'select', select: { name: s } });

describe('the Family Hub reads Notion', () => {
  test('it is set up only with a token and two database ids', () => {
    expect(hubConfig({})).toBeNull();
    expect(hubConfig({ BURROW_NOTION_TOKEN: 'x', BURROW_NOTION_INBOX_DB: 'nope', BURROW_NOTION_SHOPPING_DB: '435331cc3b8e81aea144f7e1737f8ccf' })).toBeNull();
    expect(hubConfig({ BURROW_NOTION_TOKEN: 'x', BURROW_NOTION_INBOX_DB: '435331cc-3b8e-81fa-867e-e7346d8f7f3b', BURROW_NOTION_SHOPPING_DB: '435331cc3b8e81aea144f7e1737f8ccf' }))
      .toEqual({ token: 'x', inboxDb: '435331cc3b8e81fa867ee7346d8f7f3b', shoppingDb: '435331cc3b8e81aea144f7e1737f8ccf' });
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
  const cfg = { token: 't', inboxDb: 'a'.repeat(32), shoppingDb: 'b'.repeat(32) };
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
