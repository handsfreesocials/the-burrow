/**
 * The Family Hub's Notion side: the "Wall inbox" and "Shopping" databases in
 * the family's Notion (page "Family Hub"). The Pi reads both and writes back
 * the wall's taps. Notion is the one home for both lists, so nothing here is
 * stored on the Pi: the copy below is in memory and read again every minute.
 *
 * Config (.env): BURROW_NOTION_TOKEN (an internal integration's secret, with
 * the integration connected to the Family Hub page), BURROW_NOTION_INBOX_DB and
 * BURROW_NOTION_SHOPPING_DB (the two database ids).
 */

export const NOTION_VERSION = '2022-06-28';
/** How often the lists are read again while the wall is read. */
export const HUB_EVERY_MS = 60_000;
/** After a failed read, the next try waits this long. */
export const HUB_RETRY_MS = 30_000;

export type HubConfig = { token: string; inboxDb: string; shoppingDb: string; todosDb: string | null };

export type InboxItem = {
  id: string;
  item: string;
  type: 'Calendar' | 'Shopping' | 'Chore' | 'Note' | null;
  from: string | null;
  when: string | null;
  details: string | null;
};
export type ShoppingItem = { id: string; item: string; aisle: string | null };
/** A to-do for one day: shown at the bottom of that day, ticked on the wall or in Notion. */
export type DayTodo = {
  id: string;
  item: string;
  /** The family's own day, YYYY-MM-DD in BURROW_TZ, or null for a job with no day ("any time"). */
  day: string | null;
  /** '08:00' when a time was given, else null. */
  time: string | null;
  done: boolean;
  details: string | null;
};

export type HubView = {
  /** False when Notion has not been read yet, or the last read failed and nothing is held. */
  live: boolean;
  inbox: InboxItem[];
  shopping: ShoppingItem[];
  /** The day to-dos from a week back to six weeks on, done ones included; empty when no to-do list is set. */
  todos: DayTodo[];
};

const ID = /^[0-9a-f]{32}$/;
const normId = (raw: string | undefined): string | null => {
  const id = raw?.trim().replace(/-/g, '').toLowerCase();
  return id && ID.test(id) ? id : null;
};

/** The hub's settings, or null while it is not set up (the card then says how). */
export function hubConfig(env: Record<string, string | undefined> = process.env): HubConfig | null {
  const token = env.BURROW_NOTION_TOKEN?.trim();
  const inboxDb = normId(env.BURROW_NOTION_INBOX_DB);
  const shoppingDb = normId(env.BURROW_NOTION_SHOPPING_DB);
  if (!token || !inboxDb || !shoppingDb) return null;
  return { token, inboxDb, shoppingDb, todosDb: normId(env.BURROW_NOTION_TODOS_DB) };
}

/** A Notion page id as the wall may send it back: 32 hex digits, dashes allowed. */
export function pageId(raw: unknown): string | null {
  return typeof raw === 'string' ? normId(raw) : null;
}

// ---------------------------------------------------------------- reading Notion's answers

const plain = (rich: unknown): string =>
  Array.isArray(rich) ? rich.map((r) => (r && typeof r.plain_text === 'string' ? r.plain_text : '')).join('') : '';

function title(props: Record<string, any>): string {
  for (const p of Object.values(props)) if (p && p.type === 'title') return plain(p.title).trim();
  return '';
}

const select = (p: any): string | null => (p && p.type === 'select' && p.select && typeof p.select.name === 'string' ? p.select.name : null);
const TYPES = new Set(['Calendar', 'Shopping', 'Chore', 'Note']);

export function inboxFrom(results: unknown): InboxItem[] {
  if (!Array.isArray(results)) return [];
  const out: InboxItem[] = [];
  for (const page of results) {
    const id = normId(page?.id);
    const props = page?.properties;
    if (!id || !props || typeof props !== 'object') continue;
    const item = title(props);
    if (!item) continue;
    const type = select(props.Type);
    const when = props.When?.type === 'date' && typeof props.When.date?.start === 'string' ? props.When.date.start : null;
    const details = props.Details?.type === 'rich_text' ? plain(props.Details.rich_text).trim() || null : null;
    out.push({ id, item: item.slice(0, 200), type: type && TYPES.has(type) ? (type as InboxItem['type']) : null, from: select(props.From), when, details });
  }
  return out;
}

