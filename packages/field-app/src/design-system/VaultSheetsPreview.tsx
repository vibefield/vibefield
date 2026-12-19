import { SegmentedControl } from "@vibefield/design-kit/primitives";
import { type ReactElement, useState } from "react";
import { ExportSheetView } from "../panels/vault-sheets/ExportSheetView";
import { ImportSheetView } from "../panels/vault-sheets/ImportSheetView";
import { MoveSheetView } from "../panels/vault-sheets/MoveSheetView";
import {
  EXPORT_STATES,
  exportPlateOf,
  IMPORT_STATES,
  importPlateOf,
  MOVE_STATES,
  movePlateOf,
} from "./vault-sheets-fixtures";

// The vault's sheets on fixtures (track VS, 2026-12-19; docs/UI_SYSTEM.md): each step of Move your vault, Export your
// data and Import your data is the SHIPPING view, its face read by the shipping readings from main's answers as the
// contract parses them (`vault-sheets-fixtures.ts`), drawn into its plate as the product draws it over the window. The
// plates are still: they keep no keys and press nothing. The markup and the CSS are the product's.

type Sheet = "move" | "export" | "import";
const SHEETS = [
  { id: "move", label: "Move" },
  { id: "export", label: "Export" },
  { id: "import", label: "Import" },
] as const;
const STEP_LABEL: Record<string, string> = {
  choose: "Choose",
  review: "Review",
  moving: "Moving",
  done: "Done",
  stopped: "A stop",
  export: "Export",
  exporting: "Exporting",
  check: "Check",
  importing: "Importing",
};
const STATES: Record<Sheet, readonly string[]> = {
  move: MOVE_STATES,
  export: EXPORT_STATES,
  import: IMPORT_STATES,
};

function Plate({
  sheet,
  step,
  plate,
}: {
  sheet: Sheet;
  step: string;
  plate: HTMLDivElement;
}): ReactElement | null {
  const place = { container: plate, modal: false };
  if (sheet === "move") {
    const state = MOVE_STATES.find((entry) => entry === step);
    return state === undefined ? null : <MoveSheetView face={movePlateOf(state)} {...place} />;
  }
  if (sheet === "export") {
    const state = EXPORT_STATES.find((entry) => entry === step);
    return state === undefined ? null : <ExportSheetView face={exportPlateOf(state)} {...place} />;
  }
  const state = IMPORT_STATES.find((entry) => entry === step);
  return state === undefined ? null : <ImportSheetView face={importPlateOf(state)} {...place} />;
}

/** The specimen: a sheet and its step on two controls, one plate at the window's size. */
export function VaultSheetsSpecimen(): ReactElement {
  const [sheet, setSheet] = useState<Sheet>("move");
  const [step, setStep] = useState<string>("choose");
  const [plate, setPlate] = useState<HTMLDivElement | null>(null);
  return (
    <div className="vf-ds-vault-sheets-preview">
      <div className="vf-ds-frame-controls">
        <SegmentedControl
          options={SHEETS}
          value={sheet}
          onChange={(next) => {
            setSheet(next);
            setStep(STATES[next][0] ?? "choose");
          }}
          label="Vault sheet"
        />
        <SegmentedControl
          options={STATES[sheet].map((id) => ({ id, label: STEP_LABEL[id] ?? id }))}
          value={step}
          onChange={setStep}
          label="Its step"
        />
      </div>
      <div ref={setPlate} className="vf-ds-vault-sheet-plate" data-state={`${sheet}-${step}`}>
        {plate === null ? null : (
          <Plate key={`${sheet}-${step}`} sheet={sheet} step={step} plate={plate} />
        )}
      </div>
    </div>
  );
}
