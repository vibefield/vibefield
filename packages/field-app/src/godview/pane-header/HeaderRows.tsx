import { Children, type ReactElement, type ReactNode, useRef } from "react";
import { useOverflowMark } from "../profiles-column/column-parts";

/** A card's list. Where it is longer than its room it scrolls there, under the fade of DESIGN.md §4. */
export function HeaderRows({ children }: { children: ReactNode }): ReactElement {
  const list = useRef<HTMLUListElement>(null);
  useOverflowMark(list, true, Children.count(children));
  return (
    <ul ref={list} className="vf-header-rows">
      {children}
    </ul>
  );
}