export function shoppingFrom(results: unknown): ShoppingItem[] {
  if (!Array.isArray(results)) return [];
  const out: ShoppingItem[] = [];
  for (const page of results) {
    const id = normId(page?.id);
    const props = page?.properties;
    if (!id || !props || typeof props !== 'object') continue;
    const item = title(props);
    if (!item) continue;
    out.push({ id, item: item.slice(0, 120), aisle: select(props.Aisle) });
  }
  return out;
}

const zone = (): string => process.env.BURROW_TZ?.trim() || 'Europe/London';

/** A day key and clock in the family's zone for a Notion date start ('2026-12-14' or an instant). */
export function dayAndTime(start: string, tz: string = zone()): { day: string; time: string | null } | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return { day: start, time: null };
  const at = Date.parse(start);
  if (Number.isNaN(at)) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(at)).map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function todosFrom(results: unknown, tz: string = zone()): DayTodo[] {
  if (!Array.isArray(results)) return [];
  const out: DayTodo[] = [];
  for (const page of results) {
    const id = normId(page?.id);
    const props = page?.properties;
    if (!id || !props || typeof props !== 'object') continue;
    const item = title(props);
    const start = props.Date?.type === 'date' && typeof props.Date.date?.start === 'string' ? props.Date.date.start : null;
    const when = start ? dayAndTime(start, tz) : null;
    if (!item || (start && !when)) continue;
    const details = props.Details?.type === 'rich_text' ? plain(props.Details.rich_text).trim() || null : null;
    out.push({ id, item: item.slice(0, 160), day: when?.day ?? null, time: when?.time ?? null, done: props.Done?.type === 'checkbox' && props.Done.checkbox === true, details });
  }
  // By day (jobs with no day last), then timed first in clock order, then the rest as written.
  return out.sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999') || (a.time ?? '99').localeCompare(b.time ?? '99'));
}

/** Today's day key, shifted by whole days, in the family's zone. */
export function dayFrom(at: number, shift: number, tz: string = zone()): string {
  const today = dayAndTime(new Date(at).toISOString(), tz)!.day;
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + shift);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- talking to Notion

type Fetch = typeof fetch;

function headers(cfg: HubConfig): Record<string, string> {
  return { Authorization: `Bearer ${cfg.token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' };
}

async function call(cfg: HubConfig, path: string, method: string, body: unknown, fetcher: Fetch): Promise<any> {
  const res = await fetcher(`https://api.notion.com/v1/${path}`, {
    method,
    headers: headers(cfg),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`notion ${res.status}`, { cause: res.status });
  return res.json();
}

/** The waiting inbox items and the unticked shopping, newest inbox first. */
export async function readHub(cfg: HubConfig, fetcher: Fetch = fetch, at: number = Date.now()): Promise<Pick<HubView, 'inbox' | 'shopping' | 'todos'>> {
  const todos = cfg.todosDb
    ? call(cfg, `databases/${cfg.todosDb}/query`, 'POST', {
      // The week's strips want the days around now, done or not; the To-do card
      // wants every job still open, however late, and the ones with no day.
      filter: { or: [
        { and: [
          { property: 'Date', date: { on_or_after: dayFrom(at, -7) } },
          { property: 'Date', date: { on_or_before: dayFrom(at, 42) } },
        ] },
        { and: [
          { property: 'Done', checkbox: { equals: false } },
          { property: 'Date', date: { on_or_before: dayFrom(at, 42) } },
        ] },
        { and: [
          { property: 'Done', checkbox: { equals: false } },
          { property: 'Date', date: { is_empty: true } },
        ] },
      ] },
      sorts: [{ property: 'Date', direction: 'ascending' }],
      page_size: 100,
    }, fetcher)
    : Promise.resolve({ results: [] });
  const [inbox, shopping, todoPages] = await Promise.all([
    call(cfg, `databases/${cfg.inboxDb}/query`, 'POST', {
      filter: { property: 'Status', select: { equals: 'Waiting' } },
      sorts: [{ timestamp: 'created_time', direction: 'descending' }],
      page_size: 20,
    }, fetcher),
    call(cfg, `databases/${cfg.shoppingDb}/query`, 'POST', {
      filter: { property: 'Done', checkbox: { equals: false } },
      sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
      page_size: 100,
    }, fetcher),
    todos,
  ]);
  return { inbox: inboxFrom(inbox?.results), shopping: shoppingFrom(shopping?.results), todos: todosFrom(todoPages?.results) };
}

