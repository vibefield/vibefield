import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  useMemo,
} from "react";
import {
  BANDS,
  edgesOf,
  heightAt,
  type Kind,
  type Laid,
  type OpenTime,
  workedIn,
} from "./session-climb";

const WIDTH = 308;
const HEIGHT = 62;
/** the line's own head, over the highest it stands */
const ABOVE = 4;
/** how many presses of an arrow cross the whole session */
const PRESSES = 60;

const x = (at: number, { length }: OpenTime): number => at / length;
const y = (share: number): number => HEIGHT - share * (HEIGHT - ABOVE);

/**
 * What a session used, climbing from its start to now, a band for each kind of token on the one before it, and under it
 * where it worked. Pointing at a moment, or walking to one with the arrows, reads it; leaving is now again.
 */
export function SpendPicture({
  laid,
  time,
  of,
  now,
  lit,
  moment,
  said,
  onRead,
}: {
  laid: readonly Laid[];
  time: OpenTime;
  /** what the bands are made of */
  of: "usd" | "tokens";
  /** the header's own figure, which the picture ends at */
  now: number;
  /** the kind whose row is rested on */
  lit: Kind | undefined;
  /** the moment read, none for now, and what stood then in words */
  moment: number | undefined;
  said: string;
  onRead: (moment: number | undefined) => void;
}): ReactElement {
  const edges = useMemo(() => edgesOf(laid, time, of, now), [laid, time, of, now]);
  const worked = useMemo(() => workedIn(laid), [laid]);
  const bands = useMemo(() => {
    const top = (band: number): string[] =>
      edges.map(
        ({ at, tops }) => `${(x(at, time) * WIDTH).toFixed(1)} ${y(tops[band] ?? 0).toFixed(1)}`,
      );
    return BANDS.map((kind, band) => ({
      kind,
      line: `M${top(band).join("L")}`,
      under: `L${top(band - 1)
        .reverse()
        .join("L")}Z`,
    }));
  }, [edges, time]);

  const point = (event: PointerEvent<HTMLElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    onRead(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * time.length);
  };
  const walk = (event: KeyboardEvent<HTMLElement>): void => {
    const next = {
      ArrowLeft: (moment ?? time.length) - time.length / PRESSES,
      ArrowRight: (moment ?? time.length) + time.length / PRESSES,
      Home: 0,
      End: time.length,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onRead(next >= time.length ? undefined : Math.max(0, next));
  };

  const minutes = (ms: number): number => Math.floor(ms / 60_000);
  return (
    <div
      className="vf-spend-picture"
      role="slider"
      tabIndex={0}
      aria-label="Any moment of the session"
      aria-valuemin={0}
      aria-valuemax={minutes(time.length)}
      aria-valuenow={minutes(moment ?? time.length)}
      aria-valuetext={said}
      onPointerDown={point}
      onPointerMove={point}
      onPointerLeave={() => onRead(undefined)}
      onBlur={() => onRead(undefined)}
      onKeyDown={walk}
    >
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        {bands.map(({ kind, line, under }) => (
          <path
            key={kind}
            data-kind={kind}
            data-lit={lit === kind ? "" : undefined}
            d={line + under}
          />
        ))}
        <path className="vf-spend-line" d={bands.at(-1)?.line} />
      </svg>
      <div className="vf-spend-worked">
        {worked.map(({ from, to }) => (
          <i
            key={from}
            style={
              {
                "--left": `${x(from, time) * 100}%`,
                "--width": `${x(to - from, time) * 100}%`,
              } as CSSProperties
            }
          />
        ))}
      </div>
      {moment !== undefined && (
        <i
          className="vf-spend-moment"
          style={
            {
              "--at": `${x(moment, time) * 100}%`,
              "--stands": `${y(heightAt(edges, moment)).toFixed(1)}px`,
            } as CSSProperties
          }
        />
      )}
    </div>
  );
}
