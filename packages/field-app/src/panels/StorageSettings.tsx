import { StorageUsageResult } from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { peekHost } from "../host";
import { StoragePageView } from "./storage/StoragePage";
import { storageModelOf } from "./storage/storage-model";
import { useVaultWizard, vaultWizardWords } from "./storage/vault-wizard";

/** Settings → Storage, wired (DESIGN.md §8 "Settings → Storage"): `storage.usage` once on entry and on Look again,
 * never polled; the daemon compares complete readings across restarts. Move… and Export… open the vault's own
 * wizards through main, while those are the ways in. */
export function StorageSettings(): ReactElement {
  const client = useFielddClient();
  const [usage, setUsage] = useState<StorageUsageResult | null>(null);
  const [looking, setLooking] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const requested = useRef(0);
  const refresh = useCallback(() => {
    const sequence = ++requested.current;
    setLooking(true);
    void client
      .request("storage.usage", {}, { timeoutMs: 180_000 })
      .then((raw) => StorageUsageResult.parse(raw))
      .catch(() => null)
      .then((result) => {
        if (sequence !== requested.current) return;
        setUsage(result);
        setLooking(false);
        setNow(Date.now());
      });
  }, [client]);
  useEffect(() => {
    refresh();
    return () => {
      requested.current += 1;
    };
  }, [refresh]);
  // "Checked 2 min ago" keeps its word true while the page stays open
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const model = useMemo(() => storageModelOf(usage, looking), [usage, looking]);
  const host = peekHost()?.vaultMaintenance;
  const wizard = useVaultWizard(host, refresh);
  const wizardOffered = host !== undefined && wizard.result?.state !== "unavailable";
  const bound = usage?.vault !== undefined;
  const busy = wizard.result?.state === "running";
  return (
    <StoragePageView
      model={model}
      now={now}
      looking={looking}
      vaultNotice={vaultWizardWords(wizard.result)}
      onLookAgain={refresh}
      onMove={
        wizardOffered && usage !== null
          ? () => {
              if (!busy) wizard.start(bound ? "move" : "place");
            }
          : undefined
      }
      onExport={
        wizardOffered && bound
          ? () => {
              if (!busy) wizard.start("backup");
            }
          : undefined
      }
    />
  );
}
