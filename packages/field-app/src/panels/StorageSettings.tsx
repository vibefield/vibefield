import {
  type StorageCategory,
  type StorageMeasurement,
  StorageUsageResult,
} from "@vibefield/contracts";
import { InlineNotice, UiButton } from "@vibefield/design-kit/primitives";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { formatBytes } from "../format/bytes";
import { peekHost } from "../host";
import { StorageCache } from "./StorageCache";
import { StorageVault } from "./StorageVault";
import { labelCls, SettingsRow, SettingsSection } from "./settings-ui";
import "./storage-settings.css";

const titles: Record<StorageCategory, string> = {
  history: "History",
  "app-data": "App records",
  publications: "Published apps and pages",
  boards: "Boards",
  "captured-pages": "Captured pages",
  "history-exports": "History exports",
  previews: "Previews",
  "browser-profiles": "Browser profiles",
  "browser-caches": "Browser caches",
  agents: "Agents",
  sparks: "Sparks",
  flows: "Flow runs",
  plugins: "Plugin data",
  diagnostics: "Diagnostics",
  controls: "Settings and indexes",
  other: "Other files",
  setup: "Your setup",
  temporary: "Temporary files",
};
/** Nothing in VibeField makes a flow yet (2026-12-16), so the folder kept ready for their runs is not a row. */
const named = (row: { kind: string }) => row.kind !== "flows";
const drives = { profile: "Profile drive", vault: "Vault drive", both: "Profile and vault drive" };
type Volume = StorageUsageResult["volumes"][number];
type Review = { onReviewHistory: () => void; onReviewSparks: () => void };

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function growth(bytes: number | null): string | undefined {
  if (bytes === null) return undefined;
  if (bytes === 0) return "No change";
  return `${formatBytes(Math.abs(bytes))} ${bytes > 0 ? "more" : "less"}`;
}

function Drive({ volume: { capacity, holds } }: { volume: Volume }): ReactElement {
  const title = drives[holds];
  if (!capacity)
    return (
      <SettingsRow title={title}>
        <span className={labelCls}>Space unavailable</span>
      </SettingsRow>
    );
  const { total, free, low } = capacity;
  return (
    <div className="vf-storage-drive" data-storage-volume={holds}>
      <SettingsRow
        title={title}
        divider={false}
        description={`${formatBytes(free)} free of ${formatBytes(total)}`}
      >
        <span className={labelCls}>{Math.floor(((total - free) / total) * 100)}% used</span>
      </SettingsRow>
      <div className="vf-storage-meter" aria-hidden="true">
        <div style={{ width: `${((total - free) / total) * 100}%` }} />
      </div>
      {low && (
        <InlineNotice tone="attention" role="status">
          Space is low on this drive. Review saved History or free space on the drive before a large
          import.
        </InlineNotice>
      )}
    </div>
  );
}

function Measurement({
  title,
  usage,
}: {
  title: string;
  usage: StorageMeasurement | null;
}): ReactElement {
  if (!usage)
    return (
      <SettingsSection title={title}>
        <InlineNotice tone="attention" role="status">
          Couldn’t measure these files. Check that the drive is connected and try again.
        </InlineNotice>
      </SettingsSection>
    );
  const basis =
    usage.basis === "allocated"
      ? "Estimated space on disk"
      : usage.basis === "unique"
        ? "File size counting shared files once"
        : "File size including shared copies";
  return (
    <SettingsSection title={title} description={basis}>
      {usage.partial && (
        <InlineNotice tone="attention" role="status">
          Partial measurement. Some files changed or couldn’t be counted. Only measured files are
          included.
        </InlineNotice>
      )}
      <SettingsRow
        title={usage.partial ? "Measured so far" : "Total"}
        description={
          usage.comparedAt === null
            ? undefined
            : `${growth(usage.change)} since ${when(usage.comparedAt)}`
        }
      >
        <strong className="vf-storage-size">
          {usage.partial && usage.bytes === 0 ? "Unknown" : formatBytes(usage.bytes)}
        </strong>
      </SettingsRow>
      {usage.categories.filter(named).map((row) => (
        <SettingsRow
          key={row.kind}
          title={titles[row.kind]}
          description={row.partial ? "Partial measurement" : growth(row.change)}
          marks={{ "data-storage-category": row.kind }}
        >
          <span className="vf-storage-size">
            {row.partial && row.bytes === 0 ? "Unknown" : formatBytes(row.bytes)}
          </span>
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}

export function StorageSettingsView({
  usage,
  looking,
  onRefresh,
  onReviewHistory,
  onReviewSparks,
  cache,
  maintenance,
}: Review & {
  maintenance?: ReactNode;
  cache?: ReactNode;
  usage: StorageUsageResult | null;
  looking: boolean;
  onRefresh: () => void;
}): ReactElement {
  return (
    <>
      <SettingsSection
        title="Drive space"
        description={usage ? `Last checked ${when(usage.measuredAt)}` : undefined}
        action={
          <UiButton disabled={looking} running={looking} onClick={onRefresh}>
            {looking ? "Measuring…" : "Look again"}
          </UiButton>
        }
      >
        {usage ? (
          usage.volumes.map((volume) => <Drive key={volume.holds} volume={volume} />)
        ) : looking ? (
          <p role="status" className={labelCls}>
            Checking drive space and counting local files…
          </p>
        ) : (
          <InlineNotice tone="attention" role="status">
            Storage information is unavailable. Try again when VibeField is connected.
          </InlineNotice>
        )}
      </SettingsSection>
      {usage && (
        <>
          {usage.vault !== undefined && <Measurement title="Vault" usage={usage.vault} />}
          <Measurement
            title={usage.vault === undefined ? "VibeField profile" : "Local profile"}
            usage={usage.profile}
          />
          <p className={labelCls}>
            Only files in this user’s {usage.vault === undefined ? "profile" : "profile and vault"}{" "}
            are included. Changes use comparable scans from the last 30 days on this computer.
            Shared files can take up less space than their sizes suggest.
          </p>
        </>
      )}
      {maintenance}
      {cache}
      <SettingsSection
        title="Review saved conversations"
        description="Check what will be cleared before removing anything."
      >
        <SettingsRow title="History" description="Review sessions by agent and Agent Profile.">
          <UiButton onClick={onReviewHistory}>Review History</UiButton>
        </SettingsRow>
        <SettingsRow title="Sparks" description="Spark conversations are managed separately.">
          <UiButton onClick={onReviewSparks}>Review Sparks</UiButton>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

/** The daemon compares complete local measurements across restarts.
 * The page asks on entry and on deliberate refresh. No polling. */
export function StorageSettings(props: Review): ReactElement {
  const client = useFielddClient();
  const [usage, setUsage] = useState<StorageUsageResult | null>(null);
  const [looking, setLooking] = useState(true);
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
      });
  }, [client]);
  useEffect(() => {
    setUsage(null);
    refresh();
    return () => {
      requested.current += 1;
    };
  }, [refresh]);
  const browserCache = peekHost()?.browserCache;
  const vault = peekHost()?.vaultMaintenance;
  return (
    <StorageSettingsView
      {...props}
      usage={usage}
      looking={looking}
      onRefresh={refresh}
      maintenance={
        vault &&
        usage && (
          <StorageVault host={vault} managed={usage.vault !== undefined} remeasure={refresh} />
        )
      }
      cache={browserCache ? <StorageCache host={browserCache} remeasure={refresh} /> : undefined}
    />
  );
}
