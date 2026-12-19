import { z } from "zod";

// The Setup Assistant's ledger (design-03 §4.3's `setup.*`; track AO, AO-2 —
// draft/thinking-agent-onboarding.md §5). fieldd's truth for which of the
// assistant's steps a person answered and which they put off: a quit resumes at
// the first unanswered pane (W6), and Settings' "Finish setting up" lists what
// was put off (AO-D10) — never what was declined (AO-L6: skipped is not no).
//
// One file per user (`LAYOUT.SETUP_LEDGER_FILE`), written atomically by fieldd.
// The doors (`setup.get`/`.subscribe`/`.answer`/`.hide`) ride `settings.manage`
// and answer only a trusted desktop caller — the wizard and Settings. TS-only:
// field-native reads none of it (gen-jsonschema.ts's agent-plane rule).

/** The steps the assistant records, in its order. `storage` (2026-12-19, track VS; DESIGN.md §8 "The Setup
 * Assistant's Storage step"): where the person's vault lives, answered once it stands where they chose — on its drive,
 * moved to another, or replaced by an exported vault brought in (`imported`). */
export const SETUP_STEPS = ["storage", "agents", "profiles", "history", "devices"] as const;
export const SetupStep = z.enum(SETUP_STEPS);
export type SetupStep = z.infer<typeof SetupStep>;

/** `answered` — the person decided, yes or no, and the step is never listed
 * again. `later` — put off ("Not now"): Finish setting up lists it until it is
 * answered, here or on its page. */
export const SETUP_STEP_STATES = ["answered", "later"] as const;
export const SetupStepState = z.enum(SETUP_STEP_STATES);
export type SetupStepState = z.infer<typeof SetupStepState>;

export const SetupStepRecord = z
  .object({
    state: SetupStepState,
    /** when it was recorded (ISO-8601) */
    at: z.string().min(1),
    /** Storage's row alone: this setup brought in an exported vault, so Profiles and History say what came with it */
    imported: z.literal(true).optional(),
  })
  .passthrough();
export type SetupStepRecord = z.infer<typeof SetupStepRecord>;

export const SETUP_LEDGER_FORMAT = 1;

/** AO-6b (AO-D15, ruled (a) by James 2026-10-27) — a moment: a reminder tied to
 * a moment of need, shown once (the page's "One moment each"). `<name>`, or
 * `<name>:<key>` for one of many — one record per name and key; the name ends at
 * the first colon, and a key is printable ASCII without spaces, up to 256 (a
 * device id's bound, DEVICE_LIMITS.DEVICE_ID_CHARS). `limit` is the limit moment
 * (AO-D11); `agent-past:<agent>` is a new agent with a past, one per agent (the
 * catalog id); track TS's notices are `device-joined:<deviceId>` and
 * `renewal-notice:<YYYY-MM-DD>` (TS-D18, ruled (d) by James 2026-10-27), and its
 * asks to connect are `connect-ask:<place>` (TS-4, TS-D7). Open, so a newer
 * build's moment rides through. */
export const SetupMomentKey = z.string().regex(/^[a-z][a-z0-9-]{0,31}(?::[\x21-\x7E]{1,256})?$/);
export type SetupMomentKey = z.infer<typeof SetupMomentKey>;

/** `retired` — the person said Not now (or acted on it): it never shows again.
 * `asked` (TS-4, TS-D7) — said, and it may be said again: its `at` is when it was
 * last said, and the reader keeps its own quiet from there (each place once per
 * 30 days, one a day across them). It never replaces `retired`.
 * `owed` (TS-6, TS-D13) — not said yet, and due: fieldd writes it when a link
 * lands, on a moment with no row at all, and only fieldd writes it (a window's
 * answers are `SetupMomentAnswer`). The answer replaces it. */
export const SETUP_MOMENT_STATES = ["retired", "asked", "owed"] as const;
export const SetupMomentState = z.enum(SETUP_MOMENT_STATES);
export type SetupMomentState = z.infer<typeof SetupMomentState>;

/** What a window may answer a moment with (`setup.moment`): `owed` is fieldd's. */
export const SETUP_MOMENT_ANSWERS = ["retired", "asked"] as const;
export const SetupMomentAnswer = z.enum(SETUP_MOMENT_ANSWERS);
export type SetupMomentAnswer = z.infer<typeof SetupMomentAnswer>;

/** TS-6 (TS-D13 = A; DESIGN.md §8 "The sync question") — the question a link
 * owes: asked once, at the first new field after connecting. A link that lands
 * keeps each field with no answer of its own on this Mac and writes this moment
 * `owed`; the question's answer retires it. */
export const SYNC_QUESTION_MOMENT = "sync-question";

