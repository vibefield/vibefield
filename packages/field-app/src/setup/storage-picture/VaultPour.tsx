import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import { type CSSProperties, type ReactElement, useId, useState } from "react";
import { STORAGE_WORDS } from "../storage-words";
import "./vault-pour.css";

// The Storage step's picture, poured in (track VS, VS-D16 (b), 2026-12-19; DESIGN.md §8 "The Setup Assistant's
// Storage step", §5 "The Storage step's picture", §13 "A picture is never a glyph"). A box with its top open, in the
// solid chrome, the drive's name on its plate; the light its mouth lets out rising as a cone; ten kinds of data on the
// Devices step's discs, each fallen part of the way down its own line into the box; and a key that names the kinds.
// Two drawings — the box's back with the light, and its front — so the discs pass between them. It arrives and then
// stands (§6: it waits on no fact, so it never loops); under reduced motion it stands from the first frame.

type Kind = keyof typeof STORAGE_WORDS.kinds;

/** The kinds in the key's order, each with the set's glyph for it. */
const KINDS: ReadonlyArray<readonly [Kind, GlyphName]> = [
  ["conversations", "message"],
  ["apps", "package"],
  ["pages", "document"],
  ["notes", "type-text"],
  ["pictures", "type-image"],
  ["appData", "folder"],
];

/** The ten discs: a kind, and where its line starts at the cone's top (the picture's own px). */
const POUR: ReadonlyArray<readonly [Kind, number, number]> = [
  ["conversations", 96, 14],
  ["apps", 408, 8],
  ["pictures", 200, 4],
  ["pages", 470, 30],
  ["notes", 70, 34],
  ["appData", 330, 22],
  ["conversations", 256, 36],
  ["pictures", 506, 12],
  ["apps", 150, 50],
  ["notes", 420, 54],
];

/** Where every line ends: the box's open mouth. */
const MOUTH = { x: 280, y: 106 } as const;

/** How far down its line a disc stands, by its place among the ten. */
const STANDS = [0.06, 0.22, 0.38, 0.54, 0.7] as const;

/** One disc after another, as the Devices step's constellation arrives (DESIGN.md §6). */
const ARRIVAL_STAGGER_MS = 90;

const GLYPH: Readonly<Record<Kind, GlyphName>> = Object.fromEntries(KINDS) as Record<
  Kind,
  GlyphName
>;

/** A disc's place: where it stands on its line, its size there, and where its fall begins. */
export function pourDisc(
  index: number,
  start: { readonly x: number; readonly y: number },
): { x: number; y: number; scale: number } {
  const t = STANDS[index % STANDS.length] ?? 0;
  return {
    x: start.x + (MOUTH.x - start.x) * t,
    y: start.y + (MOUTH.y - start.y) * t,
    scale: 1 - 0.5 * t,
  };
}

export function VaultPour({ drive }: { drive: string }): ReactElement {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [lit, setLit] = useState<Kind | null>(null);
  return (
    <div className="vf-pour" data-lit={lit ?? undefined}>
      <svg className="vf-pour-art" viewBox="0 0 560 176" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-light`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" style={{ stopColor: "var(--vf-pour-light-near)" }} />
            <stop offset="0.6" style={{ stopColor: "var(--vf-pour-light-far)" }} />
            <stop offset="1" style={{ stopColor: "var(--vf-pour-light-far)", stopOpacity: 0 }} />
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" style={{ stopColor: "var(--vf-foreground)", stopOpacity: 0.2 }} />
            <stop offset="1" style={{ stopColor: "var(--vf-foreground)", stopOpacity: 0 }} />
          </linearGradient>
          <linearGradient id={`${id}-hole`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--vf-pour-hole)" }} />
            <stop offset="1" style={{ stopColor: "var(--vf-pour-hole-foot)" }} />
          </linearGradient>
          <radialGradient id={`${id}-shadow`}>
            <stop offset="0" style={{ stopColor: "var(--vf-pour-shadow)" }} />
            <stop offset="1" style={{ stopColor: "var(--vf-pour-shadow)", stopOpacity: 0 }} />
          </radialGradient>
          <filter id={`${id}-blur`} x="-50%" y="-300%" width="200%" height="700%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        <ellipse cx="280" cy="171" rx="92" ry="6" fill={`url(#${id}-shadow)`} />
        <path d="M232 106 H328 L536 0 H24 Z" fill={`url(#${id}-light)`} />
        <path d="M232 106 L24 0 M328 106 L536 0" fill="none" stroke={`url(#${id}-edge)`} />
        <path className="vf-pour-top" d="M220 101 H340 L352 115 H208 Z" strokeLinejoin="round" />
        <path d="M230 103 H330 L339 113 H221 Z" fill={`url(#${id}-hole)`} />
        <ellipse
          className="vf-pour-glow"
          cx="280"
          cy="105"
          rx="54"
          ry="6"
          filter={`url(#${id}-blur)`}
        />
      </svg>
      <div className="vf-pour-discs" aria-hidden="true">
        {POUR.map(([kind, x, y], index) => {
          const stand = pourDisc(index, { x, y });
          return (
            <span
              key={`${kind}:${x}`}
              className="vf-pour-disc"
              data-kind={kind}
              data-dim={lit !== null && lit !== kind ? "" : undefined}
              style={
                {
                  "--vf-pour-x": `${stand.x}px`,
                  "--vf-pour-y": `${stand.y}px`,
                  "--vf-pour-scale": String(stand.scale),
                  "--vf-pour-from-x": `${x}px`,
                  "--vf-pour-from-y": `${y}px`,
                  "--vf-pour-delay": `${index * ARRIVAL_STAGGER_MS}ms`,
                } as CSSProperties
              }
            >
              <span className="vf-pour-disc-face">
                <FieldGlyph name={GLYPH[kind]} size={14} />
              </span>
            </span>
          );
        })}
      </div>
      <svg className="vf-pour-art" viewBox="0 0 560 176" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--vf-pour-face)" }} />
            <stop offset="1" style={{ stopColor: "var(--vf-pour-face-foot)" }} />
          </linearGradient>
        </defs>
        <path
          className="vf-pour-front"
          d="M208 115 H352 V157 Q352 170 339 170 H221 Q208 170 208 157 Z"
          fill={`url(#${id}-face)`}
        />
        <path className="vf-pour-rim" d="M209 115.5 H351" />
        <rect className="vf-pour-plate-edge" x="220" y="124" width="120" height="36" rx="8" />
      </svg>
      <span className="vf-pour-plate" aria-hidden="true">
        {drive}
      </span>
      <ul className="vf-pour-key">
        {KINDS.map(([kind, glyph]) => (
          <li
            key={kind}
            onPointerEnter={() => setLit(kind)}
            onPointerLeave={() => setLit((was) => (was === kind ? null : was))}
          >
            <FieldGlyph name={glyph} size={14} />
            <span>{STORAGE_WORDS.kinds[kind]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
