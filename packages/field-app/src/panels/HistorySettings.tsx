import { IndexBulksResult } from "@vibefield/contracts";
import { AgentCatalogResult } from "@vibefield/contracts/agent-catalog";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { HistorySpace } from "../frame/HistorySpace";
import { requestHistoryRoomRefresh } from "../history/room-refresh";
import { peekHost } from "../host";
import { bringInAgent } from "../setup/consent-act";
import { HISTORY_WORDS } from "../setup/history-words";
import { takeHistorySettingsFocus } from "./history-settings-focus";
import {
  anyReading,
  type ClearAsk,
  clearRefusalWords,
  HISTORY_SETTINGS_WORDS,
  type HistorySettingsModel,
  historySettingsOf,
  type KindRow,
  stillClearing,
} from "./history-settings-model";
import { type HistoryKept, useHistoryKept } from "./history-space";
import { SettingsAsk } from "./SettingsAsk";
import { SettingsRow, SettingsSection } from "./settings-ui";

// SETTINGS → HISTORY (track AO, AO-3; AO-D9; HD-1, HD-7; rewritten for track HR, HR-V3 and HR-V4 on 2026-11-27:
// HR-D8, HR-D14, HR-D15, HR-D17, HR-D24, HR-D25 ruled 2026-11-26; DESIGN.md §8 "Settings → History"). The
// place where each kind of history is listed, measured and cleared on its own, in four sections: **This Mac** (Look
// again; each agent with its two kinds, Ran in VibeField and From outside VibeField, Bring in once, then only Clear…),
// **Agent Profiles** (one row each, Clear…), **Sparks** (one row, no clear: Sparks settings opens their page) and **On
// this Mac** (what History keeps, drawn as the import sign draws it, and Clear all of History…, which never touches the
// sparks). Each Clear… asks once, in the page, under the row it clears (`SettingsAsk`). The page reads `index.bulks`
// every 5 s, every 2 s while a kind is read, and the space from `index.status` as before (`history-space.ts`).
//
// HD-2's switch and today's one Clear History… are gone with this page (HR-D15's interim is not drawn): bringing in
// stands until that kind is cleared, and clearing removes only its own kind.

/** A clear refused or a bring-in refused, under the section it was asked in. */
export interface HistorySettingsRefusal {
  readonly section: "this-mac" | "profiles" | "on-this-mac";
  readonly text: string;
}

/** The question that stands for a row: the one a clear answered `clearing` keeps (its pill running until the row
 * settles, while the row itself offers nothing), else the row's own while it is asked. */
function standingAsk(
  held: ClearAsk | null,
  bulk: string,
  own: ClearAsk | null,
  asking: string | null,
): ClearAsk | null {
  if (held !== null && held.bulk === bulk) return held;
  return own !== null && asking === own.bulk ? own : null;
}

function KindRowView({
  row,
  asking,
  busy,
  held,
  onBringIn,
  onAsk,
  onConfirm,
  onCancel,
}: {
  row: KindRow;
  asking: string | null;
  busy: string | null;
  held: ClearAsk | null;
  onBringIn: (agentKind: string) => void;
  onAsk: (ask: ClearAsk) => void;
  onConfirm: (ask: ClearAsk) => void;
  onCancel: () => void;
}): ReactElement {
  const act = row.act;
  const bringing =
    act?.kind === "bring-in" && (act.running || busy === `bring-in:${act.agentKind}`);
  const standing = standingAsk(held, row.bulk, act?.kind === "clear" ? act.ask : null, asking);
  return (
    <>
      <div
        className="vf-history-settings-kind"
        data-kind={row.kind}
        data-quiet={row.quiet ? "" : undefined}
      >
        <span className="vf-history-settings-kind-name">{row.name}</span>
        <span className="vf-history-settings-kind-facts">{row.facts}</span>
        {act?.kind === "bring-in" ? (
          <UiButton
            className="vf-history-settings-act"
            variant="primary"
            running={bringing}
            onClick={() => onBringIn(act.agentKind)}
          >
            {bringing ? HISTORY_WORDS.bringingIn : HISTORY_WORDS.bringInOne}
          </UiButton>
        ) : act?.kind === "clear" ? (
          <UiButton
            className="vf-history-settings-act"
            disabled={asking !== null || busy !== null}
            onClick={() => onAsk(act.ask)}
          >
            {HISTORY_SETTINGS_WORDS.clear}
          </UiButton>
        ) : null}
      </div>
      {standing !== null && (
        <SettingsAsk
          label={standing.lines[0] ?? HISTORY_SETTINGS_WORDS.confirm}
          lines={standing.lines}
          confirm={HISTORY_SETTINGS_WORDS.confirm}
          running={busy === standing.bulk}
          inset
          onConfirm={() => onConfirm(standing)}
          onCancel={onCancel}
        />
      )}
    </>
  );
}

