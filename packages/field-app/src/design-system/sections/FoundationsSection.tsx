import { faceLiftHostClass, UserFaceView } from "@vibefield/design-kit/face";
import { projectInk, projectInkHue } from "@vibefield/design-kit/project-ink";
import {
  SPARK_NEEDS_YOU,
  SPARK_STATUSES,
  SparkFace,
  SparkFaceRenderer,
  SparkStage,
  sparkStatusWord,
} from "@vibefield/design-kit/spark-face";
import type { CSSProperties, ReactElement } from "react";
import { FACE_LADDER, FIXTURE_ME, FIXTURE_OTHERS } from "../account-fixtures";
import { Section, Specimen } from "../catalog-ui";
import { GlassFramePlate, GlassTierPlate } from "../GlassPreview";
import {
  FIXTURE_SPARKS,
  LIVE_SPARKS,
  SPARK_FRAMED_LADDER,
  SPARK_FREE_LADDER,
} from "../spark-fixtures";

const SURFACE_COLORS = [
  { label: "Canvas", token: "--vf-canvas-bg", value: "var(--vf-canvas-bg)" },
  { label: "Card", token: "--vf-card", value: "var(--vf-card)" },
  { label: "Deep card", token: "--vf-card-deep", value: "var(--vf-card-deep)" },
  { label: "Inset fill", token: "--vf-fill", value: "var(--vf-fill)" },
] as const;

const STATE_COLORS = [
  { label: "Healthy", token: "--vf-green", value: "var(--vf-green)" },
  { label: "Attention", token: "--vf-orange", value: "var(--vf-orange)" },
  { label: "Destructive", token: "--vf-red", value: "var(--vf-red)" },
  { label: "Content", token: "--vf-yellow", value: "var(--vf-yellow)" },
  { label: "Information", token: "--vf-cyan", value: "var(--vf-cyan)" },
  { label: "Selection", token: "--vf-select", value: "var(--vf-select)" },
] as const;

/** The first deals fieldd makes, as their inks (DESIGN.md §2.9): the golden
 * walk over the cool half, in the theme's tone — the catalog's theme switch
 * shows both. */
const PROJECT_INKS = Array.from({ length: 16 }, (_, ink) => ({
  label: `Deal ${ink} · ${Math.round(projectInkHue(ink))}°`,
  token: `projectInk(${ink})`,
  value: projectInk(ink),
}));

/** DESIGN.md §2.4's ramp, each tier on each chrome ground of the theme with the
 * floor it holds there (item 127): t1–t3 are words that are read, at 4.5:1; t4 is
 * only a mark or a control that is off, at 3:1. Row 32's catalog walk measures
 * these chips in pixels, so the tiers stand as the product's words do. */
const TEXT_RAMP_GROUNDS = [
  { label: "Chrome", token: "--vf-chrome-solid" },
  { label: "Canvas", token: "--vf-canvas-bg" },
  { label: "Fill", token: "--vf-fill" },
  { label: "Fill · hover", token: "--vf-fill-hover" },
] as const;

const TEXT_RAMP_TIERS = [
  { tier: "t1", label: "Primary", token: "--vf-text-primary", floor: "4.5" },
  { tier: "t2", label: "Secondary", token: "--vf-text-secondary", floor: "4.5" },
  { tier: "t3", label: "Tertiary", token: "--vf-text-tertiary", floor: "4.5" },
  { tier: "t4", label: "Faint · marks", token: "--vf-text-faint", floor: "3" },
] as const;

const ACCENT_COLORS = Array.from({ length: 8 }, (_, index) => ({
  label: `Accent ${index + 1}`,
  token: `--vf-accent-${index + 1}`,
  value: `var(--vf-accent-${index + 1})`,
}));

