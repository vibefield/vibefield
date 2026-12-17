import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  type CSSProperties,
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { getRendererLogger } from "../../logging";
import { type MadeAppsClient, madeAppLinkOf, openMadeApp } from "./made-apps";
import {
  type SessionStackPublished,
  STACK_WORDS,
  type StackRead,
  type StackThing,
  stackChip,
  stackPileName,
  stackShown,
  stackThingChip,
  stackThingName,
  stackThings,
  stackTilt,
  useSessionStackPublished,
  useSessionStackRead,
} from "./session-stack";
import "./session-stack.css";

// A SESSION'S STACK (track AP, A6, 2026-12-03; DESIGN.md §8 "What a session made, in the pane's other corner"; AP-D7
// (a)): the pile of stickers on a pane's bottom-left corner, the tool stickers' mirror. At rest three stand, or the
// first two and a count; pointing at it says what it holds; pressing it fans every sticker out, each a button that
// opens what it is; Esc, a press outside, or its fold button folds it. `SessionStackView` is controller-free (the
// catalog mounts it over fixtures; History's foot stands it on the left, HB-D1 (a), 2026-12-17); `SessionStack` reads
// the session's things over the window's client.

/** One sticker's paper and picture, at its place on the pile (never interactive: its button is the caller's). */
function StackSticker({
  thing,
  index,
}: {
  readonly thing: StackThing;
  readonly index: number;
}): ReactElement {
  const style = { "--vf-session-sticker-tilt": `${stackTilt(index)}deg` } as CSSProperties;
  return (
    <span className="vf-session-sticker" data-kind={thing.kind} style={style}>
      <span className="vf-session-sticker__paper">
        {thing.picture === undefined ? (
          <span className="vf-session-sticker__initial" aria-hidden="true">
            {thing.initial}
          </span>
        ) : (
          <img
            className="vf-session-sticker__art"
            src={thing.picture}
            alt=""
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
          />
        )}
      </span>
    </span>
  );
}

/** The pile at rest, as a face: three stickers, or the first two and a count. */
function SessionStackFace({ things }: { readonly things: readonly StackThing[] }): ReactElement {
  const { shown, more } = stackShown(things);
  return (
    <span className="vf-session-stack__pile" aria-hidden="true">
      {shown.map((thing, index) => (
        <StackSticker key={thing.key} thing={thing} index={index} />
      ))}
      {more > 0 ? <span className="vf-session-stack__more">+{more}</span> : null}
    </span>
  );
}

export interface SessionStackViewProps {
  readonly things: readonly StackThing[];
  /** fanned out: every sticker a button */
  readonly fanned: boolean;
  readonly onFan: (fanned: boolean) => void;
  readonly onOpen: (thing: StackThing) => void;
}

/** The pile on a pane's bottom-left corner (`position: absolute` in its pane). Nothing made: none. */
export function SessionStackView({
  things,
  fanned,
  onFan,
  onOpen,
}: SessionStackViewProps): ReactElement | null {
  const root = useRef<HTMLDivElement>(null);
  const [chip, setChip] = useState<string | null>(null);
  // a press outside, or Esc inside, folds the fan
  useEffect(() => {
    if (!fanned) return;
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) === true) return;
      onFan(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [fanned, onFan]);
  if (things.length === 0) return null;
  const point = (words: string | null) => () => setChip(words);
  return (
    <div
      ref={root}
      className="vf-session-stack"
      {...(fanned ? { "data-fanned": "" } : {})}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !fanned) return;
        event.preventDefault();
        event.stopPropagation();
        onFan(false);
      }}
    >
      {fanned ? (
        <>
          {things.map((thing, index) => (
            <button
              key={thing.key}
              type="button"
              className="vf-session-stack__thing"
              aria-label={`${stackThingName(thing)}. ${STACK_WORDS.openIt}`}
              aria-disabled={thing.opens ? undefined : "true"}
              onPointerEnter={point(stackThingChip(thing))}
              onPointerLeave={point(null)}
              onFocus={point(stackThingChip(thing))}
              onBlur={point(null)}
              onClick={() => {
                if (thing.opens) onOpen(thing);
              }}
            >
              <StackSticker thing={thing} index={index} />
            </button>
          ))}
          <button
            type="button"
            className="vf-session-stack__fold"
            aria-label={STACK_WORDS.fold}
            title={STACK_WORDS.fold}
            onClick={() => onFan(false)}
          >
            <FieldGlyph name="chevron" size={10} turn={180} />
          </button>
        </>
      ) : (
        <button
          type="button"
          className="vf-session-stack__open"
          aria-label={stackPileName(things)}
          aria-expanded={false}
          title={STACK_WORDS.show}
          onPointerEnter={point(stackChip(things))}
          onPointerLeave={point(null)}
          onFocus={point(stackChip(things))}
          onBlur={point(null)}
          onClick={() => {
            setChip(null);
            onFan(true);
          }}
        >
          <SessionStackFace things={things} />
        </button>
      )}
      {chip === null ? null : (
        <span className="vf-session-stack__chip" role="tooltip">
          {chip}
          <span className="vf-session-stack__go" aria-hidden="true">
            ↗
          </span>
        </span>
      )}
    </div>
  );
}

/** A hosted link, opened as every link out of the window is (MadeApps' own rule). */
function openInBrowser(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Open a thing of the pile as the shelf opens it: a page by its open, a page held elsewhere by its link, an app by
 * its port's own open. AP-7c (2026-12-04): a page its session published by its own open, as the shelf's card does. */
export function openStackThing(
  thing: StackThing,
  read: StackRead,
  published: SessionStackPublished,
  client: MadeAppsClient,
  openLink: (url: string) => void = openInBrowser,
): void {
  if (thing.kind === "app") {
    published.apps.find((app) => `app:${app.key}` === thing.key)?.open();
    return;
  }
  const own = published.pages.find((page) => page.key === thing.key);
  if (own !== undefined) {
    void own.open();
    return;
  }
  const page = read?.rows.find((row) => row.appKey === thing.key);
  if (page === undefined) return;
  if (!page.openable) {
    const link = madeAppLinkOf(page);
    if (link !== undefined) openLink(link.url);
    return;
  }
  openMadeApp(client, page).catch((cause: unknown) =>
    getRendererLogger()
      .child({ component: "apps.stack" })
      .error("renderer.apps.stack_open_failed", "A session's stack could not open a page", cause),
  );
}

/** The controller: a session's things over the window's client (`sessionIds`: its rosetta ids, the session's and its
 * root's), fanned and folded here. None until the first answer, and none with nothing made. */
export function SessionStack({
  client,
  sessionIds,
  published: handed,
}: {
  readonly client: MadeAppsClient | null;
  readonly sessionIds: readonly string[];
  /** what it published, to hold in place of the window's own (a harness's); absent, the pile reads its session's
   * published rows from the `artifact.*` doors (PB-1, AP-7c, 2026-12-04: `useSessionStackPublished`) */
  readonly published?: SessionStackPublished;
}): ReactElement | null {
  const read = useSessionStackRead(client, sessionIds);
  const own = useSessionStackPublished(handed === undefined ? client : null, sessionIds);
  const published = handed ?? own;
  const [fanned, setFanned] = useState(false);
  const onFan = useCallback((next: boolean) => setFanned(next), []);
  if (client === null || read === null) return null;
  const things = stackThings(read, published);
  return (
    <SessionStackView
      things={things}
      fanned={fanned}
      onFan={onFan}
      onOpen={(thing) => openStackThing(thing, read, published, client)}
    />
  );
}
