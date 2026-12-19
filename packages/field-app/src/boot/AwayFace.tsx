import { UserFaceView } from "@vibefield/design-kit/face";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { shownFaces } from "../account/faces";
import type { FieldHost, FieldUserFace } from "../host";
import { type PauseActKind, type PausedVault, type PauseScreen, pauseScreen } from "../vault-pause";
import { leaveFor, QuitHeldRefusal } from "./switch";
import "./away.css";

// THE VAULT'S PAUSE SCREEN (DESIGN.md §8, added 2026-12-19; its words §9 "The vault's words while it is paused"). The
// boot splash's face while a person's vault cannot be opened: which cause, what is on the vault, and the acts that fit
// the cause. `AwayView` draws; `AwayFace` holds the window's doors. Boot-reachable: the kit's `/face` leaf and nothing
// of the panels.

const GHOST =
  "bg-white/10 text-[12px] font-medium text-white/80 transition-colors hover:bg-white/20 active:scale-95 disabled:pointer-events-none";
const LEAD =
  "bg-[var(--vf-mat-pill)] text-[12.5px] font-medium text-[var(--vf-mat-pill-ink)] transition-transform active:scale-95 disabled:pointer-events-none";

/** Another person on this Mac, as the roster shows them. */
export interface AwayPerson {
  readonly userId: string;
  readonly name: string;
  readonly face: FieldUserFace;
}

export interface AwayViewProps {
  readonly screen: PauseScreen;
  /** the acts this window has a door for: an act without one is not drawn */
  readonly doors: ReadonlySet<PauseActKind>;
  /** the act that runs, which says so in its label and holds the row */
  readonly working: PauseActKind | null;
  /** one line under the row: an act that did not go through, or an answer */
  readonly note: string | null;
  /** the other people on this Mac; none, and their line is not drawn */
  readonly others: readonly AwayPerson[];
  /** the people stand in the row's place */
  readonly choosing: boolean;
  /** the person being switched to, whose press holds the roster */
  readonly leaving: string | null;
  onAct(kind: PauseActKind): void;
  onChoose(open: boolean): void;
  onSwitch(person: AwayPerson, from: Element | null): void;
}

/** The screen, controller-free. */
export function AwayView({
  screen,
  doors,
  working,
  note,
  others,
  choosing,
  leaving,
  onAct,
  onChoose,
  onSwitch,
}: AwayViewProps): ReactElement {
  const acts = screen.acts.filter((act) => doors.has(act.kind));
  const people = screen.others && others.length > 0;
  return (
    <>
      <div className="vf-away-shade" />
      <div className="vf-field-words vf-away">
        <div className="vf-away-message" role="alert">
          <h1 className="vf-away-headline text-[17px] font-semibold text-white">
            {screen.headline}
          </h1>
          <p className="vf-away-body text-[13px] text-white/80">{screen.body}</p>
          {screen.last !== null && (
            <p className="vf-away-last text-[12px] text-[var(--vf-field-ink)]">{screen.last}</p>
          )}
        </div>
        {choosing && people ? (
          <div className="vf-away-acts" data-roster="">
            {others.map((person) => (
              <button
                key={person.userId}
                type="button"
                disabled={leaving !== null}
                className={`vf-away-person ${GHOST}`}
                onClick={(event) => onSwitch(person, event.currentTarget)}
              >
                <UserFaceView
                  emoji={person.face.emoji}
                  frame={person.face.frame}
                  size={28}
                  seed={person.userId}
                  legend={person.name}
                />
                {person.name}
              </button>
            ))}
            <button
              type="button"
              disabled={leaving !== null}
              className={`vf-away-act ${GHOST}`}
              onClick={() => onChoose(false)}
            >
              Back
            </button>
          </div>
        ) : (
          acts.length > 0 && (
            <div className="vf-away-acts">
              {acts.map((act, index) => (
                <button
                  key={act.kind}
                  type="button"
                  disabled={working !== null}
                  data-lead={index === 0 ? "" : undefined}
                  className={`vf-away-act ${index === 0 ? LEAD : GHOST}`}
                  onClick={() => onAct(act.kind)}
                >
                  {working === act.kind ? act.working : act.label}
                </button>
              ))}
            </div>
          )
        )}
        {note !== null && (
          <p className="vf-away-note text-[12px] text-[var(--vf-field-ink)]" role="status">
            {note}
          </p>
        )}
        {people && !choosing && (
          <p className="vf-away-others text-[11px] font-medium text-[var(--vf-field-ink)]">
            Other people on this Mac start as usual.{" "}
            <button
              type="button"
              disabled={working !== null}
              className="vf-away-link text-white/80 hover:text-white"
              onClick={() => onChoose(true)}
            >
              Switch user
            </button>
          </p>
        )}
      </div>
    </>
  );
}

