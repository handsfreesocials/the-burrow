import type { CalendarCountdown, HubPanelBlock } from '../../api.ts';
import { useTodoTicks } from '../views/week/DayNotes.tsx';
import { CountdownLine } from '../countdowns/CountdownLine.tsx';
import type { WallPlaceId } from './places.ts';
import { houseDay } from './header.ts';
import { houseClock, todoList } from './todo.ts';

/**
 * TO DO on the home board (the Peters' build, mockup approved 2026-12-14), in
 * the place the children's Tasks rings had: every open job from the family's
 * "Day to-dos", grouped Overdue, Today, Coming up, Any time, each a 64 px tick
 * row. The rings live behind the Chores door. The nearest countdown keeps the
 * card's foot (the countdown place, lane D4).
 */
export function TodoCard({ hub, countdowns, now, places = [] }: {
  hub: HubPanelBlock | undefined;
  countdowns?: CalendarCountdown[];
  now: Date;
  places?: readonly WallPlaceId[];
}) {
  const ticks = useTodoTicks();
  const connected = Boolean(hub?.configured);
  const todos = hub?.configured ? hub.todos ?? [] : [];
  const list = todoList(todos, houseDay(now), houseClock(now), ticks.done);
  const countdown = places.includes('countdown');
  return (
    <section className="wall-card wall-tasks wall-todo" data-wall-card="tasks" aria-label="To do">
      <h2 className="wall-label">To do {list.open ? <em>{list.open} open</em> : null}</h2>
      {!hub ? <p className="wall-todo-empty"><b>The to-do list is not on the wall</b>It shows again on the wall's next read</p>
        : !connected ? <p className="wall-todo-empty"><b>No to-do list yet</b>Connect the Family Hub to Notion</p>
        : list.sections.length === 0 ? <p className="wall-todo-empty"><b>Nothing to do</b>Add a to-do in Notion's Day to-dos and it shows here</p> : (
          <div className="wall-todo-list">
            {list.sections.map((section) => (
              <div key={section.group} className="wall-todo-group" data-todo-group={section.group}>
                <h3>{section.label}</h3>
                {section.rows.map(({ todo, when, late }) => {
                  const done = ticks.done(todo);
                  return (
                    <button key={todo.id} type="button" className={`wall-todo-row${done ? ' is-done' : ''}${late ? ' is-late' : ''}`} data-todo={todo.id}
                      aria-pressed={done} aria-label={`${done ? 'Untick' : 'Tick'} ${todo.item}${when ? `, ${when}` : ''}`} disabled={ticks.busy(todo)} onClick={() => ticks.toggle(todo)}>
                      <span className="wall-week-box" aria-hidden="true">{done ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}</span>
                      <span className="wall-todo-when">{when ?? ''}</span>
                      <b>{todo.item}</b>
                    </button>
                  );
                })}
              </div>
            ))}
            {list.more ? <p className="wall-todo-more" data-todo-more="">+{list.more} more</p> : null}
          </div>
        )}
      {countdown ? <div className="wall-place" data-place="countdown"><CountdownLine countdowns={countdowns} now={now} /></div> : null}
    </section>
  );
}
