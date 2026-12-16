import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { ReactElement, Ref } from "react";
import type { MenuRow } from "./bar-model";
import { ChoiceFaceView } from "./ChoiceFaceView";
import { ChoiceFields, type ChoiceFieldsHandle } from "./ChoiceFields";
import type { TryHandlers } from "./use-try";

// THE BAR'S SMALL MENU (OM-D5, OM-D6, 2026-12-16; DESIGN.md §8 "More, and a choice's menu"): what More and a choice's button open — a
// piece of its own, solid as every menu is (§5), hung from the button and only as wide as its longest row. Read from the top: each row
// its drawing, its name, its key or its hint, and a mark on the one of several it is on; a rule between groups. Controller-free and
// placeless: the view places it, walks it and folds it.

export interface BarMenuProps {
  readonly groups: readonly (readonly MenuRow[])[];
  readonly label: string;
  readonly open: boolean;
  /** The row the keys are at, or the pointer. */
  readonly hot: string | null;
  readonly onHot: (id: string) => void;
  readonly onTake: (row: MenuRow) => void;
  /** The row whose fields are open under it. */
  readonly expanded: string | null;
  readonly onUse: (row: MenuRow, values: Readonly<Record<string, number | string>>) => void;
  readonly fieldsRef: Ref<ChoiceFieldsHandle>;
  /** Its fields take the focus as they open (a plate's, open as it mounts, take none). */
  readonly focusFields: boolean;
  readonly tries: (row: MenuRow) => TryHandlers;
  readonly menuRef: Ref<HTMLDivElement>;
}

export function BarMenu({
  groups,
  label,
  open,
  hot,
  onHot,
  onTake,
  expanded,
  onUse,
  fieldsRef,
  focusFields,
  tries,
  menuRef,
}: BarMenuProps): ReactElement {
  const shown = groups.filter((group) => group.length > 0);
  // the drawings' column stands where any row of the menu has one, so the names align
  const drawn = shown.some((g) => g.some((r) => r.glyph !== undefined || r.face !== undefined));
  const row = (r: MenuRow): ReactElement => {
    const choice = r.checked !== undefined;
    return (
      <div key={r.id} className="vf-bar-menu-piece">
        <button
          type="button"
          role={choice ? "menuitemradio" : "menuitem"}
          className="vf-bar-item"
          data-row={r.id}
          {...(choice ? { "aria-checked": r.checked === true } : {})}
          {...(r.fields === undefined ? {} : { "aria-expanded": expanded === r.id })}
          {...(r.id === hot ? { "data-hot": "" } : {})}
          {...(r.waits === undefined
            ? {}
            : { "aria-disabled": true, title: `${r.label} — ${r.waits}` })}
          tabIndex={-1}
          onPointerMove={() => {
            if (r.waits === undefined && r.id !== hot) onHot(r.id);
          }}
          onClick={() => onTake(r)}
          {...tries(r)}
        >
          {drawn ? (
            <span className="vf-bar-item-face" aria-hidden="true">
              {r.glyph !== undefined ? (
                <FieldGlyph name={r.glyph} size={16} />
              ) : r.face !== undefined ? (
                <ChoiceFaceView face={r.face} label={r.label} />
              ) : null}
            </span>
          ) : null}
          <span className="vf-bar-item-label">{r.label}</span>
          {r.key === undefined ? null : (
            <span className="vf-bar-key" {...(choice ? { "data-hint": "" } : {})}>
              {r.key}
            </span>
          )}
          {choice ? (
            <span className="vf-bar-check" aria-hidden="true">
              {r.checked === true ? <FieldGlyph name="check" size={13} /> : null}
            </span>
          ) : null}
        </button>
        {r.fields !== undefined && expanded === r.id ? (
          <ChoiceFields
            fields={r.fields}
            {...(r.verb === undefined ? {} : { verb: r.verb })}
            handleRef={fieldsRef}
            autoFocus={focusFields}
            onUse={(values) => onUse(r, values)}
          />
        ) : null}
      </div>
    );
  };
  return (
    <div ref={menuRef} className="vf-bar-menu" role="menu" aria-label={label} inert={!open}>
      {shown.map((group, g) => (
        <div key={group[0]?.id} className="vf-bar-menu-group">
          {g === 0 ? null : <hr className="vf-bar-sep" />}
          {group.map(row)}
        </div>
      ))}
    </div>
  );
}
