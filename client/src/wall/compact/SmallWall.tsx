import type { WallDoor, WallPanel } from '../contract.ts';
import { TimersLayer } from '../timers/Timers.tsx';
import { CompactHome, type CompactMusic } from './CompactHome.tsx';
import { CompactWeek } from './CompactWeek.tsx';

/**
 * The small-screen stage (compact.ts): 1024 by 600, fitted to the window, with
 * the home board or the three-day week. A ringing timer still shows: the big
 * board's timers layer, fitted as the big board is, over the small stage.
 */
export function SmallWall({ panel, view, now, season, scale, bigScale, onDoor, onNote, onHome, onMonth, music }: {
  panel: WallPanel | null;
  view: 'home' | 'week';
  now: Date;
  season: string;
  scale: number;
  bigScale: number;
  onDoor: (door: WallDoor) => void;
  onNote: () => void;
  onHome: () => void;
  onMonth: () => void;
  music?: CompactMusic;
}) {
  return (
    <>
      <div className="app panel wall wall-compact" data-wall="stage" data-wall-view={view === 'home' ? 'home' : 'day'} data-wall-layout="compact" data-season={season}
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        {view === 'home'
          ? <CompactHome panel={panel} now={now} onDoor={onDoor} onNote={onNote} music={music} />
          : <CompactWeek panel={panel} now={now} onHome={onHome} onMonth={onMonth} />}
      </div>
      <div className="app panel wall wall-overlay" style={{ transform: `translate(-50%, -50%) scale(${bigScale})` }}>
        <TimersLayer home={false} />
      </div>
    </>
  );
}
