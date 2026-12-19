import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  emptySetupLedger,
  SetupLedger,
  type SetupMomentAnswer,
  type SetupMomentKey,
  type SetupStep,
  type SetupStepState,
  setupMomentState,
  setupStepState,
  setupStorageImported,
  setupTutorialRecord,
  setupTutorialsUnread,
  type TutorialChapter,
  type TutorialState,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";

// The Setup Assistant's ledger (track AO, AO-2; design-03 §4.3's `setup.*`):
// which of its steps this user answered and which they put off, so a quit
// resumes at the first unanswered pane (W6) and Settings' "Finish setting up"
// lists what was put off. fieldd's truth, one file per user
// (`LAYOUT.SETUP_LEDGER_FILE`), loaded once and written atomically on change —
// the enrollment record's discipline (agent-index.ts), for a smaller record.

/** SH-1 (track SH; DESIGN.md §8 "Tutorials", "Kept") — what a tutorial answer may replace, by the
 * state it finds (the row) and the answer (the column): `write`, or `keep` (the row stands and
 * nothing is written). Every cell is said. `declined` is Not now, final against an offer
 * (SH-L16): only the person's own Start moves it. A started row is written again at a new step
 * (Back may lower it), and Again starts a finished chapter over. An offer never lands on a chapter
 * already begun, declined or done. */
export const TUTORIAL_REPLACE: Readonly<
  Record<TutorialState, Readonly<Record<TutorialState, "write" | "keep">>>
> = {
  offered: { offered: "keep", declined: "write", started: "write", finished: "keep" },
  declined: { offered: "keep", declined: "keep", started: "write", finished: "keep" },
  started: { offered: "keep", declined: "keep", started: "write", finished: "write" },
  finished: { offered: "keep", declined: "keep", started: "write", finished: "keep" },
};

export interface SetupLedgerStoreOptions {
  /** the ledger's absolute path (LAYOUT.SETUP_LEDGER_FILE under the user root) */
  path: string;
  now?: () => Date;
  logger?: Logger;
}

export class SetupLedgerStore {
  private ledger: SetupLedger;
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly listeners = new Set<(ledger: SetupLedger) => void>();

  constructor(private readonly opts: SetupLedgerStoreOptions) {
    this.logger = opts.logger ?? createNoopLogger();
    this.now = opts.now ?? (() => new Date());
    this.ledger = this.load();
    const unread = setupTutorialsUnread(this.ledger);
    if (unread.length > 0) {
      this.logger.warn(
        "fieldd.setup.tutorials_unread",
        "The setup ledger holds tutorial rows this build cannot read; they are carried, never read",
        { chapters: unread },
      );
    }
  }

  /** a deep copy — callers never hold the live ledger */
  snapshot(): SetupLedger {
    return structuredClone(this.ledger);
  }

  /** Record one step's answer. Declarative: the answer it already holds is not
   * written again. A row a newer build wrote for this step is replaced, since
   * the person has just answered it here. `imported` (Storage answered by
   * bringing in an exported vault, 2026-12-19) is part of the answer, and it is
   * kept: a vault brought in stays brought in, so Storage answered again without
   * the mark keeps the one it holds. Returns whether the ledger changed. */
  answer(step: SetupStep, state: SetupStepState, imported = false): boolean {
    const mark =
      step === "storage" &&
      state === "answered" &&
      (imported || setupStorageImported(this.ledger));
    if (
      setupStepState(this.ledger, step) === state &&
      (step !== "storage" || setupStorageImported(this.ledger) === mark)
    ) {
      return false;
    }
    this.ledger.steps[step] = {
      state,
      at: this.now().toISOString(),
      ...(mark ? { imported: true } : {}),
    };
    this.commit();
    return true;
  }

