import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import { json } from '../../lib/http.ts';
import { inNets } from '../../lib/nets.ts';
import type { BurrowModule, PanelApiCtx, ViewCtx } from '../../module.ts';
import {
  addShopping,
  forget,
  held,
  hubConfig,
  hubDue,
  markTodo,
  pageId,
  refreshHub,
  setInboxStatus,
  setTodoDone,
  tickShopping,
  type HubView,
} from './notion.ts';

/**
 * THE FAMILY HUB (the Peters' build, 2026-12-13): the wall's To approve card
 * and its shopping list, both kept in the family's Notion (notion.ts).
 *
 * - The wall block (`hub`) is the waiting inbox items and the unticked
 *   shopping, as last read from Notion; each read of the wall asks Notion
 *   again when a minute has passed, without waiting for it.
 * - The wall's three taps, LAN-only like every wall write: Add or dismiss an
 *   inbox item (Add on a Shopping item also puts it on the list), and tick a
 *   shopping item. Each writes to Notion first, then forgets the item here.
 *
 * Nothing is stored on the Pi, so there is nothing to export: Notion holds it.
 */

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

/** The wall block: `configured: false` until the .env names Notion, so the card can say so. */
export function hubPanel(at: number = Date.now()): (HubView & { configured: true; problem: string | null }) | { configured: false } {
  const cfg = hubConfig();
  if (!cfg) return { configured: false };
  if (hubDue(at)) void refreshHub(cfg, () => at);
  const view = held.view;
  return { configured: true, live: view !== null, problem: held.ok ? null : held.problem, inbox: view?.inbox ?? [], shopping: view?.shopping ?? [], todos: view?.todos ?? [] };
}

const ROUTE = /^\/(inbox|shopping|todo)\/([0-9a-fA-F-]{32,36})\/(add|dismiss|tick|untick)$/;

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method !== 'POST') return null;
  const m = ROUTE.exec(ctx.subPath);
  if (!m) return null;
  // Wall writes come only from the house's own networks (BURROW_WALL_NETS), as every wall write does.
  if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) return json({ ok: false, message: 'no such panel route' }, { status: 404 });
  const [, kind, rawId, action] = m;
  const id = pageId(rawId);
  const cfg = hubConfig();
  if (!id) return json({ ok: false, message: 'That item is not one the wall knows.' }, { status: 400 });
  if (!cfg) return json({ ok: false, message: 'The Family Hub is not connected to Notion yet.' }, { status: 409 });

  try {
    if (kind === 'shopping' && action === 'tick') {
      await tickShopping(cfg, id);
      audit(ctx.db, PANEL_ACTOR, 'hub.panel.shopping.tick', id, {});
      forget('shopping', id);
      return json({ ok: true });
    }
    if (kind === 'todo' && (action === 'tick' || action === 'untick')) {
      const done = action === 'tick';
      await setTodoDone(cfg, id, done);
      audit(ctx.db, PANEL_ACTOR, `hub.panel.todo.${action}`, id, {});
      markTodo(id, done);
      return json({ ok: true });
    }
    if (kind === 'inbox' && (action === 'add' || action === 'dismiss')) {
      const item = held.view?.inbox.find((i) => i.id === id);
      if (action === 'add' && item?.type === 'Shopping') await addShopping(cfg, item.item);
      await setInboxStatus(cfg, id, action === 'add' ? 'Added' : 'Dismissed');
      audit(ctx.db, PANEL_ACTOR, `hub.panel.inbox.${action}`, id, { type: item?.type ?? null });
      forget('inbox', id);
      // A shopping item the wall just added shows on the next read.
      if (action === 'add' && item?.type === 'Shopping') held.triedAt = null;
      return json({ ok: true });
    }
  } catch {
    return json({ ok: false, message: 'Notion did not answer. Try again in a minute.' }, { status: 502 });
  }
  return null;
}

export const hub: BurrowModule = {
  id: 'hub',
  title: 'Family Hub',
  // No phone page: the lists live in Notion. An empty href keeps it out of the menu (modules/index.ts).
  nav: { label: 'Family Hub', glyph: '🏠', href: '', order: 0 },
  migrations: [],
  routes: [],
  widget: (_ctx: ViewCtx) => ({}),
  panel: (_ctx: ViewCtx) => hubPanel(),
  panelApi,
  exportContent: () => [],
};
