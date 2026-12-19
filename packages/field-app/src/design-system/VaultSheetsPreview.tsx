import { VaultImportRefusal } from "@vibefield/contracts";
import { SegmentedControl, uiFieldClass } from "@vibefield/design-kit/primitives";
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
  STOP_WHYS,
  type StopWhy,
} from "./vault-sheets-fixtures";

// The vault's sheets on fixtures (track VS, 2026-12-19; docs/UI_SYSTEM.md): each step of Move your vault, Export your
// data and Import your data is the SHIPPING view, its face read by the shipping readings from main's answers as the
// contract parses them (`vault-sheets-fixtures.ts`), drawn into its plate as the product draws it over the window. A
// stop and a refused folder take each of main's words in turn, so every fixed sentence has its plate. The plates are
// still: they keep no keys and press nothing. The markup and the CSS are the product's.

type Sheet = "move" | "export" | "import";
const SHEETS = [
  { id: "move", label: "Move" },
  { id: "export", label: "Export" },
  { id: "import", label: "Import" },
] as const;
const STEP_LABEL: Record<string, string> = {
  choose: "Choose",
  "every-why": "Every reason",
  review: "Review",
  moving: "Moving",
  done: "Done",
  stopped: "A stop",
  export: "Export",
  exporting: "Exporting",
  refused: "Refused",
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
  why,
  refusal,
  plate,
}: {
  sheet: Sheet;
  step: string;
  why: StopWhy;
  refusal: VaultImportRefusal;
  plate: HTMLDivElement;
}): ReactElement | null {
  const place = { container: plate, modal: false };
  if (sheet === "move") {
    const state = MOVE_STATES.find((entry) => entry === step);
    return state === undefined ? null : <MoveSheetView face={movePlateOf(state, why)} {...place} />;
  }
  if (sheet === "export") {
    const state = EXPORT_STATES.find((entry) => entry === step);
    return state === undefined ? null : (
      <ExportSheetView face={exportPlateOf(state, why)} {...place} />
    );
  }
  const state = IMPORT_STATES.find((entry) => entry === step);
  return state === undefined ? null : (
    <ImportSheetView face={importPlateOf(state, why, refusal)} {...place} />
  );
}

/** The specimen: a sheet and its step on two controls (and, for a stop or a refused folder, main's word), one plate at
 * the window's size. */
export function VaultSheetsSpecimen(): ReactElement {
  const [sheet, setSheet] = useState<Sheet>("move");
  const [step, setStep] = useState<string>("choose");
  const [whyId, setWhyId] = useState<string>(STOP_WHYS[0]?.id ?? "");
  const [refusal, setRefusal] = useState<VaultImportRefusal>("not-an-export");
  const [plate, setPlate] = useState<HTMLDivElement | null>(null);
  const why = STOP_WHYS.find((entry) => entry.id === whyId)?.why ?? { reason: "sessions" };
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
        {step === "stopped" ? (
          <select
            className={uiFieldClass}
            aria-label="Main's word"
            value={whyId}
            onChange={(event) => setWhyId(event.target.value)}
          >
            {STOP_WHYS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.id}
              </option>
            ))}
          </select>
        ) : step === "refused" ? (
          <select
            className={uiFieldClass}
            aria-label="Main's refusal"
            value={refusal}
            onChange={(event) => {
              const next = VaultImportRefusal.safeParse(event.target.value);
              if (next.success) setRefusal(next.data);
            }}
          >
            {VaultImportRefusal.options.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <div ref={setPlate} className="vf-ds-vault-sheet-plate" data-state={`${sheet}-${step}`}>
        {plate === null ? null : (
          <Plate
            key={`${sheet}-${step}-${whyId}-${refusal}`}
            sheet={sheet}
            step={step}
            why={why}
            refusal={refusal}
            plate={plate}
          />
        )}
      </div>
    </div>
  );
}
