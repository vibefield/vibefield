import { type ReactElement, type Ref, useLayoutEffect, useRef } from "react";
import { REMOVE_WORDS } from "./plugins-words";

// REMOVE THIS PACK… AND ITS QUESTION, IN PLACE (MK-S1, 2026-12-16; DESIGN.md §8 "In packs", "Remove"; §9 "In packs",
// "Removing"): at a pack's page's foot, in the red; pressed, it asks once — what goes and what stays — over Cancel, which
// holds the keyboard as the question stands (§8: one press is never irreversible), and Remove. The question stands, its
// buttons taking no press, while its request is out; a refusal is said under Remove this pack…, never fieldd's text.

function QuestionView({
  question,
  sending,
  takeFocus,
  onConfirm,
  onCancel,
}: {
  question: string;
  sending: boolean;
  takeFocus: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (takeFocus) cancel.current?.focus({ preventScroll: true });
  }, [takeFocus]);
  return (
    <section className="vf-pack-sure" aria-label={question}>
      <p>{question}</p>
      <div className="vf-pack-sure-acts">
        <button
          ref={cancel}
          type="button"
          className="vf-pack-sure-act"
          disabled={sending}
          onClick={onCancel}
        >
          {REMOVE_WORDS.cancel}
        </button>
        <button
          type="button"
          className="vf-pack-sure-act"
          data-tone="danger"
          disabled={sending}
          onClick={onConfirm}
        >
          {REMOVE_WORDS.confirm}
        </button>
      </div>
    </section>
  );
}

export function RemoveView({
  question,
  sending,
  refused,
  live,
  takeFocus,
  askRef,
  onAsk,
  onConfirm,
  onCancel,
}: {
  /** the question standing; null: Remove this pack… alone */
  question: string | null;
  sending: boolean;
  /** fieldd refused the last removal: said under Remove this pack…, never its text */
  refused: boolean;
  /** whether Remove this pack… takes a press (fieldd answers) */
  live: boolean;
  takeFocus: boolean;
  /** reaches Remove this pack…, so the keyboard can go back to it when the question goes */
  askRef?: Ref<HTMLButtonElement> | undefined;
  onAsk: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  if (question !== null)
    return (
      <QuestionView
        question={question}
        sending={sending}
        takeFocus={takeFocus}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
  return (
    <>
      <button
        ref={askRef}
        type="button"
        className="vf-pack-remove"
        disabled={!live}
        onClick={onAsk}
      >
        {REMOVE_WORDS.act}
      </button>
      {refused && (
        <p className="vf-pack-note" data-tone="refused" role="status">
          {REMOVE_WORDS.refused}
        </p>
      )}
    </>
  );
}
