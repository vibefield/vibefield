import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  SPARK_NEEDS_YOU,
  SparkFace,
  type SparkStatus,
  sparkStatusWord,
} from "@vibefield/design-kit/spark-face";
import { type CSSProperties, type ReactElement, type ReactNode, useState } from "react";
import { AgentMark } from "../../../godview/work-column/WorkMarks";
import { stockOf } from "../card-maker";
import {
  type Card,
  type Face,
  type FileFace,
  type ImageFace,
  type RefFace,
  type SessionFace,
  sessionName,
  type TextFace,
} from "../cards-model";
import { HandWords } from "../face/HandWords";
import { INSPECT_WORDS } from "./inspect-words";

/**
 * WHAT DEALING A MARK GIVES, SEEN (CF-D4 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): the picture in each callout of
 * a card picked up, the thing itself. Controller-free: what must be read live (a watched pane, a spark's thread) comes
 * from the host through `LivePicture`, and the two views that dress it are here, so the catalog draws the same ones over
 * its fixtures. None is for a reader: the callout says its sentence beside them.
 */

/** The host's live picture of a session: what its pane or its thread is now, or in words why there is none. */
export type LivePicture = (face: SessionFace) => ReactElement;

export interface CalloutPictureProps {
  readonly card: Card;
  readonly face: Face;
  /** the callout's width, px */
  readonly width: number;
  readonly livePicture: LivePicture | undefined;
}

/** A mark's picture; null where there is nothing to see. */
export function calloutPicture({ card, face, width, livePicture }: CalloutPictureProps): ReactNode {
  switch (face.type) {
    case "ref":
      return <StillPicture still={face.still} />;
    case "session":
      return livePicture?.(face) ?? null;
    case "text":
      return <SlipPicture card={card} face={face} width={width} />;
    case "link":
      return <Slip card={card} words={`${face.title}\n${face.url}`} />;
    case "image":
      return <PrintPicture picture={face} />;
    case "file":
      return <FilePicture face={face} />;
  }
}

/** A callout's words where a picture would stand and there is none to show. */
export const NoPicture = ({ words }: { readonly words: string }): ReactElement => (
  <p className="vf-card-inspect-none">{words}</p>
);

/** The still's frame, about 300 × 138: how much of it one picture must fill to be cut to it and not shown whole. */
const FRAME_RATIO = 300 / 138;
const FILLS = 0.62;

/** Is a still shown whole on the mat? Where cutting it to the frame would lose more than a little of it. PURE. */
export function shownWhole(still: { readonly width: number; readonly height: number }): boolean {
  if (still.width <= 0 || still.height <= 0) return true;
  const ratio = still.width / still.height;
  return Math.min(ratio, FRAME_RATIO) / Math.max(ratio, FRAME_RATIO) < FILLS;
}

/** An object's Live: the object as it lay on the desk when the card was made. */
function StillPicture({ still }: { readonly still: RefFace["still"] }): ReactElement {
  const [broken, setBroken] = useState(false);
  if (broken || still.src === "") return <NoPicture words={INSPECT_WORDS.noPicture} />;
  return (
    <div className="vf-card-inspect-mat" {...(shownWhole(still) ? { "data-whole": "" } : {})}>
      <img src={still.src} alt="" draggable={false} onError={() => setBroken(true)} />
      <span className="vf-card-inspect-live">
        <i />
        {INSPECT_WORDS.live}
      </span>
    </div>
  );
}

/** A picture: its print, whole, tilted as it was let go. */
function PrintPicture({ picture }: { readonly picture: ImageFace }): ReactElement {
  const [broken, setBroken] = useState(false);
  if (broken || picture.src === "") return <NoPicture words={INSPECT_WORDS.noPicture} />;
  const known = picture.width > 0 && picture.height > 0;
  const ratio = { "--vf-inspect-ratio": known ? picture.width / picture.height : 1.5 };
  return (
    <div className="vf-card-inspect-print" style={ratio as CSSProperties}>
      <img src={picture.src} alt="" draggable={false} onError={() => setBroken(true)} />
    </div>
  );
}

/** The most of a slip's words it ever sets: past this its seven lines are full. */
const SLIP_SHOWN = 900;

/** Words on a slip of their card's own stock. */
function Slip({
  card,
  words,
  mono = false,
}: {
  readonly card: Card;
  readonly words: string;
  readonly mono?: boolean;
}): ReactElement {
  return (
    <div
      className="vf-card-inspect-slip"
      style={slipStock(card)}
      {...(mono ? { "data-mono": "" } : {})}
    >
      <p>{words.slice(0, SLIP_SHOWN)}</p>
    </div>
  );
}

/** The slip's paper and its ink: the card's own stock's. */
function slipStock(card: Card): CSSProperties {
  const { name } = stockOf(card);
  return {
    "--vf-inspect-paper": `var(--vf-stock-${name})`,
    "--vf-inspect-ink": `var(--vf-stock-${name}-ink)`,
  } as CSSProperties;
}

/** A note's hand on its slip: its size, its lines' pitch, a wide letter's width (both of its size), and the slip's
 * padding at its two sides. */
const HAND = { size: 24, pitch: 1.16, letter: 0.42, lines: 7, sides: 28 } as const;

