import type { AgentFieldRow, SparkSummary } from "@vibefield/contracts";
import type { ReactElement } from "react";
import { SparkName } from "../chat/SparkName";
import { SparkProfileCard } from "../chat/SparkProfileCard";
import { type SparkEntry, sparkEntriesOf } from "../chat/spark-status";
import { FIXTURE_VELA, fixtureRow } from "./chat-fixtures";

// A spark's profile on fixtures (SA-14, 2026-12-24; DESIGN.md §8 "Chat's thread", "Its profile"; docs/UI_SYSTEM.md): the
// SHIPPING name (`SparkName`), live, in a box that stands in for a head's words, and the SHIPPING card
// (`SparkProfileCard`), still, for each thing it can say: awake with its session's model, asleep, and an agent this
// build's catalog doesn't know. Each entry is the product's own reading (`sparkEntriesOf`) of Chat's fixture Vela and its
// own run's row. Nothing here reaches fieldd or a window's view; the markup and the CSS are the product's.

/** Vela as Chat reads it: its record, and its own run's row while the board has one. */
function velaOf(over: Partial<SparkSummary>, run?: Partial<AgentFieldRow>): SparkEntry {
  const rows =
    run === undefined
      ? []
      : [fixtureRow({ runtimeRunId: "run-vela", spark: FIXTURE_VELA.id, ...run })];
  const [entry] = sparkEntriesOf([{ ...FIXTURE_VELA, ...over }], rows);
  if (entry === undefined) throw new Error("the fixture Vela has no entry");
  return entry;
}

const OPUS = { id: "opus-5-5", displayName: "Opus 5.5" };
const AWAKE = velaOf({}, { model: OPUS });

const STILLS: readonly { readonly label: string; readonly entry: SparkEntry }[] = [
  { label: "Awake", entry: AWAKE },
  { label: "Asleep", entry: velaOf({ session: { runtimeRunId: "run-vela", live: false } }) },
  {
    label: "An agent the catalog doesn't know",
    entry: velaOf({ agent: "kestrel" }, { kind: "kestrel", label: "Kestrel", model: OPUS }),
  },
];

function PlateRow({ night }: { night: boolean }): ReactElement {
  return (
    <div className={night ? "vf-ds-spark-profile-plates dark" : "vf-ds-spark-profile-plates"}>
      <figure className="vf-ds-spark-profile-plate" data-live="">
        <div className="vf-ds-spark-profile-words">
          <SparkName entry={AWAKE} />
        </div>
        <figcaption className="vf-ds-spark-profile-label">Live: press the name</figcaption>
      </figure>
      {STILLS.map(({ label, entry }) => (
        <figure key={label} className="vf-ds-spark-profile-plate">
          <SparkProfileCard entry={entry} />
          <figcaption className="vf-ds-spark-profile-label">{label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/** The name live and the card's stills by this page's light, then by the Moon's. */
export function SparkProfilePlates(): ReactElement {
  return (
    <>
      <PlateRow night={false} />
      <PlateRow night />
    </>
  );
}