/** HR-V2 (2026-11-26, HR-D31; DESIGN.md §8 "History keeps what you run") — the update row History owes once: fieldd
 * writes it `owed` when it first moves a format-1 enrollment record to format 2, and only when that record had
 * brought no agent's past in (`enabled_kinds` empty). A fresh install writes nothing, so never sees it. OK and History
 * Settings… answer it `retired`. */
export const HISTORY_KEPT_MOMENT = "history-kept";

export const SetupMomentRecord = z
  .object({ state: SetupMomentState, at: z.string().min(1) })
  .passthrough();
export type SetupMomentRecord = z.infer<typeof SetupMomentRecord>;

/** The ledger, on disk and on the wire alike. `steps` is keyed by step, and its
 * rows are read one at a time (`setupStepState`): a row from a newer build — a
 * step or a state this one has never heard of — is carried and never read, so
 * an older build never erases a newer one's answer. `hidden`: the person hid
 * Finish setting up; every step still lives on its page. `moments` (AO-6b) is
 * keyed by moment and read the same way (`setupMomentState`); absent from a
 * ledger written before AO-6b. `tutorials` (SH-1) is keyed by chapter and read
 * the same way (`setupTutorialRecord`); absent from a ledger written before
 * SH-1. */
export const SetupLedger = z
  .object({
    format: z.literal(SETUP_LEDGER_FORMAT),
    steps: z.record(z.string(), z.unknown()),
    hidden: z.boolean(),
    moments: z.record(z.string(), z.unknown()).optional(),
    tutorials: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
export type SetupLedger = z.infer<typeof SetupLedger>;

/** `setup.answer` — one step's answer. Declarative: the same answer twice is
 * written once. `imported` marks Storage answered by bringing in a vault, and
 * rides with no other answer. */
export const SetupAnswerParams = z
  .object({ step: SetupStep, state: SetupStepState, imported: z.literal(true).optional() })
  .passthrough()
  .refine((p) => p.imported === undefined || (p.step === "storage" && p.state === "answered"), {
    message: "imported rides with storage answered alone",
  });
export type SetupAnswerParams = z.infer<typeof SetupAnswerParams>;

/** `setup.hide` — hide Finish setting up, or show it again. */
export const SetupHideParams = z.object({ hidden: z.boolean() }).passthrough();
export type SetupHideParams = z.infer<typeof SetupHideParams>;

/** `setup.moment` (AO-D15) — one moment's answer, beside the steps: Not now
 * retires it for good. Declarative: the same answer twice is written once —
 * except `asked`, whose answer is its time, so each saying is written. A window
 * never owes a moment (TS-6): `owed` is refused here. */
export const SetupMomentParams = z
  .object({ moment: SetupMomentKey, state: SetupMomentAnswer })
  .passthrough();
export type SetupMomentParams = z.infer<typeof SetupMomentParams>;

/** A ledger with no rows: a user the assistant has not asked yet, or one who
 * set up before it kept a ledger (AO-D12). */
export function emptySetupLedger(): SetupLedger {
  return { format: SETUP_LEDGER_FORMAT, steps: {}, hidden: false };
}

/** A step's recorded state; undefined while it has no row it can read. */
export function setupStepState(ledger: SetupLedger, step: SetupStep): SetupStepState | undefined {
  const row = SetupStepRecord.safeParse(ledger.steps[step]);
  return row.success ? row.data.state : undefined;
}

/** Whether this setup brought in an exported vault: Storage's row, answered with its `imported` mark. */
export function setupStorageImported(ledger: SetupLedger): boolean {
  const row = SetupStepRecord.safeParse(ledger.steps.storage);
  return row.success && row.data.state === "answered" && row.data.imported === true;
}

/** A moment's recorded state; undefined while it has no row it can read. */
export function setupMomentState(
  ledger: SetupLedger,
  moment: SetupMomentKey,
): SetupMomentState | undefined {
  return setupMomentRecord(ledger, moment)?.state;
}

/** A moment's record, with when it was answered (TS-4 keeps its quiet from an
 * `asked` row's `at`); undefined while it has no row it can read. */
export function setupMomentRecord(
  ledger: SetupLedger,
  moment: SetupMomentKey,
): SetupMomentRecord | undefined {
  const row = SetupMomentRecord.safeParse(ledger.moments?.[moment]);
  return row.success ? row.data : undefined;
}

/** SH-1 (track SH; DESIGN.md §8 "Tutorials", "Kept"): a tutorial chapter's record, kept beside
 * the moments. `offered`: the offer or its beacon was said. `declined`: Not now. Final against an
 * offer (SH-L16): only the person's own Start moves it. `started`: running or left, at `step` of
 * `steps`. A window shows "paused" and "left at step n" from this row, and fieldd never writes
 * them (SH-1, Q-B). `finished`: every step done; Again starts it over. */
export const TUTORIAL_STATES = ["offered", "declined", "started", "finished"] as const;
export const TutorialState = z.enum(TUTORIAL_STATES);
export type TutorialState = z.infer<typeof TutorialState>;

/** A chapter's id: an open key under a moment's name rule, so a newer build's chapter rides
 * through. The Mac's six are named here; the iPhone's are the kit's own (SH-9). */
export const TutorialChapter = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export type TutorialChapter = z.infer<typeof TutorialChapter>;
export const TUTORIAL_CHAPTERS = [
  "your-desk",
  "godview",
  "talk-to-an-agent",
  "your-hand",
  "search",
  "chat",
] as const;

export const SetupTutorialRecord = z
  .object({
    state: TutorialState,
    /** when it was recorded (ISO-8601) */
    at: z.string().min(1),
    /** started: the step it is at, 0-based */
    step: z.number().int().min(0).optional(),
    /** started: the chapter's step count when this was written, so a reader never trusts a step
     * past a chapter that shrank */
    steps: z.number().int().min(1).optional(),
  })
  .passthrough();
export type SetupTutorialRecord = z.infer<typeof SetupTutorialRecord>;

/** `setup.tutorial` (SH-1): one chapter's answer. `started` carries `step` < `steps`, and no other
 * state carries either. Declarative: fieldd's table decides what each answer replaces. */
export const SetupTutorialParams = z
  .object({
    chapter: TutorialChapter,
    state: TutorialState,
    step: z.number().int().min(0).optional(),
    steps: z.number().int().min(1).optional(),
  })
  .passthrough()
  .refine(
    (p) =>
      p.state === "started"
        ? p.step !== undefined && p.steps !== undefined && p.step < p.steps
        : p.step === undefined && p.steps === undefined,
    { message: "started carries step < steps; no other state carries either" },
  );
export type SetupTutorialParams = z.infer<typeof SetupTutorialParams>;

/** A chapter's record; undefined while it has no row it can read. A row it cannot read (a newer
 * build's state) is carried and never read; `setupTutorialsUnread` names such rows for the reader
 * to log. */
export function setupTutorialRecord(
  ledger: SetupLedger,
  chapter: TutorialChapter,
): SetupTutorialRecord | undefined {
  const row = SetupTutorialRecord.safeParse(ledger.tutorials?.[chapter]);
  return row.success ? row.data : undefined;
}

/** The chapters whose rows this build cannot read: logged by the reader as unknown, never
 * thrown. */
export function setupTutorialsUnread(ledger: SetupLedger): string[] {
  return Object.entries(ledger.tutorials ?? {})
    .filter(([, row]) => !SetupTutorialRecord.safeParse(row).success)
    .map(([chapter]) => chapter);
}

/** TS-4 (TS-D7, TS-L6; DESIGN.md §8 "Asking again") — the places that ask to
 * connect again after Not now, each a moment `connect-ask:<place>` written
 * `asked` each time it is said: the notice when the window closes with agents
 * running, and the line after a wait that outlasted ten minutes. The rows that
 * offer it (the face menu's, the status item's, the filters' ghost rows) are not
 * moments: they are there while this Mac is not connected. */
export const CONNECT_ASK_PLACES = ["away", "approval-wait"] as const;
export type ConnectAskPlace = (typeof CONNECT_ASK_PLACES)[number];

export const CONNECT_ASK = {
  /** each place is said at most once in this long */
  PLACE_QUIET_MS: 30 * 86_400_000,
  /** and at most one place is said in this long, across them */
  DAY_MS: 86_400_000,
} as const;

export function connectAskMoment(place: ConnectAskPlace): SetupMomentKey {
  return `connect-ask:${place}`;
}

/** Whether the ledger lets a place ask now: the person put Devices off (Not
 * now — never someone the assistant has not asked, and never a no), the place
 * was not said in the last 30 days, and no place was said in the last day. A
 * place retired is quiet for good (AO-D15), and only an `asked` time is a saying,
 * so another place's retired row spends no day. The link and the switch
 * (`mesh.connectAsks`) are the caller's to read. A row whose time cannot be read
 * keeps the quiet: asking less is the safe mistake. */
export function connectAskOpen(ledger: SetupLedger, place: ConnectAskPlace, now: number): boolean {
  if (setupStepState(ledger, "devices") !== "later") return false;
  for (const moment of Object.keys(ledger.moments ?? {})) {
    if (!moment.startsWith("connect-ask:")) continue;
    const row = setupMomentRecord(ledger, moment);
    if (row === undefined) continue;
    const own = moment === connectAskMoment(place);
    if (row.state === "retired") {
      if (own) return false;
      continue;
    }
    const at = Date.parse(row.at);
    if (!Number.isFinite(at)) return false;
    if (now - at < (own ? CONNECT_ASK.PLACE_QUIET_MS : CONNECT_ASK.DAY_MS)) return false;
  }
  return true;
}
