import type { MapWeather } from '../../api.ts';
import { KitPicture } from '../kit/KitPicture.tsx';
import { houseTimeZone } from '../home/header.ts';
import { sheetHours, weatherSummary } from './hours.ts';
import { skyMark, skyWord } from './sky.ts';
import './wall-weather.css';

/**
 * TODAY'S WEATHER, hour by hour (the Peters' build, mockup approved
 * 2026-12-14): opened by a tap on the header's weather, over the home board.
 * A column an hour from now to midnight: the sky, the temperature, the chance
 * of rain as a bar, and the wind with its gusts in mph. One line above says it
 * in words. Everything comes from the panel the wall already read.
 */
export function WeatherSheet({ weather, now, onClose, labelPx = 150 }: { weather: MapWeather | undefined; now: Date; onClose: () => void; labelPx?: number }) {
  const hours = sheetHours(weather, now);
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: houseTimeZone(), weekday: 'long', day: 'numeric', month: 'long' }).format(now);
  return (
    <>
      <button type="button" className="wall-wxs-scrim" data-wxs-scrim="" aria-label="Close the weather" tabIndex={-1} onClick={onClose} />
      <section className="wall-wxs" role="dialog" aria-modal="true" aria-label="Today's weather" data-wxs="">
        <div className="wall-wxs-head">
          <div>
            <div className="wall-wxs-over">{day}</div>
            <h2>Today's weather</h2>
            {hours.length ? <p className="wall-wxs-lead">{weatherSummary(hours)}</p> : null}
          </div>
          <button type="button" className="wall-month-close wall-wxs-close" data-wxs-close="" aria-label="Close the weather" autoFocus onClick={onClose}>
            <svg className="wall-month-ico" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M12 12l24 24M36 12L12 36" /></svg>
            CLOSE
          </button>
        </div>
        {!hours.length ? <p className="wall-wxs-lead">The hour-by-hour forecast is not on the wall right now. It is read again every half hour.</p> : (
          <div className="wall-wxs-grid" style={{ gridTemplateColumns: `${labelPx}px repeat(${hours.length}, minmax(0, 1fr))` }}>
            <div className="wall-wxs-lbl">Time</div>
            {hours.map((hour) => <div key={`t${hour.at}`} className={`wall-wxs-time${hour.now ? ' is-now' : ''}`}>{hour.now ? 'Now' : hour.label}</div>)}
            <div className="wall-wxs-lbl">Sky</div>
            {hours.map((hour) => {
              const mark = hour.condition ? skyMark(hour.condition) : null;
              const word = hour.condition ? skyWord(hour.condition) : null;
              return (
                <div key={`s${hour.at}`} className={hour.now ? 'is-now' : undefined} title={word ?? undefined}>
                  <span className="wall-wxs-mark" aria-label={word ?? 'Sky unknown'} role="img">{mark ? <KitPicture place="wx" name={mark} on="card" size={52} /> : null}</span>
                </div>
              );
            })}
            <div className="wall-wxs-lbl">Temp</div>
            {hours.map((hour) => <div key={`c${hour.at}`} className={`wall-wxs-temp${hour.now ? ' is-now' : ''}`}>{hour.temperature === null ? '–' : `${Math.round(hour.temperature)}°`}</div>)}
            <div className="wall-wxs-lbl">Rain<br />chance</div>
            {hours.map((hour) => (
              <div key={`r${hour.at}`} className={`wall-wxs-rain${hour.now ? ' is-now' : ''}`}>
                <span>{hour.rain === null ? '–' : `${hour.rain}%`}</span>
                <i style={{ height: `${hour.rain ?? 0}px` }} />
              </div>
            ))}
            <div className="wall-wxs-lbl">Wind<br />mph</div>
            {hours.map((hour) => (
              <div key={`w${hour.at}`} className={`wall-wxs-wind${hour.now ? ' is-now' : ''}`}>
                <span>{hour.wind ?? '–'}</span>
                {hour.gust !== null ? <small>gusts {hour.gust}</small> : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
