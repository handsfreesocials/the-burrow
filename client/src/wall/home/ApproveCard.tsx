import { useState } from 'react';
import { api, type HubInboxItem, type HubPanelBlock, type HubShoppingItem } from '../../api.ts';

/**
 * To approve, and the shopping list (the Family Hub, kept in Notion).
 *
 * The card shows the newest waiting item with Add and ✕, a count of any more,
 * and a shopping line; "See all" and the shopping line open a sheet over the
 * board. Every tap writes to Notion through the Pi, then the item leaves the
 * wall at once (it is hidden here until the next read agrees).
 */
export function ApproveCard({ block }: { block: HubPanelBlock | undefined }) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [sheet, setSheet] = useState<'inbox' | 'shopping' | null>(null);

  if (!block || !block.configured) {
    return (
      <section className="wall-card wall-approve" data-wall-card="approve" aria-label="To approve">
        <h2 className="wall-label">To approve</h2>
        <div className="wall-approve-empty">
          <b>Not connected yet</b>
          <span>Link the Family Hub page in Notion to fill this card and the shopping list.</span>
        </div>
      </section>
    );
  }

  // Not read yet, or failing with nothing held: say so, never "empty".
  if (!block.live) {
    return (
      <section className="wall-card wall-approve" data-wall-card="approve" aria-label="To approve">
        <h2 className="wall-label">To approve</h2>
        <div className="wall-approve-empty">
          <b>{block.problem ? 'Can’t read Notion' : 'Reading Notion…'}</b>
          {block.problem ? <span>{block.problem}</span> : null}
        </div>
      </section>
    );
  }

  const inbox = block.inbox.filter((i) => !gone.has(i.id));
  const shopping = block.shopping.filter((i) => !gone.has(i.id));

  const act = async (kind: 'inbox' | 'shopping', id: string, action: 'add' | 'dismiss' | 'tick') => {
    if (busy) return;
    setBusy(id);
    setProblem('');
    try {
      const res = await api.panelHub(kind, id, action);
      if (res.ok) setGone((prev) => new Set(prev).add(id));
      else setProblem(res.message ?? 'That did not go through.');
    } catch {
      setProblem('Notion did not answer. Try again in a minute.');
    } finally {
      setBusy(null);
    }
  };

  const first = inbox[0];
  return (
    <>
      <section className="wall-card wall-approve" data-wall-card="approve" aria-label="To approve">
        <h2 className="wall-label">To approve <em>{inbox.length} waiting</em></h2>
        {first ? (
          <InboxRow item={first} busy={busy === first.id} onAct={(a) => act('inbox', first.id, a)} />
        ) : (
          <div className="wall-approve-empty wall-approve-empty-short"><b>Nothing waiting</b></div>
        )}
        {inbox.length > 1 ? (
          <button type="button" className="wall-approve-more" onClick={() => setSheet('inbox')}>+{inbox.length - 1} more waiting · see all</button>
        ) : null}
        <button type="button" className="wall-approve-shop" onClick={() => setSheet('shopping')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.5 11h11L21 7H6.5" /><circle cx="9" cy="19.5" r="1.5" /><circle cx="17" cy="19.5" r="1.5" /></svg>
          <span>{shopping.length ? `Shopping · ${shopping.length} to get` : 'Shopping list is empty'}</span>
        </button>
        {problem || block.problem ? <p className="wall-approve-problem" role="alert">{problem || `Out of date: ${block.problem}`}</p> : null}
      </section>
      {sheet ? (
        <HubSheet
          kind={sheet}
          inbox={inbox}
          shopping={shopping}
          busy={busy}
          problem={problem}
          onAct={act}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );
}

function whenWords(when: string | null): string | null {
  if (!when) return null;
  const at = new Date(when.length === 10 ? `${when}T12:00:00` : when);
  if (Number.isNaN(at.getTime())) return null;
  const day = at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return when.length === 10 ? day : `${day} · ${at.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}`;
}

function InboxRow({ item, busy, onAct }: { item: HubInboxItem; busy: boolean; onAct: (a: 'add' | 'dismiss') => void }) {
  const meta = [item.from, item.type ? `to ${item.type.toLowerCase()}` : null, whenWords(item.when)].filter(Boolean).join(' · ');
  return (
    <div className="wall-approve-row">
      <div className="wall-approve-words">
        {meta ? <small>{meta}</small> : null}
        <b>{item.item}</b>
      </div>
      <button type="button" className="wall-approve-add" disabled={busy} onClick={() => onAct('add')}>Add</button>
      <button type="button" className="wall-approve-x" aria-label={`Dismiss ${item.item}`} disabled={busy} onClick={() => onAct('dismiss')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
    </div>
  );
}

function HubSheet({
  kind, inbox, shopping, busy, problem, onAct, onClose,
}: {
  kind: 'inbox' | 'shopping';
  inbox: HubInboxItem[];
  shopping: HubShoppingItem[];
  busy: string | null;
  problem: string;
  onAct: (kind: 'inbox' | 'shopping', id: string, action: 'add' | 'dismiss' | 'tick') => void;
  onClose: () => void;
}) {
  const aisles = new Map<string, HubShoppingItem[]>();
  for (const it of shopping) {
    const key = it.aisle ?? 'Other';
    aisles.set(key, [...(aisles.get(key) ?? []), it]);
  }
  return (
    <div className="wall-hub-sheet" role="dialog" aria-label={kind === 'inbox' ? 'To approve' : 'Shopping list'}>
      <button type="button" className="wall-hub-backdrop" aria-label="Close" onClick={onClose} />
      <div className="wall-hub-card">
        <header className="wall-hub-head">
          <h2>{kind === 'inbox' ? `To approve · ${inbox.length}` : `Shopping · ${shopping.length} to get`}</h2>
          <button type="button" className="wall-hub-close" onClick={onClose}>Done</button>
        </header>
        <div className="wall-hub-body" data-kind={kind}>
          {kind === 'inbox'
            ? (inbox.length
                ? inbox.slice(0, 12).map((it) => <InboxRow key={it.id} item={it} busy={busy === it.id} onAct={(a) => onAct('inbox', it.id, a)} />)
                : <p className="wall-hub-none">Nothing waiting.</p>)
            : (shopping.length
                ? [...aisles.entries()].map(([aisle, items]) => (
                    <div key={aisle} className="wall-hub-aisle">
                      <h3>{aisle}</h3>
                      <div className="wall-hub-items">
                        {items.map((it) => (
                          <button key={it.id} type="button" className="wall-hub-item" disabled={busy === it.id} onClick={() => onAct('shopping', it.id, 'tick')}>
                            <span className="wall-hub-box" aria-hidden="true" />
                            {it.item}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))
                : <p className="wall-hub-none">Nothing on the list. Say "Hey Siri, add shopping".</p>)}
        </div>
        {problem ? <p className="wall-approve-problem" role="alert">{problem}</p> : null}
      </div>
    </div>
  );
}