/** The whole page, controller-free, so the catalog mounts the shipping face over a fixture reading. */
export function HistorySettingsView({
  model,
  kept,
  looking = false,
  asking,
  busy,
  held = null,
  refusal,
  onLookAgain,
  onBringIn,
  onAsk,
  onConfirm,
  onCancel,
  onOpenSparks,
}: {
  model: HistorySettingsModel;
  /** the space History keeps, from `index.status` */
  kept: HistoryKept;
  /** the first read of the kinds is under way */
  looking?: boolean;
  /** the bulk whose question stands ("all": Clear all of History…), or none */
  asking: string | null;
  /** the act that runs: a bulk's clear ("all" for all), or `bring-in:‹kind›` */
  busy: string | null;
  /** the question a clear answered `clearing` keeps standing, its pill running, until its row no longer clears */
  held?: ClearAsk | null;
  refusal: HistorySettingsRefusal | null;
  onLookAgain: () => void;
  onBringIn: (agentKind: string) => void;
  onAsk: (ask: ClearAsk) => void;
  onConfirm: (ask: ClearAsk) => void;
  onCancel: () => void;
  /** Sparks settings: Settings → Sparks; absent, the pill is not drawn */
  onOpenSparks?: (() => void) | undefined;
}): ReactElement {
  const said = (section: HistorySettingsRefusal["section"]) =>
    refusal !== null && refusal.section === section ? (
      <p className="vf-history-settings-error" role="alert">
        {refusal.text}
      </p>
    ) : null;
  const kinds = { asking, busy, held, onBringIn, onAsk, onConfirm, onCancel };
  const clearAll = model.clearAll;
  const allAsked = standingAsk(held, "all", clearAll, asking);
  return (
    <div className="space-y-4">
      <SettingsSection
        title={HISTORY_SETTINGS_WORDS.thisMac}
        description={HISTORY_SETTINGS_WORDS.thisMacLine}
        action={
          <UiButton onClick={onLookAgain} disabled={looking}>
            {HISTORY_WORDS.lookAgain}
          </UiButton>
        }
      >
        {model.vault !== null && (
          <SettingsRow
            title={HISTORY_SETTINGS_WORDS.vault}
            marks={{ "data-vault-space": model.vault.low ? "low" : "normal" }}
            description={
              model.vault.low ? (
                <span className="vf-history-settings-error" role="status">
                  {HISTORY_SETTINGS_WORDS.vaultLow}
                </span>
              ) : undefined
            }
          >
            <span className="vf-history-settings-note">{model.vault.summary}</span>
          </SettingsRow>
        )}
        {looking ? (
          <p className="vf-history-settings-note">{HISTORY_WORDS.looking}</p>
        ) : model.thisMac.kind === "unavailable" ? (
          <p className="vf-history-settings-note">{HISTORY_SETTINGS_WORDS.unavailable}</p>
        ) : model.thisMac.kind === "none" ? (
          <p className="vf-history-settings-note">{HISTORY_SETTINGS_WORDS.none}</p>
        ) : (
          <ul className="vf-history-settings-agents">
            {model.thisMac.blocks.map((block) => (
              <li key={block.agent} className="vf-history-settings-agent" data-agent={block.agent}>
                <div className="vf-history-settings-agent-head">
                  <span className="vf-history-settings-mark" aria-hidden="true">
                    <AgentIcon providerId={block.agent} />
                  </span>
                  <span className="vf-history-settings-agent-label">{block.label}</span>
                  {block.root !== null && (
                    <span className="vf-history-settings-agent-root vf-ui-mono">{block.root}</span>
                  )}
                </div>
                {block.kinds.map((row) => (
                  <KindRowView key={row.bulk} row={row} {...kinds} />
                ))}
              </li>
            ))}
          </ul>
        )}
        {said("this-mac")}
      </SettingsSection>

      {model.profiles.length > 0 && (
        <SettingsSection
          title={HISTORY_SETTINGS_WORDS.profiles}
          description={HISTORY_SETTINGS_WORDS.profilesLine}
        >
          <ul className="vf-history-settings-rows">
            {model.profiles.map((row) => (
              <li key={row.bulk} className="vf-history-settings-row" data-bulk={row.bulk}>
                <span className="vf-history-settings-mark" aria-hidden="true">
                  <FieldGlyph name="folder" size={18} />
                </span>
                <span className="vf-history-settings-row-words">
                  <span className="vf-history-settings-row-name">{row.label}</span>
                  <span className="vf-history-settings-row-line">{row.line}</span>
                </span>
                {row.ask !== null && (
                  <UiButton
                    className="vf-history-settings-act"
                    disabled={asking !== null || busy !== null}
                    onClick={() => row.ask !== null && onAsk(row.ask)}
                  >
                    {HISTORY_SETTINGS_WORDS.clear}
                  </UiButton>
                )}
              </li>
            ))}
          </ul>
          {model.profiles.map((row) => {
            const standing = standingAsk(held, row.bulk, row.ask, asking);
            return standing === null ? null : (
              <SettingsAsk
                key={row.bulk}
                label={standing.lines[0] ?? HISTORY_SETTINGS_WORDS.confirm}
                lines={standing.lines}
                confirm={HISTORY_SETTINGS_WORDS.confirm}
                running={busy === standing.bulk}
                onConfirm={() => onConfirm(standing)}
                onCancel={onCancel}
              />
            );
          })}
          {said("profiles")}
        </SettingsSection>
      )}

      {model.sparks !== null && (
        <SettingsSection
          title={HISTORY_SETTINGS_WORDS.sparks}
          description={HISTORY_SETTINGS_WORDS.sparksLine}
        >
          <div className="vf-history-settings-row" data-bulk="sparks">
            <span className="vf-history-settings-mark" aria-hidden="true">
              <FieldGlyph name="sparkle" size={16} />
            </span>
            <span className="vf-history-settings-row-words">
              <span className="vf-history-settings-row-name">{model.sparks.title}</span>
              {model.sparks.line !== null && (
                <span className="vf-history-settings-row-line">{model.sparks.line}</span>
              )}
            </span>
            {model.sparks.open && onOpenSparks !== undefined && (
              <UiButton className="vf-history-settings-act" onClick={onOpenSparks}>
                {HISTORY_SETTINGS_WORDS.sparksSettings}
                <FieldGlyph name="chevron" size={12} />
              </UiButton>
            )}
          </div>
        </SettingsSection>
      )}

      <SettingsSection
        title={HISTORY_SETTINGS_WORDS.onThisMac}
        description={HISTORY_SETTINGS_WORDS.onThisMacLine}
        action={
          <UiButton
            onClick={() => clearAll !== null && onAsk(clearAll)}
            disabled={clearAll === null || asking !== null || busy !== null}
          >
            {HISTORY_SETTINGS_WORDS.clearAll}
          </UiButton>
        }
      >
        {kept.kind === "looking" ? (
          <p className="vf-history-settings-note">{HISTORY_SETTINGS_WORDS.measuring}</p>
        ) : kept.kind === "unavailable" ? (
          <p className="vf-history-settings-note">{HISTORY_SETTINGS_WORDS.unavailable}</p>
        ) : kept.space !== null && (kept.keptBytes ?? 0) > 0 ? (
          <div className="vf-history-settings-space">
            <HistorySpace space={kept.space} />
          </div>
        ) : kept.space === null ? (
          <p className="vf-history-settings-note">History hasn't measured its space yet.</p>
        ) : (
          <p className="vf-history-settings-note">History keeps nothing on this Mac.</p>
        )}
        {allAsked !== null && (
          <SettingsAsk
            label={allAsked.lines[0] ?? HISTORY_SETTINGS_WORDS.clearAllConfirm}
            lines={allAsked.lines}
            confirm={HISTORY_SETTINGS_WORDS.clearAllConfirm}
            running={busy === allAsked.bulk}
            onConfirm={() => onConfirm(allAsked)}
            onCancel={onCancel}
          />
        )}
        {said("on-this-mac")}
      </SettingsSection>
    </div>
  );
}

