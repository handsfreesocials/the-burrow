import { useState } from 'react';
import type { HubPanelBlock } from '../../api.ts';
import type { WallDoor, WallPanel } from '../contract.ts';
import { houseClock, houseDay } from '../home/header.ts';
import { todayCard, type TodayRowKind } from '../home/today.ts';
import { houseClock as clockNow, todoList } from '../home/todo.ts';
import { useTodoTicks } from '../views/week/DayNotes.tsx';
import { HeaderWeather } from '../weather/HeaderWeather.tsx';
import { WeatherSheet } from '../weather/WeatherSheet.tsx';
import { ApproveCard } from '../home/ApproveCard.tsx';
import { MusicCard } from '../home/MusicCard.tsx';
import { TimerControl } from '../timer-start/TimerControl.tsx';
import { dinnerOn } from '../dinner/dinner.ts';
import './wall-compact.css';

/**
 * The small-screen home board, 1024 by 600 (mockup var/mockup-fire7-home.html):
 * the clock and the weather, Today and To do side by side, and five doors.
 * Today and To do read the same panel as the big board; the doors open the big
 * board's pages, fitted to the screen, except To approve, which opens here.
 */

/** Today's rows on the small card: each kind's height in px, and the room they have. */
const ROW_PX: Readonly<Record<TodayRowKind, number>> = { allday: 56, past: 50, next: 64, later: 56 };
const TODAY_ROOM = 290;
/** The To-do card's room for rows and group heads, less its "+N more" line when it needs one. */
const TODO_ROOM = 372;
const TODO_SIZES = { row: 57, head: 34, more: 34 };

export type CompactMusic = { busy: boolean; problem: string; onMedia: (entityId: string, action: 'play' | 'pause') => void };

