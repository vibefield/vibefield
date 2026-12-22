import type { AgentModelControl } from "@vibefield/contracts";
import { UiSwitch } from "@vibefield/design-kit/primitives";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  useEffect,
  useRef,
  useState,
} from "react";
import { levelLine, levelName, lookOf, signsOf } from "./agent-looks";
import { Burst, Drift, Orbit } from "./effort-lights";
import "./effort-control.css";

// THE EFFORT CONTROL (DESIGN.md §8): one slider for every agent, wearing that agent's own signs. It draws the levels a
// model lists, in the model's order, and asks; what stands is its owner's to say. It asks where a drag is let go, so a
// thumb pulled across the track is one ask and not one for each stop.

/** How long the held level is held. */
const HOLD_MS = 900;
/** From the track's ends to the middle of its first and last stop, px. */
const END = 12;

export interface EffortSetting {
  readonly label: string;
  readonly line: string;
  /** undefined while nobody has said, which is drawn as that and never as off */
  readonly on: boolean | undefined;
  /** asked for, and not yet said by the agent */
  readonly asked?: boolean | undefined;
  readonly onChange: (on: boolean) => void;
}

/** The stop nearest `x`, a distance along a track `width` wide that holds `count` of them. */
export function stopAt(x: number, width: number, count: number): number {
  const along = ((x - END) / Math.max(1, width - 2 * END)) * (count - 1);
  return Math.max(0, Math.min(count - 1, Math.round(along)));
}

/** The keys a slider moves by, from stop `at` of `count`; undefined for a key that is none of its. */
export function stopByKey(key: string, at: number, count: number): number | undefined {
  const to = {
    ArrowLeft: at - 1,
    ArrowDown: at - 1,
    ArrowRight: at + 1,
    ArrowUp: at + 1,
    Home: 0,
    End: count - 1,
  }[key];
  return to === undefined ? undefined : Math.max(0, Math.min(count - 1, to));
}

