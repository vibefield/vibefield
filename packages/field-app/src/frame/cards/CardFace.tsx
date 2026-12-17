import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { type CSSProperties, type ReactElement, type RefObject, useMemo } from "react";
import { type CardStock, makerOf, marksOf, stockOf } from "./card-maker";
import type { Card, SessionFace } from "./cards-model";
import { cardName, HAND_WORDS, WAITING_WORDS } from "./cards-words";
import { AgentCard } from "./face/AgentCard";
import { Bloom, Drawing } from "./face/Drawing";
import { FileCard } from "./face/FileCard";
import { HandWords } from "./face/HandWords";
import { Marks } from "./face/Marks";
import { useNightHues } from "./face/night-hues";
import { ObjectStill } from "./face/ObjectStill";
import { Picture } from "./face/Picture";
import { SparkCard } from "./face/SparkCard";
import { TerminalCard } from "./face/TerminalCard";
import { Console, Words, wordsOf } from "./face/Words";
import { useCardPrint } from "./press/card-print";
import "./card.css";

/**
 * One card of the hand (CF, 2026-12-16; DESIGN.md §5 "The stock book", §8 "A card"): three things and nothing else. Its
 * stock, which says what made it; its marks along the top, each kind it can be dealt as; and its maker's own preview,
 * which takes the rest. It has no name on it, no window and no frame, and it keeps no state: it says what a thing is,
 * never what it is doing. A card picked up is the same card at 2.4×. Controller-free: the fan, the held layer, the
 * carried card and the catalog all draw a card through this, and each sets where it stands, its turn and its lift on its
 * own wrapper (the `--vf-cards-*` properties `card.css` reads) and says its name to a reader: what is drawn here is for
 * the eye alone.
 */

export interface CardFaceProps {
  readonly card: Card;
  /** Picked up (§8 "Picking one up"): the same face at 2.4×, on its stock's print at that size. */
  readonly held?: boolean;
  /** The reach brought it forward: its chip shows on its top right corner. */
  readonly reached?: boolean;
  /** Picked up, where its lamp stands (§5 "The lamp, live"): on its stock, under its face, so the light never lies on its
   * ink. The held layer lights the lamp in it and draws it as the card turns. */
  readonly ground?: RefObject<HTMLElement | null> | undefined;
  /** …and a picture's, whose gloss is its own: over the picture, cut to its outline. */
  readonly lamp?: RefObject<HTMLElement | null> | undefined;
  readonly onRemove?: () => void;
}

/** A card's paper and its one ink, by its stock's name; a night's are its spark's own hues, once they are known. */
function inksOf(stock: CardStock, hues: readonly [string, string] | null): CSSProperties {
  if (stock.name !== "night")
    return {
      "--card-stock": `var(--vf-stock-${stock.name})`,
      "--card-ink": `var(--vf-stock-${stock.name}-ink)`,
    } as CSSProperties;
  return hues === null
    ? {}
    : ({ "--card-deep": hues[0], "--card-deep-foot": hues[1] } as CSSProperties);
}

export function CardFace({
  card,
  held = false,
  reached = false,
  ground,
  lamp,
  onRemove,
}: CardFaceProps): ReactElement {
  const stock = useMemo(() => stockOf(card), [card]);
  const print = useCardPrint({ stock, held });
  const hues = useNightHues(stock);
  const bloom = card.object?.preview.as === "drawn" ? card.object.preview.drawing.bloom : undefined;
  return (
    <div
      className="vf-card"
      data-card={card.id}
      data-maker={makerOf(card)}
      data-stock={stock.name}
      style={inksOf(stock, hues)}
      {...(print === null ? {} : { "data-printed": "" })}
      {...(held ? { "data-held": "" } : {})}
      {...(card.waiting === true ? { "data-waiting": "" } : {})}
    >
      <i
        className="vf-card-stock"
        aria-hidden="true"
        {...(print === null ? {} : { style: { backgroundImage: `url("${print}")` } })}
      >
        {ground !== undefined && <i ref={ground} className="vf-card-ground" />}
      </i>
      {bloom !== undefined && <Bloom bloom={bloom} />}
      <div className="vf-card-face" aria-hidden="true">
        <Marks marks={marksOf(card)} />
        {previewOf(card, held, lamp)}
      </div>
      <i className="vf-card-gloss" aria-hidden="true" />
      {reached && (
        <button
          type="button"
          className="vf-card-x"
          title={HAND_WORDS.removeKey}
          aria-label={HAND_WORDS.removeCard(cardName(card))}
          aria-keyshortcuts="Backspace"
          tabIndex={-1}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onRemove?.();
          }}
        >
          <FieldGlyph name="close" size={13} />
        </button>
      )}
    </div>
  );
}

/** A note's hand on its card: its wrap the note's own, the 168 a note writes across taken to the card's 102, from the
 * marks' foot to its last baseline on 160. */
const HAND_SHEET = { width: 102, height: 134, size: (24 * 102) / 168 } as const;

/** What the card holds, as its maker shows it. */
function previewOf(card: Card, held: boolean, lamp: CardFaceProps["lamp"]): ReactElement {
  if (card.waiting === true) return <p className="vf-card-wait">{waitingWords(card)}</p>;
  const { object } = card;
  if (object?.preview.as === "hand") {
    return (
      <div className="vf-card-hand">
        <HandWords words={object.preview.words} {...HAND_SHEET} ink="var(--card-ink)" />
      </div>
    );
  }
  if (object?.preview.as === "drawn")
    return <Drawing drawing={object.preview.drawing} held={held} />;
  const still = stillOf(card);
  if (still !== null && object?.preview.as === "still")
    return <ObjectStill still={still} corner={object.preview.corner} />;
  const face = card.faces[0];
  switch (face.type) {
    case "session":
      return sessionOf(face, held);
    case "image":
    case "ref":
      return <Picture src={still?.src ?? ""} pips={card.faces.length} lamp={lamp} />;
    case "file":
      return <FileCard face={face} />;
    case "link":
      return <Words words={face.title === "" ? face.url : face.title} />;
    case "text":
      return face.show.as === "term" ? (
        <Console text={wordsOf(face)} />
      ) : (
        <Words words={wordsOf(face)} />
      );
  }
}

/** A live session, as what it is shows it. */
function sessionOf(session: SessionFace, held: boolean): ReactElement {
  switch (session.who) {
    case "agent":
      return <AgentCard session={session} />;
    case "terminal":
      return <TerminalCard session={session} />;
    case "spark":
      return <SparkCard session={session} held={held} />;
  }
}

/** The card's picture of what it was made from: its Live face's still, else its Picture's. */
function stillOf(
  card: Card,
): { readonly src: string; readonly width: number; readonly height: number } | null {
  for (const face of card.faces) {
    if (face.type === "ref") return face.still;
    if (face.type === "image") return face;
  }
  return null;
}

/** What a card says while it is still on its way in from another app (HN-D2): what is coming, where the system says it. */
function waitingWords(card: Card): string {
  const face = card.faces[0];
  if (face.type === "image") return WAITING_WORDS.image;
  if (face.type === "file") return face.name === "" ? WAITING_WORDS.letGo : face.name;
  return WAITING_WORDS.text;
}