/** The page asks `index.bulks` this often while it is open, and sooner while a kind is read (HD-7). */
const ASK_EVERY_MS = 5_000;
const ASK_READING_MS = 2_000;

/** What `index.bulks` and the catalog say, read while the page is open. Each ask is numbered: `answered` is the number
 * of the ask whose answer stands (an older answer arriving late never replaces a newer one), `nextAsk` the number the
 * next ask takes. Storage's History tile reads the same while it is shown (2026-12-19). */
export function useHistoryBulks(client: ReturnType<typeof useFielddClient>): {
  bulks: IndexBulksResult | null;
  labels: ReadonlyMap<string, string>;
  looking: boolean;
  askNow: () => void;
  answered: number;
  nextAsk: () => number;
} {
  const [bulks, setBulks] = useState<IndexBulksResult | null>(null);
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(new Map());
  const [looking, setLooking] = useState(true);
  const [answered, setAnswered] = useState(0);
  const asked = useRef(0);
  const ask = useRef<() => void>(() => undefined);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let applied = 0;
    const once = async (): Promise<void> => {
      clearTimeout(timer);
      asked.current += 1;
      const mine = asked.current;
      let next: IndexBulksResult | null = null;
      try {
        const [answer, catalog] = await Promise.all([
          client.request("index.bulks", {}),
          client.request("agent.catalog", {}).then(
            (found) => AgentCatalogResult.parse(found),
            () => null,
          ),
        ]);
        next = IndexBulksResult.parse(answer);
        if (!stopped && catalog !== null)
          setLabels(new Map(catalog.catalog.map((row) => [row.id, row.label] as const)));
      } catch {
        next = null;
      }
      if (stopped || mine < applied) return;
      applied = mine;
      setBulks(next);
      setAnswered(mine);
      setLooking(false);
      clearTimeout(timer);
      timer = setTimeout(() => void once(), anyReading(next) ? ASK_READING_MS : ASK_EVERY_MS);
    };
    ask.current = () => void once();
    void once();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ask.current = () => undefined;
    };
  }, [client]);
  const askNow = useCallback(() => ask.current(), []);
  const nextAsk = useCallback(() => asked.current + 1, []);
  return { bulks, labels, looking, askNow, answered, nextAsk };
}

