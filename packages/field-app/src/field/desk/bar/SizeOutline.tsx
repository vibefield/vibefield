import { type ReactElement, type Ref, useImperativeHandle, useRef } from "react";
import type { ScreenBox } from "./bar-geometry";
import "./selection-bar.css";

// THE SIZE A SETTING WOULD CUT THE OBJECT TO (OM-D6, 2026-12-16; DESIGN.md §8 "An act that is a choice"; ICE I67): while a pane's device
// is pointed at, its frame at the desk's own scale, about the pane's centre, in the selection's ink. The page is not laid out again for
// it: nothing of the object moves until the setting is taken. Placed imperatively, as the bar is.

/** The outline: what it is centred about, and its size, CSS px of the view. */
export interface OutlineAt {
  readonly about: ScreenBox;
  readonly width: number;
  readonly height: number;
}

export interface SizeOutlineHandle {
  /** Show it there, or, with null, take it off. */
  show(at: OutlineAt | null): void;
}

export function SizeOutline({
  handleRef,
}: {
  readonly handleRef: Ref<SizeOutlineHandle>;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useImperativeHandle(
    handleRef,
    () => ({
      show(at) {
        const el = ref.current;
        if (el === null) return;
        el.hidden = at === null;
        if (at === null) return;
        const { about, width, height } = at;
        const x = (about.x0 + about.x1 - width) / 2;
        const y = (about.y0 + about.y1 - height) / 2;
        el.style.width = `${width.toFixed(1)}px`;
        el.style.height = `${height.toFixed(1)}px`;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      },
    }),
    [],
  );
  return (
    <div ref={ref} className="vf-bar-outline" data-size-outline="" aria-hidden="true" hidden />
  );
}
