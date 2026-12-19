import { UiButton } from "@vibefield/design-kit/primitives";
import type { ReactElement } from "react";
import "./settings-ask.css";

// A CLEAR ASKED ONCE, IN THE PAGE (track HR, HR-V4, 2026-11-27; DESIGN.md §8 "Settings → History", each Clear…;
// "Settings → Sparks", Clear spark history…): the question stands under the row it clears, or at its section's edge,
// a box ringed by the strong hairline, corners 12, padded 10 12, 8 between its lines, at 12.5/18 in the primary ink,
// its first line the question at 600, its acts 6 apart: the danger pill, which says "Clearing…" while it runs (§7's
// running press), then Cancel. Settings → History's questions and Settings → Sparks' are this one box, and so is
// Storage's question before it removes old versions, whose pill says "Removing…" (2026-12-19).

export function SettingsAsk({
  label,
  lines,
  confirm,
  running = false,
  act = "clear",
  inset = false,
  onConfirm,
  onCancel,
}: {
  /** what the box is named for assistive tech: the act it asks about */
  label: string;
  /** the question first, then what goes, what comes back, what stays */
  lines: readonly string[];
  /** the danger pill's word ("Clear", "Clear spark history") */
  confirm: string;
  /** the clear runs: its pill says so and Cancel rests */
  running?: boolean;
  /** what the pill does, for its running word: a clear ("Clearing…") or a removal ("Removing…") */
  act?: "clear" | "remove";
  /** under a kind's row: 40 in, under the agent's label; otherwise at the section's edge */
  inset?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  return (
    <div
      className="vf-settings-ask"
      data-inset={inset ? "" : undefined}
      role="alertdialog"
      aria-label={label}
    >
      {lines.map((line, index) => (
        <p key={line} className={index === 0 ? "vf-settings-ask-question" : undefined}>
          {line}
        </p>
      ))}
      <div className="vf-settings-ask-acts">
        {act === "remove" ? (
          <UiButton variant="danger" running={running} onClick={onConfirm}>
            {running ? "Removing…" : confirm}
          </UiButton>
        ) : (
          <UiButton variant="danger" running={running} onClick={onConfirm}>
            {running ? "Clearing…" : confirm}
          </UiButton>
        )}
        <UiButton disabled={running} onClick={onCancel}>
          Cancel
        </UiButton>
      </div>
    </div>
  );
}
