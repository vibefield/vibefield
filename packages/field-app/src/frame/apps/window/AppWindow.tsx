import type { AppWindowAct, AppWindowFrame } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  type CSSProperties,
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { SignInQr } from "../../../account/door/sign-in-qr";
import "../made-apps.css";
import "./app-window.css";
import { MadeAppFallbackIcon } from "../MadeAppTile";
import { madeAppInitial } from "../made-apps";
import { SHELF_REMOVE_CONFIRM_MS } from "../shelf";
import {
  askWords,
  dayWords,
  faceWords,
  installRows,
  MENU_WORDS,
  madeByWords,
  refusedWords,
  shareWords,
  starWords,
  VERSION_WORDS,
  versionWords,
} from "./app-window-words";

// IN-2 (2026-12-03; AW-D1…D8 (a)) — THE APP'S WINDOW ON THE MAC: its strip, its card, ⋯ and its faces (DESIGN.md §8
// "The app's window"). This is the whole of what VibeField draws in an app's window; the app's page is a view of its
// own under it, and this document never touches it. Electron-free: the window's host (electron-shell) hands it a
// door — the frame, whole each time, and a way to say a press — and the catalog hands it a fixture door.
//  - The strip, 38 tall: the Mac's own lights at its left (the host draws them), the name in the middle with the
//    app's icon and its chevron (pressing it opens the card, AW-D1 (a)), "· Public" by the name when shared and
//    nothing when private, the star right after it (AW-D6 (a); Keep renamed, AW-D7 (a)), ⋯ at its right.
//  - The bands take the page's colour and the ink reads on it (AW-D3 (a), AW-D8 (a)); until the page has painted,
//    the strip stands on the window's own ground.
//  - The card is drawn INSIDE the window, over the page (IN-D2 (c): an installed app's window holds no child window):
//    its head (icon, name, who made it and where), Share at its head with the QR first once shared (AW-D4 (a),
//    AW-D5 (a)), the day at its foot.
//  - While a card, ⋯, the versions' sheet or the link-out ask stands, the host grows this view over the page
//    (`overlay`); a press outside them, or Escape, closes them.
// IN-2 wiring (2026-12-04): an app wears its dealt picture and a page its preview on the card (R6, the fallback squircle
// until main has fetched it); Share says §9 "Share's words"; ⋯ holds Install as App's rows by the installer's state
// (none where it is not offered) and Versions… for a published app alone, which opens the versions' sheet in the
// window as the card opens.

export interface AppWindowDoor {
  /** The frame, now and at every change; answers its own stop. */
  subscribe(listener: (frame: AppWindowFrame) => void): () => void;
  /** A press, said to the host. */
  act(act: AppWindowAct): void;
}

type Overlay = "card" | "menu" | "versions" | null;

/** The window's document: the frame the door says, drawn by the shipping view. */
export function AppWindow({ door }: { door: AppWindowDoor }): ReactElement | null {
  const [frame, setFrame] = useState<AppWindowFrame | null>(null);
  useEffect(() => door.subscribe(setFrame), [door]);
  const act = useCallback((a: AppWindowAct) => door.act(a), [door]);
  if (frame === null) return null;
  return <AppWindowView frame={frame} act={act} />;
}

/** One thing's icon at a size: an app's dealt picture once main has it, else (and for a page) the fallback squircle. */
function AppIcon({ frame, size }: { frame: AppWindowFrame; size: number }): ReactElement {
  const style = { "--vf-appwin-icon": `${size}px` } as CSSProperties;
  return (
    <span className="vf-appwin-icon" style={style} aria-hidden="true">
      {frame.picture !== undefined ? (
        <img src={frame.picture} alt="" draggable={false} />
      ) : (
        <MadeAppFallbackIcon
          initial={madeAppInitial({ title: frame.title, filename: "" })}
          ink={frame.ink}
        />
      )}
    </span>
  );
}

function Star({
  on,
  act,
  size,
}: {
  on: boolean;
  act: (a: AppWindowAct) => void;
  size: "strip" | "card";
}): ReactElement {
  const words = starWords(on);
  const [popped, setPopped] = useState(false);
  return (
    <button
      type="button"
      className="vf-appwin-star"
      data-size={size}
      data-pop={popped ? "true" : undefined}
      aria-pressed={on}
      aria-label={words}
      title={words}
      onClick={() => {
        if (!on) setPopped(true);
        act({ act: "favorite", on: !on });
      }}
      onAnimationEnd={() => setPopped(false)}
    >
      <FieldGlyph name="star" size={size === "strip" ? 16 : 15} />
    </button>
  );
}

