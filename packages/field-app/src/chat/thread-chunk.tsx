import {
  Component,
  type ComponentType,
  lazy,
  type ReactElement,
  type ReactNode,
  Suspense,
  useCallback,
  useState,
} from "react";
import { getRendererLogger } from "../logging";
import type { ThreadConversationProps } from "./ThreadConversation";
import { FLOW_WORDS } from "./thread-words";
import type { TranscriptReading } from "./transcript-port";
import "./thread-flow.css";

// CHAT'S THREAD'S CHUNK (HR-V5, 2026-11-27; S19.3). The shared conversation view, its sheet and `ThreadConversation`
// are one lazy chunk, `ThreadConversation`, reached by the ONE dynamic import below and by nothing static
// (`ui-system-boundaries` holds the source to that, `pnpm bundle:assert` the build): the view is the window's only
// when Chat shows a thread. It is fetched when the window is next idle after the chrome has mounted (ChromeLayer's,
// as History's room is), so the first thread finds it here; it mounts on the first thread shown. While it arrives the
// flow says it reads the conversation, and a chunk that will not load, or a thread that fails as it draws, is said in
// the flow's place in the unreadable line's words: it never takes the window down with it.
// SA-7 (2026-12-24): a thread whose chunk is here is drawn in the commit that opens it. A lazy component shows its
// fallback even then, and React keeps a fallback up for 300ms once it stands, so every spark pressed said it was being
// read. The line's own sheet, `thread-flow.css`, comes with this module and not with the chunk: the line stands exactly
// while the chunk is not here, and without its sheet neither it nor the composer under it stood in its place.

type ThreadModule = typeof import("./ThreadConversation");
type ThreadComponent = ComponentType<ThreadConversationProps>;

/** The idle prefetch's ceiling, as History's room's. */
export const THREAD_PREFETCH_TIMEOUT_MS = 2_000;

export interface ThreadLoader {
  /** The thread's module: one import shared by every caller; a refusal is not kept, so the next call asks again. */
  load(): Promise<ThreadModule>;
  /** The thread's module once it is here, for a thread to be drawn at once; null until then. It asks for nothing. */
  loaded(): ThreadModule | null;
  /** Fetch the thread's chunk when the window is next idle; answers the cancel. */
  prefetchWhenIdle(timeoutMs?: number): () => void;
}

interface IdleScope {
  requestIdleCallback?: (task: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
}

/** A loader over `importThread`: the product's is the thread's one dynamic import; a test hands its own. */
export function threadLoader(importThread: () => Promise<ThreadModule>): ThreadLoader {
  let pending: Promise<ThreadModule> | null = null;
  let here: ThreadModule | null = null;
  const load = (): Promise<ThreadModule> => {
    pending ??= importThread().then(
      (module) => {
        here = module;
        return module;
      },
      (error: unknown) => {
        pending = null;
        throw error;
      },
    );
    return pending;
  };
  return {
    load,
    loaded: () => here,
    prefetchWhenIdle(timeoutMs = THREAD_PREFETCH_TIMEOUT_MS) {
      const scope = globalThis as IdleScope;
      if (typeof scope.requestIdleCallback !== "function") return () => undefined;
      const handle = scope.requestIdleCallback(
        () => {
          // a refusal here is said by the first thread shown, in the flow's place
          load().catch(() => undefined);
        },
        { timeout: timeoutMs },
      );
      return () => scope.cancelIdleCallback?.(handle);
    },
  };
}

/** The product's loader: the thread's one dynamic import. */
const THREAD = threadLoader(() => import("./ThreadConversation"));

/** Fetch the thread's chunk when the window is next idle (ChromeLayer's); answers the cancel. */
export function prefetchThreadWhenIdle(timeoutMs?: number): () => void {
  return THREAD.prefetchWhenIdle(timeoutMs);
}

/** The thread itself once its code is here, drawn at once; else a fresh lazy one, which says it is reading: one per
 * attempt, since a lazy component keeps its refusal for life. */
function threadOf(loader: ThreadLoader): ThreadComponent {
  return (
    loader.loaded()?.ThreadConversation ??
    lazy(async () => ({ default: (await loader.load()).ThreadConversation }))
  );
}

/** A line said centred in the flow's place, as Chat's other honest lines are: the record first read or unreadable (the
 * thread's own, and the catalog's over the same reading), the chunk arriving, or the thread that could not draw. */
export function ThreadFlowLine({
  state,
  words,
}: {
  state: "reading" | "unreadable";
  words: string;
}): ReactElement {
  return (
    <div className="vf-chat-flow" data-flow-state={state}>
      <p className="vf-chat-flow-words" role="status">
        {words}
      </p>
    </div>
  );
}

/** The spark's record first read, or unreadable in fieldd's words, in the flow's place (2026-11-27: the thread's and
 * the catalog's one drawing of it). */
export function ThreadRecordLine({
  name,
  reading,
}: {
  name: string;
  reading: Exclude<TranscriptReading, { readonly state: "ready" }>;
}): ReactElement {
  return reading.state === "reading" ? (
    <ThreadFlowLine state="reading" words={FLOW_WORDS.reading(name)} />
  ) : (
    <ThreadFlowLine state="unreadable" words={FLOW_WORDS.unreadable(name, reading.reason)} />
  );
}

/** Holds what failed (the chunk refused, or the thread as it drew) in the flow's place. */
class ThreadBoundary extends Component<
  { name: string; onRetry: () => void; children: ReactNode },
  { reason: string | null }
> {
  override state: { reason: string | null } = { reason: null };
  static getDerivedStateFromError(error: unknown): { reason: string } {
    return { reason: error instanceof Error ? error.message : String(error) };
  }
  override componentDidCatch(error: unknown): void {
    getRendererLogger()
      .child({ component: "chat" })
      .error("renderer.chat.thread_failed", "Chat's thread could not draw", error);
  }
  override componentDidUpdate(previous: { name: string }): void {
    // another spark's thread is drawn anew
    if (previous.name !== this.props.name && this.state.reason !== null) this.props.onRetry();
  }
  override render(): ReactNode {
    if (this.state.reason === null) return this.props.children;
    return (
      <ThreadFlowLine
        state="unreadable"
        words={FLOW_WORDS.unreadable(this.props.name, this.state.reason)}
      />
    );
  }
}

/** Chat's thread through its chunk: the thread at once when the chunk is here, else the reading line while it arrives,
 * and what failed in the unreadable line's words if it cannot draw. `loader` is the product's unless a test hands its
 * own. */
export function ThreadConversationMount({
  loader = THREAD,
  ...thread
}: ThreadConversationProps & { loader?: ThreadLoader }): ReactElement {
  // decided once, and again for another attempt: a thread that changed as its code came would be mounted anew
  const [Thread, setThread] = useState<ThreadComponent>(() => threadOf(loader));
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setThread(() => threadOf(loader));
    setAttempt((count) => count + 1);
  }, [loader]);
  const name = thread.entry.spark.name;
  return (
    <ThreadBoundary key={attempt} name={name} onRetry={retry}>
      <Suspense fallback={<ThreadFlowLine state="reading" words={FLOW_WORDS.reading(name)} />}>
        <Thread {...thread} />
      </Suspense>
    </ThreadBoundary>
  );
}
