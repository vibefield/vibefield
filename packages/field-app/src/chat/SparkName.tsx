import type { SparkId } from "@vibefield/contracts";
import {
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { subscribeActiveView } from "../frame/view-state";
import { peekHost } from "../host";
import { SparkProfileCard } from "./SparkProfileCard";
import type { SparkEntry } from "./spark-status";
import "./spark-profile.css";

// A SPARK'S NAME IN A HEAD, THE WAY TO ITS PROFILE (SA-14, 2026-12-24; DESIGN.md §8 "Chat's thread", "Its profile"): a
// press hangs the card (`SparkProfileCard`) under it, and the next press, Esc, a press outside it, the keyboard leaving
// it, another spark or another view folds it. The head of Chat's thread mounts it, and any other head can: it takes the
// spark's entry alone. The name's size is the head's own CSS, and the card hangs from the head's words, the nearest box
// that places what stands in it (`position: relative`), so the status word under the name stays in sight.
// Its open state is its own, never one of the frame's open surfaces (`frame-surface.ts`), as the pane header's cards are.

export function SparkName({ entry }: { entry: SparkEntry }): ReactElement {
  const { spark } = entry;
  // whose profile is open: a head keeps its name's element as its spark changes, and a card is one spark's
  const [opened, setOpened] = useState<SparkId | null>(null);
  const open = opened === spark.id;
  const root = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const stood = useRef(false);
  const cardId = useId();

  // The keyboard moves into the card, and back to the name once it folds, unless something else has it by then. In the
  // effect's body and never in its cleanup, as the pane header's cards do it: React hears no focus event while it
  // changes the page.
  useLayoutEffect(() => {
    if (open) {
      stood.current = true;
      card.current?.focus({ preventScroll: true });
      return;
    }
    if (!stood.current) return;
    stood.current = false;
    // folded by another spark, it must not stand again when the first one comes back
    setOpened(null);
    const held = document.activeElement;
    if (held === null || held === document.body) name.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const fold = (): void => setOpened(null);
    const onOutside = (event: Event): void => {
      if (!(event.target instanceof Node) || root.current?.contains(event.target) !== true) fold();
    };
    // on the window's capture phase and stopped there, so a chat around the head hears only the next one
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      fold();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onOutside, true);
    window.addEventListener("focusin", onOutside);
    // a page with no window around it (the catalog's) has no view to leave
    const leave = peekHost() === null ? undefined : subscribeActiveView(fold);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onOutside, true);
      window.removeEventListener("focusin", onOutside);
      leave?.();
    };
  }, [open]);

  const press = (): void => setOpened(open ? null : spark.id);
  // Space is the desk's pan modifier, and its engine takes the key's default from every button that has not answered it:
  // the name answers it itself, as the views track's cells do. Return is the button's own.
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) press();
  };

  return (
    <span ref={root} className="vf-spark-name">
      <button
        ref={name}
        type="button"
        className="vf-spark-name-door"
        title="Its profile"
        aria-haspopup="dialog"
        aria-expanded={open}
        {...(open ? { "aria-controls": cardId } : {})}
        onClick={press}
        onKeyDown={onKeyDown}
      >
        <span className="vf-chat-thread-name">{spark.name}</span>
      </button>
      {open ? <SparkProfileCard ref={card} id={cardId} entry={entry} /> : null}
    </span>
  );
}