/** Mark an inbox item Added or Dismissed. */
export function setInboxStatus(cfg: HubConfig, id: string, status: 'Added' | 'Dismissed', fetcher: Fetch = fetch): Promise<unknown> {
  return call(cfg, `pages/${id}`, 'PATCH', { properties: { Status: { select: { name: status } } } }, fetcher);
}

/** Tick a shopping item off. */
export function tickShopping(cfg: HubConfig, id: string, fetcher: Fetch = fetch): Promise<unknown> {
  return call(cfg, `pages/${id}`, 'PATCH', { properties: { Done: { checkbox: true } } }, fetcher);
}

/** Tick a day to-do, or untick it. */
export function setTodoDone(cfg: HubConfig, id: string, done: boolean, fetcher: Fetch = fetch): Promise<unknown> {
  return call(cfg, `pages/${id}`, 'PATCH', { properties: { Done: { checkbox: done } } }, fetcher);
}

/** Put an item on the shopping list, as the wall did it. */
export function addShopping(cfg: HubConfig, item: string, fetcher: Fetch = fetch): Promise<unknown> {
  return call(cfg, 'pages', 'POST', {
    parent: { database_id: cfg.shoppingDb },
    properties: {
      Item: { title: [{ text: { content: item.slice(0, 120) } }] },
      'Added by': { select: { name: 'Wall' } },
    },
  }, fetcher);
}

// ---------------------------------------------------------------- the copy held in memory

type Held = { view: Pick<HubView, 'inbox' | 'shopping' | 'todos'> | null; triedAt: number | null; ok: boolean; problem: string | null; reading?: Promise<void> };
export const held: Held = { view: null, triedAt: null, ok: false, problem: null };

/** A plain reason for a failed read, for the wall and the Pi's log. */
export function readProblem(err: unknown): string {
  const status = err instanceof Error && typeof err.cause === 'number' ? err.cause : null;
  if (status === 401) return 'Notion refused the key. Check BURROW_NOTION_TOKEN.';
  if (status === 404) return 'Notion cannot see the lists. Add the connection to the Family Hub page.';
  if (status === 400) return 'Notion did not recognise the lists. Check the database ids.';
  return 'Notion is not answering right now.';
}

/** Read both lists once now; one read at a time; a failure keeps what was held. Never throws. */
export function refreshHub(cfg: HubConfig, at: () => number = Date.now, fetcher: Fetch = fetch): Promise<void> {
  if (held.reading) return held.reading;
  held.triedAt = at();
  held.reading = readHub(cfg, fetcher)
    .then((view) => {
      if (held.problem) console.log('Family Hub: reading Notion again');
      held.view = view; held.ok = true; held.problem = null;
    })
    .catch((err) => {
      const problem = readProblem(err);
      // Logged once per new problem, so a minute-by-minute retry does not fill the log.
      if (problem !== held.problem) console.warn(`Family Hub: ${problem} (${err instanceof Error ? err.message : 'no answer'})`);
      held.ok = false; held.problem = problem;
    })
    .finally(() => { held.reading = undefined; });
  return held.reading;
}

export function hubDue(at: number): boolean {
  if (held.reading) return false;
  if (held.triedAt === null) return true;
  return at - held.triedAt >= (held.ok ? HUB_EVERY_MS : HUB_RETRY_MS);
}

/** Take a tapped item off the held copy at once, so the wall moves before the next read. */
export function forget(kind: 'inbox' | 'shopping', id: string): void {
  if (!held.view) return;
  held.view = {
    inbox: kind === 'inbox' ? held.view.inbox.filter((i) => i.id !== id) : held.view.inbox,
    shopping: kind === 'shopping' ? held.view.shopping.filter((i) => i.id !== id) : held.view.shopping,
    todos: held.view.todos,
  };
}

/** Show a to-do's new tick at once, before the next read agrees. */
export function markTodo(id: string, done: boolean): void {
  if (!held.view) return;
  held.view = { ...held.view, todos: held.view.todos.map((t) => (t.id === id ? { ...t, done } : t)) };
}
