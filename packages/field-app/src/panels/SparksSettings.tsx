import {
  ComposeSparksHistoryResult,
  ComposeSparksListResult,
  type SparkSummary,
} from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { SparkFace } from "@vibefield/design-kit/spark-face";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { SettingsAsk } from "./SettingsAsk";
import { SettingsSection } from "./settings-ui";
import {
  refusalWords,
  SPARKS_WORDS,
  type SparkHistoryRowModel,
  type SparksPageModel,
  sparksAskAfter,
  sparksPageOf,
} from "./sparks-settings-model";
import "./sparks-settings.css";

// SETTINGS → SPARKS (track HR, HR-V4; HR-D17, HR-D18 and HR-D27 ruled 2026-11-26; DESIGN.md §8 "Settings →
// Sparks"; SEAMS S16 items 7 and 8). The sparks' own page, after History in the Workspace group: what the Sparks bulk
// keeps, for which sparks, the sparks you deleted on one row, and the one act, Clear spark history…, asked once in the
// page. Sparks have a history of their own, kept apart from the rest of History and cleared only here, and only whole.
// Clearing empties every thread and keeps every spark; each spark's next message starts a new conversation. The view
// is controller-free, so the catalog mounts the shipping face over fixture answers.

/** What the page has read: nothing yet, the two answers, or a read that failed. */
export type SparksReading =
  | { readonly kind: "looking" }
  | { readonly kind: "unread" }
  | {
      readonly kind: "read";
      readonly page: SparksPageModel;
      readonly clearToken?: string | undefined;
    };

function SparkRow({ row }: { row: SparkHistoryRowModel }): ReactElement {
  return (
    <li className="vf-sparks-settings-row" data-spark={row.id}>
      <span className="vf-sparks-settings-mark" aria-hidden="true">
        <SparkFace seed={row.seed} status="ready" size={24} />
      </span>
      <span className="vf-sparks-settings-words">
        <span className="vf-sparks-settings-name">{row.name}</span>
        <span className="vf-sparks-settings-line">{row.line}</span>
      </span>
      <span className="vf-sparks-settings-size">{row.size}</span>
    </li>
  );
}