/** The agent (its catalog id) whose outside kind a Bring in names, so its moment is retired with it. */
function agentOfKind(model: HistorySettingsModel, agentKind: string): string | null {
  if (model.thisMac.kind !== "agents") return null;
  return (
    model.thisMac.blocks.find((block) =>
      block.kinds.some((row) => row.act?.kind === "bring-in" && row.act.agentKind === agentKind),
    )?.agent ?? null
  );
}

export function HistorySettings({
  onOpenSparks,
}: {
  /** Sparks settings: the Settings panel's own page change */
  onOpenSparks?: (() => void) | undefined;
}): ReactElement {
  const client = useFielddClient();
  const { bulks, labels, looking, askNow: askBulks, answered, nextAsk } = useHistoryBulks(client);
  const { kept, askNow: askKept } = useHistoryKept(client);
  const [asking, setAsking] = useState<string | null>(null);
  // A background inventory refresh must never switch an open confirmation to a successor store.
  const reviewed = useRef<string | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<HistorySettingsRefusal | null>(null);
  // a clear answered `clearing` (committed, finishing on its own): its pill stays until a read asked after that answer
  // says the row no longer clears (HR-V4, mend of 2026-11-28)
  const [finishing, setFinishing] = useState<{ ask: ClearAsk; from: number } | null>(null);
  const model = historySettingsOf(bulks, labels, Date.now());
  useEffect(() => {
    if (finishing === null || answered < finishing.from || stillClearing(bulks, finishing.ask.bulk))
      return;
    const { bulk } = finishing.ask;
    setFinishing(null);
    setBusy((now) => (now === bulk ? null : now));
    setAsking((now) => (now === bulk ? null : now));
  }, [answered, bulks, finishing]);

  // The agent a surface asked about (Godview's unseen conversation, its Bring in…): its block in view once drawn
  const [focus] = useState(() => takeHistorySettingsFocus()?.agent ?? null);
  const page = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (focus === null || focused.current || looking) return;
    focused.current = true;
    const block = page.current?.querySelector(`[data-agent="${CSS.escape(focus)}"]`);
    block?.scrollIntoView?.({ block: "center" });
  });

  const after = (): void => {
    askBulks();
    askKept();
    requestHistoryRoomRefresh();
  };
  const sectionOf = (bulk: string): HistorySettingsRefusal["section"] =>
    bulk === "all" ? "on-this-mac" : bulk.startsWith("profile:") ? "profiles" : "this-mac";

  const bringIn = (agentKind: string): void => {
    const key = `bring-in:${agentKind}`;
    setBusy(key);
    setRefusal(null);
    // one agent brought in (S16 item 4: what is brought in only grows); its moment retired with it
    bringInAgent(client, { kind: agentKind, agent: agentOfKind(model, agentKind) }).then(
      () => {
        setBusy((now) => (now === key ? null : now));
        after();
      },
      (cause: unknown) => {
        setBusy((now) => (now === key ? null : now));
        peekHost()
          ?.logger.child({ component: "history_settings" })
          .warn("renderer.history.bring_in_failed", "Bring in was refused", {
            cause: (cause instanceof Error ? cause.message : String(cause)).slice(0, 512),
          });
        setRefusal({ section: "this-mac", text: HISTORY_WORDS.couldnt });
        after();
      },
    );
  };

  const confirm = (ask: ClearAsk): void => {
    setBusy(ask.bulk);
    setRefusal(null);
    const proof = reviewed.current === undefined ? {} : { clearToken: reviewed.current };
    const request =
      ask.bulk === "all"
        ? client.request("index.clear", proof)
        : client.request("index.bulks.clear", { bulk: ask.bulk, ...proof });
    request.then(
      () => {
        setBusy(null);
        setAsking(null);
        after();
      },
      (cause: unknown) => {
        const refused = clearRefusalWords(cause);
        if (refused === null) {
          // committed and finishing (S16 items 2, 3 as amended): "Clearing…" stays while the page reads again
          setFinishing({ ask, from: nextAsk() });
          after();
          return;
        }
        setBusy(null);
        setAsking(null);
        setRefusal({ section: sectionOf(ask.bulk), text: refused });
        after();
      },
    );
  };

  return (
    <div ref={page}>
      <HistorySettingsView
        model={model}
        kept={kept}
        looking={looking}
        asking={asking}
        busy={busy}
        held={finishing?.ask ?? null}
        refusal={refusal}
        onLookAgain={askBulks}
        onBringIn={bringIn}
        onAsk={(ask) => {
          reviewed.current =
            ask.bulk === "all"
              ? bulks?.clearAllToken
              : bulks?.bulks.find((row) => row.id === ask.bulk)?.clearToken;
          if (bulks?.vaultSpace !== undefined && !reviewed.current) {
            setRefusal({ section: sectionOf(ask.bulk), text: HISTORY_SETTINGS_WORDS.stale });
            askBulks();
            return;
          }
          setRefusal(null);
          setAsking(ask.bulk);
        }}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
        onOpenSparks={onOpenSparks}
      />
    </div>
  );
}