function Card({
  frame,
  act,
}: {
  frame: AppWindowFrame;
  act: (a: AppWindowAct) => void;
}): ReactElement {
  const share = frame.share;
  const words = shareWords(share, frame.title, frame.desktop);
  const day = dayWords(frame.day);
  return (
    <div className="vf-appwin-card" role="dialog" aria-label={frame.title}>
      <div className="vf-appwin-card__head">
        {frame.kind === "page" && frame.preview !== undefined ? (
          <span className="vf-appwin-card__preview" aria-hidden="true">
            <img src={frame.preview} alt="" draggable={false} />
          </span>
        ) : (
          <AppIcon frame={frame} size={36} />
        )}
        <div className="vf-appwin-card__who">
          <b>{frame.title}</b>
          <span>{madeByWords(frame)}</span>
        </div>
      </div>
      <div className="vf-appwin-card__share" data-share={share.state}>
        {share.state === "on" && share.code !== undefined && share.link !== undefined ? (
          <>
            <div className="vf-appwin-card__qr">
              <SignInQr text={share.code} size={136} label={`QR code for ${share.link}`} />
            </div>
            <div className="vf-appwin-card__url">
              <span>{share.link}</span>
              <button type="button" onClick={() => act({ act: "copy-link" })}>
                Copy link
              </button>
            </div>
          </>
        ) : null}
        {words.head !== undefined || words.line !== undefined ? (
          <p className="vf-appwin-card__need">
            {words.head !== undefined ? (
              <b>
                {words.wait === true ? <i className="vf-appwin-spin" aria-hidden="true" /> : null}
                {words.head}
              </b>
            ) : null}
            {words.line}
          </p>
        ) : null}
        {words.allow !== undefined ? (
          <button
            type="button"
            className="vf-appwin-card__go"
            onClick={() => act({ act: "share-allow" })}
          >
            <FieldGlyph name="outward" size={14} />
            {words.allow}
          </button>
        ) : null}
        {words.go !== undefined ? (
          <button
            type="button"
            className="vf-appwin-card__go"
            disabled={share.state === "unready"}
            onClick={() => act(words.retryStop ? { act: "share-stop" } : { act: "share" })}
          >
            {words.retryStop ? null : <FieldGlyph name="globe" size={15} />}
            {words.go}
          </button>
        ) : null}
        {share.state === "on" ? (
          <div className="vf-appwin-card__acts">
            <button type="button" onClick={() => act({ act: "send" })}>
              <FieldGlyph name="outward" size={14} />
              Send…
            </button>
            <button type="button" onClick={() => act({ act: "share-stop" })}>
              Stop sharing
            </button>
          </div>
        ) : null}
      </div>
      {day !== undefined ? <p className="vf-appwin-card__foot">{day}</p> : null}
    </div>
  );
}

/** The versions' sheet (PB-1): newest first, the one on show marked; another is shown with Show, or removed with a
 * second press of Remove within the shelf's confirm time. Its foot says how many versions an app keeps. */
