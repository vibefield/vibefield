import { CLAIM_OWNS_ESCAPE, KEYBOARD_CLAIM_ATTR } from "@vibecook/ice/dom";
import type { SparkId } from "@vibefield/contracts";
import { SparkFace, type SparkStatus, sparkStatusWord } from "@vibefield/design-kit/spark-face";
import {
  Children,
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import "./spark-star.css";

// THE STAR THAT TAKES A PRESS (SA-2, 2026-12-24; DESIGN.md §2.10, §6, §7). A spark's star as the button that opens its
// chat, one for every place it stands in: on the desk, in a pane's header, in the note over Chat's cell, in the row of
// pinned sparks. It is controller-free: what it wears is handed to it (`chat/spark-shown.ts` reads it), and what a
// press does is its caller's `onOpen` (the door, `spark-chat-door.ts`). What each of those places would otherwise have
// to remember is kept here: its name, the keys, a double click, and how it answers the pointer (`spark-star.css`).

/** What a native button takes, but for what the star answers itself. */
type ButtonProps = Omit<
  ComponentProps<"button">,
  "aria-label" | "onClick" | "onKeyDown" | "onMouseDown" | "title" | "type"
>;

export interface SparkStarButtonProps extends ButtonProps {
  readonly spark: SparkId;
  /** the spark's name, which the button's own says */
  readonly name: string;
  readonly seed: number;
  /** its status; null while none is known: its still, and no word */
  readonly status: SparkStatus | null;
  /** what Chat's list keeps of it after its status, in a word (`lastingMarkOf`: "unread"): said last, never drawn */
  readonly lasting?: string | null;
  /** the star's box, px */
  readonly size: number;
  /** on its disc, the default; false, free (`SparkFace`'s own, as the next two are) */
  readonly framed?: boolean;
  /** whether its still wears its props */
  readonly props?: boolean;
  /** moves, where its place has its stars live; else a still */
  readonly live?: boolean;
  /** false where a label of the place's own stands by the star: no native title. The name stays. */
  readonly titled?: boolean;
  /** what a press does, handed the button pressed */
  readonly onOpen: (spark: SparkId, from: Element) => void;
  /** words beside the star, which are then the button's name */
  readonly children?: ReactNode;
}

/** The star of a spark whose status is not known: its still (DESIGN.md §2.10). */
const STILL_FACE: SparkStatus = "ready";

/** What is left of a held `key` goes to nobody. The chat a star opens takes the keyboard, and the repeats would go on
 * there: a Return would send the message kept in it half written, or press whichever of its buttons has the keyboard.
 * This ends as the key is pressed anew, not as it is let go: a Mac says nothing of a key let go while ⌘ is down. */
function dropRepeatsOf(key: string): void {
  const hear = (event: globalThis.KeyboardEvent): void => {
    if (event.key !== key) return;
    if (event.repeat) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      window.removeEventListener("keydown", hear, true);
    }
  };
  window.addEventListener("keydown", hear, true);
}

export function SparkStarButton({
  spark,
  name,
  seed,
  status,
  lasting,
  size,
  framed,
  props,
  live,
  titled = true,
  onOpen,
  onFocus,
  onBlur,
  className,
  children,
  ...rest
}: SparkStarButtonProps): ReactElement {
  const chat = `${name}'s chat`;
  // S-3: the status's word is in the name where it is not drawn, and what Chat's list draws as a dot is there after it.
  // Words beside the star are the name themselves, so what is seen is what is said, and the title says what they open.
  const label = [chat, status && sparkStatusWord(status), lasting].filter(Boolean).join(", ");
  const worded = Children.toArray(children).some((child) => child !== "");

  // A double click is one press: its second click would fold the chat its first opened.
  const onClick = (event: MouseEvent<HTMLButtonElement>): void => {
    if (event.detail <= 1) onOpen(spark, event.currentTarget);
  };

  // The desk listens on the window, whatever button has the keyboard: ICE's keymap runs the desk's keys there (⌫
  // deletes what is selected on it), and its pointer adapter takes Space for the desk's hand, so Space presses no
  // button. The star answers Return and Space itself, once however long either is held, and lets no key down past the
  // app's root but Escape, by which the frame closes what it has open. What stands around it still hears them all (a
  // row's arrows). A key let go is not stopped: ICE reads its modifiers from both, and one it missed would stay held.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "Escape") return;
    event.nativeEvent.stopPropagation();
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.repeat) return;
    dropRepeatsOf(event.key);
    onOpen(spark, event.currentTarget);
  };

  // Two keys would still be the desk's: ⌘C, which it hears before any button does (Make a card), and that Escape. The
  // desk leaves both alone where the keyboard is claimed, so the star claims it, but only while it has the focus: inside
  // the desk, ICE gives the focus to a claim that a pointer presses (`attachWidgetFocus`). A chat that folds gives the
  // focus back in an effect: React says nothing of one given in a layout effect's cleanup, and no key would be claimed.
  const claimKeys = (event: FocusEvent<HTMLButtonElement>): void => {
    event.currentTarget.setAttribute(KEYBOARD_CLAIM_ATTR, CLAIM_OWNS_ESCAPE);
    onFocus?.(event);
  };
  const leaveKeys = (event: FocusEvent<HTMLButtonElement>): void => {
    event.currentTarget.removeAttribute(KEYBOARD_CLAIM_ATTR);
    onBlur?.(event);
  };

  return (
    <button
      {...rest}
      type="button"
      className={className ? `vf-spark-star ${className}` : "vf-spark-star"}
      aria-label={worded ? undefined : label}
      title={titled ? chat : undefined}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onFocus={claimKeys}
      onBlur={leaveKeys}
      // A pointer's press takes no focus: it would stay on the star unseen, and with it the keys that are the desk's.
      onMouseDown={(event) => event.preventDefault()}
    >
      <SparkFace
        className="vf-spark-star-face"
        seed={seed}
        status={status ?? STILL_FACE}
        size={size}
        framed={framed}
        props={props}
        live={live}
      />
      {children}
    </button>
  );
}