export function FoundationsSection(): ReactElement {
  return (
    <Section
      id="foundations"
      index="02"
      eyebrow="Foundations"
      title="One quiet foundation"
      description="Neutral chrome gives content and honest state the room to speak. Every sample below switches through the same light and dark tokens as the desktop renderer."
    >
      <div className="vf-ds-grid vf-ds-grid-2">
        <Specimen title="Surface palette" source="design-kit/tokens.css">
          <div className="vf-ds-swatches vf-ds-swatches-4">
            {SURFACE_COLORS.map((color) => (
              <ColorSwatch key={color.token} {...color} />
            ))}
          </div>
        </Specimen>
        <Specimen title="System color" source="DESIGN.md §2.5">
          <div className="vf-ds-swatches vf-ds-swatches-3">
            {STATE_COLORS.map((color) => (
              <ColorSwatch key={color.token} {...color} />
            ))}
          </div>
        </Specimen>
      </div>

      <Specimen title="Text ramp" source="DESIGN.md §2.4 · design-kit/tokens.css">
        <div className="vf-ds-text-ramp" data-ds-text-ramp="">
          {TEXT_RAMP_GROUNDS.map((ground) => (
            <div
              key={ground.token}
              className="vf-ds-text-ramp-ground"
              data-ramp-ground-of={ground.token}
              style={{ backgroundColor: `var(${ground.token})` }}
            >
              <code>{ground.label}</code>
              {TEXT_RAMP_TIERS.map((tier) => (
                <span
                  key={tier.tier}
                  className="vf-ds-text-ramp-chip"
                  data-ramp-tier={tier.tier}
                  data-ramp-ground={ground.token}
                  data-ramp-floor={tier.floor}
                  style={{ color: `var(${tier.token})` }}
                >
                  {`${tier.tier} ${tier.label}`}
                </span>
              ))}
            </div>
          ))}
        </div>
      </Specimen>

      <Specimen title="Organizational accents" source="design-kit/tokens.css · DESIGN.md §2.6">
        <div className="vf-ds-accent-line">
          {ACCENT_COLORS.map((color) => (
            <ColorSwatch key={color.token} {...color} compact />
          ))}
        </div>
      </Specimen>

      <Specimen
        title="Project inks · the cool half"
        source="design-kit/project-ink.ts · DESIGN.md §2.9"
      >
        <div className="vf-ds-accent-line">
          {PROJECT_INKS.map((color) => (
            <ColorSwatch key={color.token} {...color} compact />
          ))}
        </div>
      </Specimen>

      <Specimen title="Faces" source="design-kit/face.tsx · DESIGN.md §2.8">
        <div className="vf-ds-face-ladders">
          {(
            [
              { frame: "sticker", label: "Sticker · the default", person: FIXTURE_ME },
              { frame: "coin", label: "Coin · by choice", person: FIXTURE_OTHERS[0] ?? FIXTURE_ME },
            ] as const
          ).map(({ frame, label, person }) => (
            <div key={frame} className="vf-ds-face-ladder">
              <span className="vf-ds-face-ladder-label">{label}</span>
              <div className="vf-ds-face-rungs">
                {FACE_LADDER.map((size) => (
                  <figure key={size} className={`vf-ds-face-rung ${faceLiftHostClass}`}>
                    <UserFaceView
                      emoji={person.face.emoji}
                      frame={frame}
                      size={size}
                      seed={person.userId}
                      legend={frame === "coin" ? `${person.name} · example-org` : undefined}
                      label={`${person.name}, ${person.face.emoji}, ${size}px`}
                    />
                    <figcaption>{size}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Specimen>

      <Specimen
        title="Spark faces · the nineteen statuses"
        source="design-kit/spark-face · DESIGN.md §2.10"
      >
        <div className="vf-ds-spark-statuses">
          {SPARK_STATUSES.map(({ id, word }) => (
            <figure key={id} className="vf-ds-face-rung">
              <SparkFace seed={FIXTURE_SPARKS[0].seed} status={id} size={40} />
              <figcaption>{SPARK_NEEDS_YOU.has(id) ? `${word} · needs you` : word}</figcaption>
            </figure>
          ))}
        </div>
      </Specimen>

      <Specimen
        title="Spark faces · framed and free"
        source="design-kit/spark-face · DESIGN.md §2.10"
      >
        <SparkLadders />
      </Specimen>

      <div className="vf-ds-grid vf-ds-grid-2">
        <Specimen title="Spark faces · live on a stage" source="design-kit/spark-face/stage.tsx">
          <SparkStage className="vf-ds-spark-stage">
            <ul className="vf-ds-spark-rows">
              {LIVE_SPARKS.map(({ name, seed, status }) => (
                <li key={name}>
                  <SparkFace seed={seed} status={status} size={40} live />
                  <span>{name}</span>
                  <span className="vf-ds-spark-word">{sparkStatusWord(status)}</span>
                </li>
              ))}
            </ul>
          </SparkStage>
        </Specimen>
        <Specimen
          title="Spark faces · without WebGL2, the flat star"
          source="design-kit/spark-face/flat-star.ts"
        >
          <SparkFaceRenderer renderer="flat">
            <SparkLadders />
          </SparkFaceRenderer>
        </Specimen>
      </div>

      <div className="vf-ds-grid vf-ds-grid-2">
        <Specimen title="Type ramp" source="DESIGN.md §3">
          <div className="vf-ds-type-ramp">
            <div>
              <span>Eyebrow · 10</span>
              <p className="vf-ds-type-eyebrow">Field activity</p>
            </div>
            <div>
              <span>Label · 12</span>
              <p className="vf-ds-type-label">Needs approval · 4m</p>
            </div>
            <div>
              <span>Body · 14</span>
              <p className="vf-ds-type-body">Everything on the field stays within reach.</p>
            </div>
            <div>
              <span>Hero numeral · 34</span>
              <p className="vf-ds-type-data">64°</p>
            </div>
            <div>
              <span>Mono fact · 12</span>
              <p className="vf-ds-type-mono">agent_02 · 00:04:18</p>
            </div>
          </div>
        </Specimen>
        <Specimen title="Geometry & elevation" source="DESIGN.md §4–5">
          <div className="vf-ds-geometry-row">
            <GeometrySample radius="22px" label="Card" />
            <GeometrySample radius="32px" label="Island" />
            <GeometrySample radius="40px" label="Sheet" />
          </div>
          <div className="vf-ds-shadow-row">
            <div className="vf-ds-shadow-card" data-level="resting">
              resting
            </div>
            <div className="vf-ds-shadow-card" data-level="island">
              island
            </div>
            <div className="vf-ds-shadow-card" data-level="lifted">
              lifted
            </div>
          </div>
        </Specimen>
      </div>

      <Specimen title="Liquid glass" source="design-kit/glass · DESIGN.md §5 (LG-1, LG-2a)">
        <div className="vf-ds-glass-plates">
          <GlassTierPlate />
          <GlassFramePlate view="canvas" />
          <GlassFramePlate view="covered" />
        </div>
        <p className="vf-ds-specimen-note">
          The frame's four floating pieces over a busy desk: the kit's primitive at their sizes,
          then the shipping line and closed name pill on Canvas, and the package circle and the
          Peek's circle under a cover. Each wears the plain glass while its size moves, and the lens
          and the rim's light made for its size once it has held still for 120ms; under reduced
          transparency, the solid chrome.
        </p>
      </Specimen>

      <Specimen title="Motion vocabulary" source="design-kit/tokens.css">
        <div className="vf-ds-motion-grid">
          <MotionSample name="Island" token="--vf-ease-island" duration="600ms" />
          <MotionSample name="Lift" token="--vf-ease-lift" duration="180ms" />
          <MotionSample name="Pop" token="--vf-ease-pop" duration="280ms" />
        </div>
      </Specimen>
    </Section>
  );
}

/** Both forms on the sizes §2.10's surfaces wear, each face a different deal. */
function SparkLadders(): ReactElement {
  return (
    <div className="vf-ds-face-ladders">
      {(
        [
          { framed: true, label: "Framed · on its disc", ladder: SPARK_FRAMED_LADDER },
          { framed: false, label: "Free · the star alone", ladder: SPARK_FREE_LADDER },
        ] as const
      ).map(({ framed, label, ladder }) => (
        <div key={label} className="vf-ds-face-ladder">
          <span className="vf-ds-face-ladder-label">{label}</span>
          <div className="vf-ds-face-rungs">
            {ladder.map((size, index) => {
              const spark = FIXTURE_SPARKS[index % FIXTURE_SPARKS.length] ?? FIXTURE_SPARKS[0];
              return (
                <figure key={size} className="vf-ds-face-rung">
                  <SparkFace
                    seed={spark.seed}
                    status="ready"
                    size={size}
                    framed={framed}
                    label={`${spark.name}, Ready, ${size}px`}
                  />
                  <figcaption>{size}</figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function ColorSwatch({
  label,
  token,
  value,
  compact = false,
}: {
  label: string;
  token: string;
  value: string;
  compact?: boolean;
}): ReactElement {
  return (
    <div className={`vf-ds-swatch ${compact ? "is-compact" : ""}`}>
      <span style={{ background: value }} />
      <div>
        <strong>{label}</strong>
        <code>{token}</code>
      </div>
    </div>
  );
}

function GeometrySample({ radius, label }: { radius: string; label: string }): ReactElement {
  return (
    <div>
      <span style={{ borderRadius: radius }} />
      <strong>{radius}</strong>
      <small>{label}</small>
    </div>
  );
}

function MotionSample({
  name,
  token,
  duration,
}: {
  name: string;
  token: string;
  duration: string;
}): ReactElement {
  return (
    <div
      className="vf-ds-motion-sample"
      style={{ "--motion-ease": `var(${token})` } as CSSProperties}
    >
      <div>
        <span />
      </div>
      <strong>{name}</strong>
      <code>
        {duration} · {token}
      </code>
    </div>
  );
}