/** The lines words take in the desk's hand across `width` px, at the most `HAND.lines`: counted by a wide letter, so a
 * last line is never cut. PURE. */
export function handLines(words: string, width: number): number {
  const across = Math.floor(width / (HAND.size * HAND.letter));
  let lines = 0;
  for (const paragraph of words.split("\n")) {
    let at = 0;
    lines += 1;
    for (const word of paragraph.split(/\s+/u)) {
      const length = Array.from(word).length;
      if (at > 0 && at + 1 + length > across) {
        lines += 1;
        at = length;
      } else at += (at > 0 ? 1 : 0) + length;
    }
    if (lines >= HAND.lines) return HAND.lines;
  }
  return lines;
}

/** A text face: a note's words in its own hand, a terminal's copy as it stood, anything else as it is written. Words too
 * long to take at the press are read when the card is dealt, so there is no slip of them. */
function SlipPicture({
  card,
  face,
  width,
}: {
  readonly card: Card;
  readonly face: TextFace;
  readonly width: number;
}): ReactElement | null {
  const words = face.text.trim();
  if (words === "") return null;
  if (card.object?.preview.as !== "hand") {
    return <Slip card={card} words={words} mono={face.show.as === "term"} />;
  }
  const shown = words.slice(0, SLIP_SHOWN);
  const across = width - HAND.sides;
  return (
    <div className="vf-card-inspect-slip" data-hand="" style={slipStock(card)}>
      <HandWords
        words={shown}
        width={across}
        height={Math.ceil(handLines(shown, across) * HAND.size * HAND.pitch)}
        size={HAND.size}
        ink="var(--vf-inspect-ink)"
      />
    </div>
  );
}

/** The most of a file's first lines its page shows. */
const FILE_LINES = 9;

/** A file: its name over its first lines. */
function FilePicture({ face }: { readonly face: FileFace }): ReactElement {
  const lines = (face.lines ?? "").split("\n", FILE_LINES).join("\n").trimEnd();
  return (
    <div className="vf-card-inspect-file">
      <div className="vf-card-inspect-filename">
        <FieldGlyph name="document" size={15} />
        <b>{face.name}</b>
      </div>
      {lines !== "" && <pre>{lines}</pre>}
    </div>
  );
}

/** A session's facts as its pane's band says them now; what is not known is not said. */
export interface PaneFacts {
  /** "Working", "Idle", "Needs you", "Ended" */
  readonly state?: string;
  readonly tone?: "working" | "attention";
  /** "opus 5.5 · high" */
  readonly readout?: string;
  /** how much of its context it has used, percent */
  readonly context?: number;
}

/** An agent's or a plain terminal's Live: its pane as it is now, under the band's facts. `children`: its screen, or in
 * words why there is none. */
export function PanePicture({
  face,
  facts,
  children,
}: {
  readonly face: Extract<SessionFace, { who: "agent" | "terminal" }>;
  readonly facts: PaneFacts;
  readonly children: ReactNode;
}): ReactElement {
  const agent = face.who === "agent" ? face.agent : undefined;
  const place = face.who === "agent" ? face.project : face.desktop;
  const said = facts.state !== undefined || facts.readout !== undefined;
  return (
    <div className="vf-card-inspect-pane">
      <div className="vf-card-inspect-band">
        {face.who === "agent" && agent === undefined ? (
          <FieldGlyph name="agents" size={15} />
        ) : (
          <AgentMark id={agent ?? ""} shell={face.who === "terminal"} size={15} />
        )}
        <b>{sessionName(face)}</b>
        {place !== undefined && <span>{place}</span>}
      </div>
      {said && (
        <div className="vf-card-inspect-facts">
          {facts.state !== undefined && (
            <span className="vf-card-inspect-state" data-tone={facts.tone}>
              <i />
              {facts.state}
            </span>
          )}
          {facts.readout !== undefined && <span>{facts.readout}</span>}
          {facts.context !== undefined && (
            <span
              className="vf-card-inspect-context"
              style={{ "--vf-inspect-used": `${facts.context}%` } as CSSProperties}
            >
              <i />
              {`${Math.round(facts.context)}%`}
            </span>
          )}
        </div>
      )}
      <div className="vf-card-inspect-screen">{children}</div>
    </div>
  );
}

/** A spark's Live: its thread as Chat heads it, in small. `children`: its last words, or in words why there are none. */
export function SparkPicture({
  name,
  seed,
  status,
  children,
}: {
  readonly name: string;
  readonly seed: number;
  /** null: what it is doing is not known, so its star rests and no word is said */
  readonly status: SparkStatus | null;
  readonly children: ReactNode;
}): ReactElement {
  const needsYou = status !== null && SPARK_NEEDS_YOU.has(status);
  return (
    <div className="vf-card-inspect-thread">
      <div className="vf-card-inspect-threadhead">
        <SparkFace seed={seed} status={status ?? "ready"} size={30} live={status !== null} />
        <b>{name}</b>
        {status !== null && (
          <span {...(needsYou ? { "data-tone": "attention" } : {})}>{sparkStatusWord(status)}</span>
        )}
      </div>
      <p>{children}</p>
    </div>
  );
}