  /** AO-6b (AO-D15) — record one moment's answer beside the steps (Not now
   * retires it for good). Declarative, and a newer build's row for it is
   * replaced, as `answer` does — except `asked` (TS-4), whose answer is its
   * time: each saying is written, and it never replaces `retired`, which is for
   * good. An `owed` moment (TS-6) is replaced by either. Returns whether the
   * ledger changed. */
  moment(moment: SetupMomentKey, state: SetupMomentAnswer): boolean {
    const held = setupMomentState(this.ledger, moment);
    if (held === "retired" && state === "asked") return false;
    if (held === state && state !== "asked") return false;
    this.ledger.moments = {
      ...(this.ledger.moments ?? {}),
      [moment]: { state, at: this.now().toISOString() },
    };
    this.commit();
    return true;
  }

  /** TS-6 (TS-D13) — owe a moment: fieldd's alone (a window answers through
   * `moment`), and written only on a moment with no row at all, readable or not,
   * so an answer, a saying or a newer build's row is never replaced. The answer
   * replaces it. Returns whether the ledger changed. */
  owe(moment: SetupMomentKey): boolean {
    if (this.ledger.moments?.[moment] !== undefined) return false;
    this.ledger.moments = {
      ...(this.ledger.moments ?? {}),
      [moment]: { state: "owed", at: this.now().toISOString() },
    };
    this.commit();
    return true;
  }

  /** SH-1 — record one tutorial chapter's answer, beside the moments, by TUTORIAL_REPLACE.
   * Declarative: a started row at the same step of the same count is not written again. With no
   * row, any answer is written. Over a row a newer build wrote, which this one cannot read, the
   * person's own acts (declined, started, finished) are written, since they have just acted here;
   * an offer is not, for it would ask again where a newer build may have closed the chapter.
   * Returns whether the ledger changed. */
  tutorial(chapter: TutorialChapter, state: TutorialState, step?: number, steps?: number): boolean {
    const held = setupTutorialRecord(this.ledger, chapter);
    if (held === undefined && this.ledger.tutorials?.[chapter] !== undefined && state === "offered")
      return false;
    if (held !== undefined) {
      if (TUTORIAL_REPLACE[held.state][state] === "keep") return false;
      if (held.state === state && held.step === step && held.steps === steps) return false;
    }
    const at = this.now().toISOString();
    this.ledger.tutorials = {
      ...(this.ledger.tutorials ?? {}),
      [chapter]: state === "started" ? { state, at, step, steps } : { state, at },
    };
    this.commit();
    return true;
  }

  /** Hide Finish setting up, or show it again. Returns whether it changed. */
  hide(hidden: boolean): boolean {
    if (this.ledger.hidden === hidden) return false;
    this.ledger.hidden = hidden;
    this.commit();
    return true;
  }

  /** Every change, as a fresh snapshot. */
  onChange(listener: (ledger: SetupLedger) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(): void {
    const bytes = `${JSON.stringify(this.ledger, null, 2)}\n`;
    mkdirSync(dirname(this.opts.path), { recursive: true, mode: 0o700 });
    const tmp = `${this.opts.path}.${process.pid}.tmp`;
    writeFileSync(tmp, bytes, { mode: 0o600 });
    durableRenameSync(tmp, this.opts.path);
    for (const listener of [...this.listeners]) listener(this.snapshot());
  }

  private load(): SetupLedger {
    let text: string;
    try {
      text = readFileSync(this.opts.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptySetupLedger();
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    const ledger = SetupLedger.safeParse(parsed);
    if (ledger.success) return ledger.data;
    // An unreadable ledger is set aside, never silently overwritten: the steps
    // it held are asked again (their homes still hold every one of them), and
    // the bytes stay for a human to look at.
    const aside = `${this.opts.path}.unreadable-${Date.now()}`;
    this.logger.error(
      "fieldd.setup.ledger_unreadable",
      "The setup ledger is unreadable; set aside, starting from an empty ledger",
      undefined,
      { aside, issue: ledger.error.issues[0]?.message ?? "invalid json" },
    );
    try {
      renameSync(this.opts.path, aside);
    } catch {
      // nothing more to do: the next answer overwrites it
    }
    return emptySetupLedger();
  }
}
