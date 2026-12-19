import { SegmentedControl } from "@vibefield/design-kit/primitives";
import { type ReactElement, useState } from "react";
import { AwayView } from "../boot/AwayFace";
import { FieldLayer } from "../boot/FieldLayer";
import { type PauseActKind, type PausedVault, pauseScreen } from "../vault-pause";
import { FIXTURE_OTHERS } from "./account-fixtures";

// The vault's pause screen (DESIGN.md §8), staged: the shipping `AwayView` on the shipping field over its still, for
// each cause main can say. The fixture supplies what main supplies (a state, a drive's name, a size and its time) and
// the product's own words turn it into the screen. An act pressed here runs for a moment and answers nothing: there
// is no vault to open.

/** Yesterday at 18:04, by the catalog's clock. */
const NOW = new Date(2026, 11, 19, 15, 0).getTime();
const CHECKED = new Date(2026, 11, 18, 18, 4).getTime();
const MEASURED = { bytes: 78_100_000_000, checkedAt: CHECKED };
const NEVER = { bytes: null, checkedAt: null };

const CAUSES: Readonly<Record<string, PausedVault>> = {
  "At startup": {
    service: "fieldd",
    state: "vault-offline",
    vault: { drive: "Studio SSD", folder: "VibeField Vault", present: false, ...MEASURED },
  },
  "Folder gone": {
    service: "fieldd",
    state: "vault-offline",
    vault: { drive: "Studio SSD", folder: "VibeField Vault", present: true, ...MEASURED },
  },
  "A different drive": {
    service: "fieldd",
    state: "vault-wrong-drive",
    vault: { drive: "Studio SSD", folder: "VibeField Vault", present: true, ...MEASURED },
  },
  "After a crash": {
    service: "fieldd",
    state: "vault-unclean",
    vault: {
      drive: "Studio SSD",
      folder: "VibeField Vault",
      present: true,
      ...NEVER,
      recovery: "restart",
    },
  },
  "Check didn’t pass": {
    service: "fieldd",
    state: "vault-unclean",
    vault: {
      drive: "Studio SSD",
      folder: "VibeField Vault",
      present: true,
      ...NEVER,
      recovery: "unproven",
    },
  },
  "Check didn’t finish": { service: "fieldd", state: "vault-offline", unchecked: true },
  "Can’t open it": { service: "fieldd", state: "vault-incompatible" },
};
const NAMES = Object.keys(CAUSES);
const STILL_PAGE = { search: "?field=still" } as const;
const DOORS: ReadonlySet<PauseActKind> = new Set(["retry", "unshare", "quit", "update"]);
const PEOPLE = FIXTURE_OTHERS.map(({ userId, name, face }) => ({ userId, name, face }));

export function AwayPreview(): ReactElement {
  const [cause, setCause] = useState(NAMES[0] ?? "");
  const [working, setWorking] = useState<PauseActKind | null>(null);
  const [choosing, setChoosing] = useState(false);
  const pause = CAUSES[cause];
  const screen = pause === undefined ? null : pauseScreen(pause, NOW);
  return (
    <div className="vf-ds-away-stage">
      <div className="vf-ds-away-controls">
        <SegmentedControl
          options={NAMES}
          value={cause}
          onChange={(next) => {
            setCause(next);
            setWorking(null);
            setChoosing(false);
          }}
          label="What keeps the vault from opening"
        />
      </div>
      <div className="vf-ds-away-production">
        <FieldLayer mark page={STILL_PAGE}>
          {screen !== null && (
            <AwayView
              screen={screen}
              doors={DOORS}
              working={working}
              note={null}
              others={PEOPLE}
              choosing={choosing}
              leaving={null}
              onAct={(kind) => {
                setWorking(kind);
                setTimeout(() => setWorking(null), 900);
              }}
              onChoose={setChoosing}
              onSwitch={() => setChoosing(false)}
            />
          )}
        </FieldLayer>
      </div>
    </div>
  );
}
