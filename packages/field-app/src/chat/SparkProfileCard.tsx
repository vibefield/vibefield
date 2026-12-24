import { catalogEntry } from "@vibefield/contracts";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import { type ReactElement, type Ref, useId } from "react";
import { rowFactsOf } from "./crew-card";
import type { SparkEntry } from "./spark-status";
import "./spark-profile.css";

// A SPARK'S PROFILE, THE CARD (SA-14, 2026-12-24; DESIGN.md §8 "Chat's thread", "Its profile"): the agent the spark
// thinks with, its mark and its label in the catalog, and under it the model its session runs on, while it is awake. The
// face and the name stand over it in the head, so it says neither twice. Controller-free, so the catalog mounts this
// exact markup on fixtures; hanging it, folding it and handing it the keyboard are `SparkName`'s.

export interface SparkProfileCardProps {
  entry: SparkEntry;
  /** what the name's button says it opens */
  id?: string | undefined;
  /** the card itself, which takes the keyboard as it opens */
  ref?: Ref<HTMLDivElement> | undefined;
}

export function SparkProfileCard({ entry, id, ref }: SparkProfileCardProps): ReactElement {
  const { spark, run, awake } = entry;
  const wordsId = useId();
  // the live run's, spelled as a crew's card spells a member's; asleep, the run that ended may still be on the board
  const model = awake && run !== null ? rowFactsOf(run).model : undefined;
  return (
    <div
      ref={ref}
      id={id}
      className="vf-spark-profile"
      role="dialog"
      aria-label={`${spark.name}'s profile`}
      aria-describedby={wordsId}
      tabIndex={-1}
      // it holds the keyboard, so no key pressed in it is the desk's: the desk's keymap hears the whole window
      data-canvas-keyboard=""
    >
      <div className="vf-spark-profile-row">
        <span className="vf-spark-profile-mark" aria-hidden="true">
          <AgentIcon providerId={spark.agent} />
        </span>
        <span id={wordsId} className="vf-spark-profile-words">
          <span className="vf-spark-profile-agent">
            {catalogEntry(spark.agent)?.label ?? spark.agent}
          </span>
          {model === undefined ? null : <span className="vf-spark-profile-model">{model}</span>}
        </span>
      </div>
    </div>
  );
}