export function CompactHome({ panel, now, onDoor, onNote, music }: {
  panel: WallPanel | null;
  now: Date;
  onDoor: (door: WallDoor) => void;
  onNote: () => void;
  /** The home board's music commands, so the Music door plays here and never opens the house map. */
  music?: CompactMusic;
}) {
  const blocks = panel?.blocks;
  const clock = houseClock(now);
  const day = houseDay(now);
  const [sheet, setSheet] = useState<'weather' | 'approve' | 'music' | null>(null);
  const ticks = useTodoTicks();
  const hub: HubPanelBlock | undefined = blocks?.hub;
  const todos = hub?.configured ? hub.todos ?? [] : [];
  const list = todoList(todos, day, clockNow(now), ticks.done, TODO_ROOM, TODO_SIZES);
  const card = blocks?.calendar ? todayCard(blocks.calendar, now, TODAY_ROOM, ROW_PX) : null;
  const dish = dinnerOn(blocks?.grocery?.dinner, day);
  const waiting = hub?.configured ? hub.inbox.length : 0;
  const weather = blocks?.map?.weather;

  return (
    <div className="cw-home" data-compact="home">
      <header className="cw-head">
        <div className="cw-name">{panel?.branding?.houseName ?? 'HomeHub'}<small>HomeHub</small></div>
        {weather ? (
          <button type="button" className="cw-chip cw-wx" data-cw-weather="" aria-label="Today's weather, hour by hour" onClick={() => setSheet('weather')}>
            <HeaderWeather weather={weather} now={now} />
          </button>
        ) : null}
        <div className="cw-timer" data-cw-timer=""><TimerControl /></div>
        <div className="cw-clock">{clock.time}<span>{clock.half}</span><small>{clock.date}</small></div>
      </header>

      <section className="cw-card cw-today" aria-label="Today">
        <h2>Today {card?.count ? <em>{card.count}</em> : null}</h2>
        {!card ? <p className="cw-empty">The calendar is not on the wall</p> : (
          <>
            {card.rows.map((row) => (
              <div key={row.id} className={`cw-ev is-${row.kind}`} data-cw-row={row.kind}>
                <time>{row.flag ? <small>{row.flag}</small> : null}{row.time}</time>
                {row.kind === 'past' ? <s>{row.title}</s> : <b>{row.title}</b>}
              </div>
            ))}
            {card.more ? <p className="cw-more">{card.more}</p> : null}
            {card.empty ? <p className="cw-empty">{card.empty}</p> : null}
          </>
        )}
        {dish ? <p className="cw-dinner"><span>Dinner</span><b>{dish}</b></p> : null}
      </section>

      <section className="cw-card cw-todo" aria-label="To do">
        <h2>To do {list.open ? <em>{list.open} open</em> : null}</h2>
        {!hub ? <p className="cw-empty">The to-do list is not on the wall</p>
          : !hub.configured ? <p className="cw-empty">Connect the Family Hub to Notion</p>
            : list.sections.length === 0 ? <p className="cw-empty">Nothing to do</p> : (
              <>
                {list.sections.map((section) => (
                  <div key={section.group} className={`cw-group is-${section.group}`}>
                    <h3>{section.label}</h3>
                    {section.rows.map(({ todo, when, late }) => {
                      const done = ticks.done(todo);
                      return (
                        <button key={todo.id} type="button" className={`cw-todo-row${done ? ' is-done' : ''}${late ? ' is-late' : ''}`} data-todo={todo.id}
                          aria-pressed={done} aria-label={`${done ? 'Untick' : 'Tick'} ${todo.item}${when ? `, ${when}` : ''}`} disabled={ticks.busy(todo)} onClick={() => ticks.toggle(todo)}>
                          <span className="cw-box" aria-hidden="true">{done ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}</span>
                          <span className="cw-when">{when ?? ''}</span>
                          <b>{todo.item}</b>
                        </button>
                      );
                    })}
                  </div>
                ))}
                {list.more ? <p className="cw-more">+{list.more} more</p> : null}
              </>
            )}
      </section>

      <nav className="cw-dock" aria-label="The wall's doors">
        <button type="button" className="cw-door is-sky" data-cw-door="day" onClick={() => onDoor('day')}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="7" y="10" width="34" height="31" rx="4" /><path d="M7 19h34M16 6v8M32 6v8" /></svg>Calendar
        </button>
        <button type="button" className="cw-door is-lemon" data-cw-door="family" onClick={() => onDoor('family')}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 40S7 30 7 18a9 9 0 0 1 17-4 9 9 0 0 1 17 4c0 12-17 22-17 22z" /></svg>Chores
        </button>
        <button type="button" className="cw-door is-lav" data-cw-door="music" onClick={() => setSheet('music')}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M18 36V10l20-4v26" /><circle cx="13" cy="36" r="5" /><circle cx="33" cy="32" r="5" /></svg>Music
        </button>
        <button type="button" className="cw-door is-rose" data-cw-door="approve" onClick={() => setSheet('approve')}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 28l6-18h24l6 18v12H6zM6 28h11l3 5h8l3-5h11" /></svg>Approve
          {waiting ? <i className="cw-badge" aria-label={`${waiting} waiting`}>{waiting}</i> : null}
        </button>
        <button type="button" className="cw-door is-peach" data-cw-door="note" onClick={onNote}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 6h20l8 8v28H10zM30 6v8h8M16 24h16M16 31h12" /></svg>Note
        </button>
      </nav>

      {sheet === 'weather' ? <WeatherSheet weather={weather} now={now} onClose={() => setSheet(null)} labelPx={96} /> : null}
      {sheet === 'music' ? (
        <div className="cw-music" data-cw-music="">
          <button type="button" className="wall-wxs-scrim" aria-label="Close the music" tabIndex={-1} onClick={() => setSheet(null)} />
          <MusicCard map={blocks?.map} busy={music?.busy ?? false} problem={music?.problem ?? ''} onMedia={music?.onMedia ?? (() => {})} />
          <button type="button" className="cw-close cw-music-close" data-cw-close="" onClick={() => setSheet(null)}>Close</button>
        </div>
      ) : null}
      {sheet === 'approve' ? (
        <>
          <button type="button" className="wall-wxs-scrim" aria-label="Close" tabIndex={-1} onClick={() => setSheet(null)} />
          <div className="cw-sheet" role="dialog" aria-modal="true" aria-label="To approve">
            <ApproveCard block={hub} />
            <button type="button" className="cw-close" data-cw-close="" autoFocus onClick={() => setSheet(null)}>Close</button>
          </div>
        </>
      ) : null}
    </div>
  );
}