/** What the window can do about a pause: the shell's doors, each optional as every host capability is. */
export type AwayDoors = Pick<
  FieldHost,
  "vaultMaintenance" | "updates" | "quit" | "usersList" | "usersSwitch"
>;

const NOTES = {
  locate: "VibeField couldn’t check that folder. Try again.",
  unshare: "VibeField couldn’t stop your links. Try again.",
  quit: "Couldn’t quit VibeField. Choose Quit from the VibeField menu.",
  update: "Couldn’t check for updates.",
} as const;

/** The pause screen over the window's doors. `onRetry` starts VibeField again for this person; `checking` says such a
 * start is being tried. */
export function AwayFace({
  pause,
  checking,
  doors,
  onRetry,
  now = Date.now,
}: {
  pause: PausedVault;
  checking: boolean;
  doors: AwayDoors;
  onRetry: () => void;
  now?: () => number;
}): ReactElement | null {
  const [working, setWorking] = useState<PauseActKind | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [others, setOthers] = useState<readonly AwayPerson[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { vaultMaintenance, updates, quit, usersList, usersSwitch } = doors;
  // The other people on this Mac, read once: a roster that cannot be read draws no line, never an empty one.
  useEffect(() => {
    if (usersList === undefined || usersSwitch === undefined) return;
    let current = true;
    void usersList()
      .then((roster) => {
        if (!current) return;
        const faces = shownFaces(roster.users);
        setOthers(
          roster.users
            .filter((user) => user.userId !== roster.attachedUserId)
            .map((user) => ({
              userId: user.userId,
              name: user.name,
              face: faces.get(user.userId)?.face ?? { emoji: "🦊" },
            })),
        );
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [usersList, usersSwitch]);

  const available = useMemo(() => {
    const set = new Set<PauseActKind>(["retry"]);
    if (vaultMaintenance !== undefined) set.add("locate").add("unshare");
    if (quit !== undefined) set.add("quit");
    if (updates !== undefined) set.add("update");
    return set;
  }, [vaultMaintenance, updates, quit]);

  // The screen's words are read once per cause: a line that says "today" does not change under the person.
  const screen = useMemo(() => pauseScreen(pause, now()), [pause, now]);
  if (screen === null) return null;

  /** One act at a time; whatever it answers, the row is the person's again. */
  const run = (kind: PauseActKind, act: () => Promise<string | null>): void => {
    setWorking(kind);
    setNote(null);
    void act()
      .catch(() => NOTES[kind as keyof typeof NOTES] ?? null)
      .then((said) => {
        if (!mounted.current) return;
        setWorking(null);
        setNote(said);
      });
  };

  const onAct = (kind: PauseActKind): void => {
    if (working !== null || checking) return;
    setNote(null);
    switch (kind) {
      case "retry":
        onRetry();
        return;
      case "locate":
      case "unshare":
        if (vaultMaintenance === undefined) return;
        run(kind, async () => {
          // Main asks and answers in its own box. Only a shell that cannot do it at all is said here.
          const result = await vaultMaintenance({ action: kind });
          // A vault bound again where it is opens at once.
          if (result.state === "done" && result.action === "locate") onRetry();
          return result.state === "unavailable" ? NOTES[kind] : null;
        });
        return;
      case "quit":
        if (quit === undefined) return;
        run(kind, async () => {
          await quit();
          return null;
        });
        return;
      case "update":
        if (updates === undefined) return;
        run(kind, async () => {
          const { outcome } = await updates.check();
          if (outcome === "up-to-date") return "VibeField is up to date.";
          if (outcome === "failed") return NOTES.update;
          return "Found a newer VibeField. Its progress, and Restart to Update when it’s ready, are in the VibeField menu.";
        });
        return;
    }
  };

  const onSwitch = (person: AwayPerson, from: Element | null): void => {
    if (usersSwitch === undefined || leaving !== null) return;
    setLeaving(person.userId);
    setNote(null);
    // The reload is the answer: only a refusal comes back here, and a press made while VibeField quits says nothing.
    void leaveFor(person, from, () => usersSwitch({ userId: person.userId })).catch(
      (cause: unknown) => {
        if (!mounted.current) return;
        setLeaving(null);
        if (!(cause instanceof QuitHeldRefusal)) setNote(`Couldn’t switch to ${person.name}.`);
      },
    );
  };

  return (
    <AwayView
      screen={screen}
      doors={available}
      working={checking ? "retry" : working}
      note={note}
      others={others}
      choosing={choosing}
      leaving={leaving}
      onAct={onAct}
      onChoose={setChoosing}
      onSwitch={onSwitch}
    />
  );
}