function Versions({
  frame,
  act,
}: {
  frame: AppWindowFrame;
  act: (a: AppWindowAct) => void;
}): ReactElement {
  const list = frame.versionList;
  const [armed, setArmed] = useState<number | null>(null);
  useEffect(() => {
    if (armed === null) return;
    const timer = window.setTimeout(() => setArmed(null), SHELF_REMOVE_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <div
      className="vf-appwin-card vf-appwin-versions"
      role="dialog"
      aria-label={VERSION_WORDS.title}
    >
      <div className="vf-appwin-card__who">
        <b>{VERSION_WORDS.title}</b>
        <span>{frame.title}</span>
      </div>
      {list === undefined ? (
        <p className="vf-appwin-card__need">
          <b>
            <i className="vf-appwin-spin" aria-hidden="true" />
            {VERSION_WORDS.reading}
          </b>
        </p>
      ) : (
        <ul className="vf-appwin-versions__rows">
          {list.rows.map((row) => {
            const words = versionWords(row);
            const current = row.version === list.current;
            const busy = list.busy === row.version;
            return (
              <li key={row.version} data-current={current ? "true" : undefined}>
                <div className="vf-appwin-versions__name">
                  <b>{words.name}</b>
                  <span>{words.line}</span>
                </div>
                {current ? (
                  <em className="vf-appwin-versions__on">
                    <FieldGlyph name="check" size={13} />
                    {VERSION_WORDS.onShow}
                  </em>
                ) : busy ? (
                  <em className="vf-appwin-versions__on">
                    {armed === row.version ? VERSION_WORDS.removing : VERSION_WORDS.showing}
                  </em>
                ) : (
                  <span className="vf-appwin-versions__acts">
                    <button
                      type="button"
                      disabled={list.busy !== undefined}
                      onClick={() => act({ act: "version-show", version: row.version })}
                    >
                      {VERSION_WORDS.show}
                    </button>
                    <button
                      type="button"
                      disabled={list.busy !== undefined}
                      onClick={() => {
                        if (armed !== row.version) {
                          setArmed(row.version);
                          return;
                        }
                        act({ act: "version-drop", version: row.version });
                      }}
                    >
                      {armed === row.version ? VERSION_WORDS.confirmRemove : VERSION_WORDS.remove}
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {list !== undefined ? <p className="vf-appwin-versions__foot">{VERSION_WORDS.kept}</p> : null}
    </div>
  );
}

function Menu({
  frame,
  act,
  close,
  openVersions,
}: {
  frame: AppWindowFrame;
  act: (a: AppWindowAct) => void;
  close: () => void;
  openVersions: () => void;
}): ReactElement {
  const press = (a: AppWindowAct) => () => {
    close();
    act(a);
  };
  const install = installRows(frame.install, frame.kind);
  return (
    <div className="vf-appwin-menu" role="menu" aria-label="More">
      <button type="button" role="menuitem" onClick={press({ act: "reload" })}>
        {MENU_WORDS.reload}
        <kbd>⌘R</kbd>
      </button>
      {frame.versions ? (
        <button type="button" role="menuitem" onClick={openVersions}>
          {MENU_WORDS.versions}
        </button>
      ) : null}
      <hr />
      <button type="button" role="menuitem" onClick={press({ act: "browser" })}>
        {MENU_WORDS.browser}
      </button>
      {install.map((row) => (
        <button
          key={row.label}
          type="button"
          role="menuitem"
          disabled={row.act === undefined}
          onClick={row.act === undefined ? undefined : press({ act: row.act })}
        >
          {row.label}
        </button>
      ))}
    </div>
  );
}

/** The shipping view. `overlay` pins the card or ⋯ open (the catalog's plates); unset, the person opens them. */
export function AppWindowView({
  frame,
  act,
  overlay: pinned,
}: {
  frame: AppWindowFrame;
  act: (a: AppWindowAct) => void;
  overlay?: Overlay;
}): ReactElement {
  const [own, setOwn] = useState<Overlay>(null);
  const overlay = pinned !== undefined ? pinned : own;
  const said = useRef<boolean>(false);
  const open = useCallback(
    (next: Overlay) => {
      setOwn(next);
      const growing = next !== null;
      if (said.current !== growing) {
        said.current = growing;
        act({ act: "overlay", open: growing });
      }
    },
    [act],
  );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (frame.ask !== undefined) act({ act: "ask", open: false });
      else if (overlay !== null) open(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, frame.ask, open, overlay]);

  const band = frame.band;
  const style =
    band === undefined ? undefined : ({ "--vf-appwin-band": band.color } as CSSProperties);
  const face = frame.page === "shown" ? null : faceWords(frame);
  const refusal = refusedWords(frame);
  const ask = frame.ask === undefined ? null : askWords(frame.ask.host, frame.title);
  const shared = frame.share.state === "on";
  return (
    <div
      className="vf-appwin"
      data-band={band === undefined ? "ground" : "page"}
      data-ink={band?.ink ?? "ground"}
      data-overlay={overlay ?? (ask !== null ? "ask" : undefined)}
      data-page={frame.page}
      style={style}
    >
      {face !== null ? (
        <div className="vf-appwin-face" role="status">
          <AppIcon frame={frame} size={92} />
          <p className="vf-appwin-face__title">{face.title}</p>
          {face.line !== undefined ? <p className="vf-appwin-face__line">{face.line}</p> : null}
          {face.retry ? (
            <button type="button" onClick={() => act({ act: "retry" })}>
              Try Again
            </button>
          ) : null}
        </div>
      ) : null}
      {overlay !== null ? (
        <button
          type="button"
          className="vf-appwin-dismiss"
          aria-label="Close"
          tabIndex={-1}
          onClick={() => open(null)}
        />
      ) : null}
      <div className="vf-appwin-strip">
        <div className="vf-appwin-strip__middle">
          <button
            type="button"
            className="vf-appwin-name"
            aria-haspopup="dialog"
            aria-expanded={overlay === "card"}
            onClick={() => open(overlay === "card" ? null : "card")}
          >
            <AppIcon frame={frame} size={18} />
            <b>{frame.title}</b>
            {shared ? <em>· Public</em> : null}
            <FieldGlyph name="chevron" size={11} turn={90} className="vf-appwin-name__chev" />
          </button>
          {frame.favorite !== undefined ? (
            <Star on={frame.favorite} act={act} size="strip" />
          ) : null}
        </div>
        <button
          type="button"
          className="vf-appwin-more"
          aria-label="More"
          aria-haspopup="menu"
          aria-expanded={overlay === "menu"}
          onClick={() => open(overlay === "menu" ? null : "menu")}
        >
          <FieldGlyph name="ellipsis" size={18} />
        </button>
      </div>
      {overlay === "card" ? <Card frame={frame} act={act} /> : null}
      {overlay === "menu" ? (
        <Menu
          frame={frame}
          act={act}
          close={() => open(null)}
          openVersions={() => {
            open("versions");
            act({ act: "versions" });
          }}
        />
      ) : null}
      {overlay === "versions" ? <Versions frame={frame} act={act} /> : null}
      {ask !== null ? (
        <div className="vf-appwin-ask" role="dialog" aria-label="A link out">
          <b>{ask.head}</b>
          <p>{ask.line}</p>
          <div>
            <button type="button" onClick={() => act({ act: "ask", open: false })}>
              Cancel
            </button>
            <button
              type="button"
              className="vf-appwin-ask__go"
              onClick={() => act({ act: "ask", open: true })}
            >
              Open in Browser
            </button>
          </div>
        </div>
      ) : null}
      {refusal !== undefined ? (
        <p className="vf-appwin-toast" role="status" aria-live="polite">
          {refusal}
        </p>
      ) : null}
    </div>
  );
}