export function SparksSettingsView({
  reading,
  unfolded,
  asking,
  clearing,
  error,
  onUnfold,
  onAsk,
  onConfirm,
  onCancel,
}: {
  reading: SparksReading;
  /** the folded sparks were pressed open */
  unfolded: boolean;
  /** Clear spark history… was pressed: the question stands */
  asking: boolean;
  /** the clear runs */
  clearing: boolean;
  /** a clear refused, in the page's words */
  error: string | null;
  onUnfold: () => void;
  onAsk: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  const page = reading.kind === "read" ? reading.page : null;
  // off while nothing is kept, and while the page cannot be read: nothing is said beside it (after Q33)
  const off = page === null || page.empty || asking || clearing;
  return (
    <SettingsSection
      title={SPARKS_WORDS.title}
      description={SPARKS_WORDS.line}
      action={
        <UiButton onClick={onAsk} disabled={off}>
          {SPARKS_WORDS.act}
        </UiButton>
      }
    >
      {reading.kind === "looking" ? (
        <p className="vf-sparks-settings-total">{SPARKS_WORDS.measuring}</p>
      ) : reading.kind === "unread" ? (
        <p className="vf-sparks-settings-note">{SPARKS_WORDS.unread}</p>
      ) : page === null || page.empty ? (
        <p className="vf-sparks-settings-note">{SPARKS_WORDS.empty}</p>
      ) : (
        <>
          <p className="vf-sparks-settings-total">{page.total}</p>
          <ul className="vf-sparks-settings-rows">
            {page.shown.map((row) => (
              <SparkRow key={row.id} row={row} />
            ))}
            {page.folded !== null &&
              (unfolded ? (
                page.folded.rows.map((row) => <SparkRow key={row.id} row={row} />)
              ) : (
                <li className="vf-sparks-settings-row" data-row="more">
                  <button type="button" className="vf-sparks-settings-more" onClick={onUnfold}>
                    <span className="vf-sparks-settings-mark" aria-hidden="true">
                      <FieldGlyph name="chevron" size={14} />
                    </span>
                    <span className="vf-sparks-settings-words">
                      <span className="vf-sparks-settings-name">{page.folded.title}</span>
                    </span>
                    <span className="vf-sparks-settings-size">{page.folded.size}</span>
                  </button>
                </li>
              ))}
            {page.deleted !== null && (
              <li className="vf-sparks-settings-row" data-row="deleted">
                <span className="vf-sparks-settings-mark" aria-hidden="true">
                  <FieldGlyph name="sparkle" size={16} />
                </span>
                <span className="vf-sparks-settings-words">
                  <span className="vf-sparks-settings-name">{page.deleted.title}</span>
                  <span className="vf-sparks-settings-line">{page.deleted.line}</span>
                </span>
                <span className="vf-sparks-settings-size">{page.deleted.size}</span>
              </li>
            )}
          </ul>
          <p className="vf-sparks-settings-note">{SPARKS_WORDS.note}</p>
        </>
      )}
      {page !== null && (asking || clearing) && (
        <SettingsAsk
          label={SPARKS_WORDS.confirm}
          lines={page.question}
          confirm={SPARKS_WORDS.confirm}
          running={clearing}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
      {error !== null && (
        <p className="vf-sparks-settings-error" role="alert">
          {error}
        </p>
      )}
    </SettingsSection>
  );
}

/** Both reads, at once: what the Sparks bulk keeps, and the sparks that name and face its rows. */
async function readSparks(
  client: ReturnType<typeof useFielddClient>,
): Promise<{ history: ComposeSparksHistoryResult; sparks: readonly SparkSummary[] }> {
  const [history, list] = await Promise.all([
    client.request("compose.sparks.history", {}),
    client.request("compose.sparks.list", {}),
  ]);
  return {
    history: ComposeSparksHistoryResult.parse(history),
    sparks: ComposeSparksListResult.parse(list).sparks,
  };
}

/** Settings → Sparks' reads and its one clear, held while it is open: the read every few seconds, one at a time, and
 * Clear spark history…'s question and its run. Storage's Sparks tile holds the same (2026-12-19). `onCleared` is told
 * when a clear has finished, the pages' reads already asked again. */
export function useSparksHistory(onCleared?: () => void): {
  reading: SparksReading;
  /** the two answers the reading was made from, for a page that lists sparks its own way */
  read: { history: ComposeSparksHistoryResult; sparks: readonly SparkSummary[] } | null;
  asking: boolean;
  clearing: boolean;
  error: string | null;
  ask: () => void;
  confirm: () => void;
  cancel: () => void;
} {
  const client = useFielddClient();
  const [reading, setReading] = useState<SparksReading>({ kind: "looking" });
  const [read, setRead] = useState<{
    history: ComposeSparksHistoryResult;
    sparks: readonly SparkSummary[];
  } | null>(null);
  const reviewed = useRef<string | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const cleared = useRef(onCleared);
  cleared.current = onCleared;
  // the next read, one at a time: every answer schedules the one after it (HR-V4, mend of 2026-11-28)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // each read numbered, so an older answer arriving late never replaces a newer one
  const asked = useRef(0);
  const applied = useRef(0);
  // a clear answered `clearing`: its pill stays until a read asked after that answer says the bulk no longer clears
  // (the number of that first read), or null
  const finishing = useRef<number | null>(null);
  const again = useRef<() => void>(() => undefined);
  again.current = (): void => {
    clearTimeout(timer.current);
    asked.current += 1;
    const mine = asked.current;
    readSparks(client).then(
      ({ history, sparks }) => {
        if (!mounted.current || mine < applied.current) return;
        applied.current = mine;
        setRead({ history, sparks });
        setReading({
          kind: "read",
          page: sparksPageOf(history, sparks, Date.now()),
          clearToken: history.clearToken,
        });
        if (
          finishing.current !== null &&
          mine >= finishing.current &&
          history.state !== "clearing"
        ) {
          finishing.current = null;
          setClearing(false);
          setAsking(false);
          cleared.current?.();
        }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => again.current(), sparksAskAfter(history.state));
      },
      () => {
        if (!mounted.current || mine < applied.current) return;
        applied.current = mine;
        setReading({ kind: "unread" });
        clearTimeout(timer.current);
        timer.current = setTimeout(
          () => again.current(),
          sparksAskAfter(finishing.current !== null ? "clearing" : null),
        );
      },
    );
  };
  useEffect(() => {
    mounted.current = true;
    again.current();
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const confirm = (): void => {
    setClearing(true);
    setError(null);
    const proof = reviewed.current === undefined ? {} : { clearToken: reviewed.current };
    client.request("compose.sparks.history.clear", proof).then(
      () => {
        if (!mounted.current) return;
        setClearing(false);
        setAsking(false);
        again.current();
        cleared.current?.();
      },
      (cause: unknown) => {
        if (!mounted.current) return;
        const refused = refusalWords(cause);
        if (refused === null) {
          // committed and finishing (S16 item 8 as amended): "Clearing…" stays, and the page reads again
          finishing.current = asked.current + 1;
          again.current();
          return;
        }
        setClearing(false);
        setAsking(false);
        setError(refused);
        again.current();
      },
    );
  };

  return {
    reading,
    read,
    asking,
    clearing,
    error,
    ask: () => {
      reviewed.current = reading.kind === "read" ? reading.clearToken : undefined;
      setError(null);
      setAsking(true);
    },
    confirm,
    cancel: () => setAsking(false),
  };
}

export function SparksSettings(): ReactElement {
  const sparks = useSparksHistory();
  const [unfolded, setUnfolded] = useState(false);
  return (
    <div className="space-y-4">
      <SparksSettingsView
        reading={sparks.reading}
        unfolded={unfolded}
        asking={sparks.asking}
        clearing={sparks.clearing}
        error={sparks.error}
        onUnfold={() => setUnfolded(true)}
        onAsk={sparks.ask}
        onConfirm={sparks.confirm}
        onCancel={sparks.cancel}
      />
    </div>
  );
}