export function EffortControl({
  agent,
  control,
  level,
  asked = false,
  setting,
  onLevel,
}: {
  /** the catalog's id of the agent whose signs it wears */
  agent: string;
  /** the effort of one model, as `agent.models` lists it */
  control: AgentModelControl;
  /** the level it stands at; undefined while the agent hasn't said one */
  level: string | undefined;
  /** asked for, and not yet said by the agent */
  asked?: boolean;
  /** a setting the agent keeps beside the level, never a level */
  setting?: EffortSetting | undefined;
  onLevel: (level: string) => void;
}): ReactElement {
  const look = lookOf(agent);
  const held = control.values.find((value) => value.id === look.held);
  const stops = control.values.filter((value) => value !== held);
  const [dragged, setDragged] = useState<string>();
  const [peeking, setPeeking] = useState(false);
  const [holding, setHolding] = useState(false);
  const [bursts, setBursts] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const stands = dragged ?? level;
  const isHeld = held !== undefined && stands === held.id;
  // where a held level goes back to when it is turned off
  const before = useRef<string>(undefined);
  useEffect(() => {
    if (level !== held?.id) before.current = level;
  }, [level, held?.id]);

  const at = isHeld ? stops.length - 1 : stops.findIndex((stop) => stop.id === stands);
  const shown = peeking || holding ? held : control.values.find((value) => value.id === stands);
  const name =
    stands === undefined && shown === undefined
      ? "Its own"
      : levelName(agent, shown ?? { id: stands ?? "", label: stands ?? "" });
  const line = holding ? "Keep holding to enable" : shown ? levelLine(agent, shown) : "";
  // an agent that describes none of its levels gives the line no room
  const lined =
    held !== undefined || control.values.some((value) => levelLine(agent, value) !== "");
  const bursting = stands !== undefined && stands === look.bursts;

  const ask = (next: string | undefined): void => {
    if (next === undefined || next === level) return;
    if (next === look.bursts) setBursts((count) => count + 1);
    onLevel(next);
  };
  const under = (event: PointerEvent<HTMLElement>): string | undefined => {
    const track = event.currentTarget;
    const box = track.getBoundingClientRect();
    const scale = box.width / track.offsetWidth || 1;
    return stops[stopAt((event.clientX - box.left) / scale, track.offsetWidth, stops.length)]?.id;
  };
  const onTrackKey = (event: KeyboardEvent): void => {
    const to = stopByKey(event.key, at, stops.length);
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    if (!isHeld) ask(stops[to]?.id);
  };
  const letGo = (): void => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  const press = (): void => {
    if (isHeld) {
      setPeeking(false);
      ask(before.current ?? control.defaultValue ?? stops[0]?.id);
      return;
    }
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      ask(held?.id);
    }, HOLD_MS);
  };
  const onHoldKey = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) press();
  };

  const place = (index: number): CSSProperties => ({
    ["--at" as string]: stops.length > 1 ? index / (stops.length - 1) : 0,
  });

  return (
    <div
      className="vf-effort"
      data-signs={signsOf(agent)}
      data-level={stands}
      data-dragging={dragged === undefined ? undefined : ""}
      data-holding={holding ? "" : undefined}
      data-held={isHeld ? "" : undefined}
      data-setting={setting?.on ? "" : undefined}
      style={place(Math.max(0, at))}
    >
      <b className="vf-effort-name" data-level={shown?.id} data-asked={asked ? "" : undefined}>
        <span key={name}>{name}</span>
      </b>
      {lined && <small className="vf-effort-line">{line}</small>}
      {look.ends && (
        <div className="vf-effort-ends" aria-hidden="true">
          <span>{look.ends[0]}</span>
          <span>{look.ends[1]}</span>
        </div>
      )}
      <div className="vf-effort-row">
        <div
          className="vf-effort-track"
          role="slider"
          tabIndex={0}
          aria-label={control.label}
          aria-valuemin={1}
          aria-valuemax={stops.length}
          aria-valuenow={Math.max(0, at) + 1}
          aria-valuetext={name}
          aria-disabled={isHeld}
          onKeyDown={onTrackKey}
          onPointerDown={(event) => {
            if (isHeld || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragged(under(event));
          }}
          onPointerMove={(event) => {
            if (dragged !== undefined) setDragged(under(event));
          }}
          onPointerUp={() => {
            setDragged(undefined);
            ask(dragged);
          }}
          onPointerCancel={() => setDragged(undefined)}
        >
          {at >= 0 && <i className="vf-effort-fill">{bursting && <Drift />}</i>}
          {stops.map((stop, index) => (
            <i
              key={stop.id}
              className="vf-effort-stop"
              data-reached={index <= at ? "" : undefined}
              style={place(index)}
            />
          ))}
          {at >= 0 && (
            <i className="vf-effort-thumb">{bursting && bursts > 0 && <Burst key={bursts} />}</i>
          )}
        </div>
        {held && (
          <>
            <button
              type="button"
              className="vf-effort-hold"
              aria-pressed={isHeld}
              aria-label={
                isHeld
                  ? `${levelName(agent, held)} is on: press to turn it off`
                  : `${levelName(agent, held)}: press and hold to turn on`
              }
              onPointerDown={(event) => {
                if (event.button === 0) press();
              }}
              onPointerUp={letGo}
              onPointerCancel={letGo}
              onPointerEnter={() => setPeeking(!isHeld)}
              onPointerLeave={() => {
                letGo();
                setPeeking(false);
              }}
              onKeyDown={onHoldKey}
              onKeyUp={letGo}
              onBlur={letGo}
              onContextMenu={(event) => event.preventDefault()}
            >
              ∞
            </button>
            <Orbit />
          </>
        )}
      </div>
      <div className="vf-effort-names">
        {stops.map((stop, index) => (
          <button
            key={stop.id}
            type="button"
            tabIndex={-1}
            data-level={stop.id}
            data-on={stop.id === stands ? "" : undefined}
            disabled={isHeld}
            style={place(index)}
            onClick={() => ask(stop.id)}
          >
            {levelName(agent, stop)}
          </button>
        ))}
      </div>
      {setting && (
        <div
          className="vf-effort-setting"
          data-asked={setting.asked ? "" : undefined}
          data-unknown={setting.on === undefined ? "" : undefined}
        >
          <span>
            <b>{setting.label}</b>
            <small>{setting.line}</small>
          </span>
          <UiSwitch
            checked={setting.on === true}
            onChange={setting.onChange}
            label={
              setting.on === undefined
                ? `${setting.label}, not known whether it is on`
                : setting.label
            }
          />
        </div>
      )}
    </div>
  );
}
