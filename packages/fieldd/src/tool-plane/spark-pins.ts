import {
  type ComposeSparksListResult,
  ComposeSparksPinParams,
  ComposeSparksSubscribeParams,
  PRODUCT_API_LIMITS,
  type SparkSummary,
} from "@vibefield/contracts";
import { RpcCallError } from "../native-link";
import type { ObjectDoorsApi } from "../objects/doors";
import { RevisionedSubscription, wholeValueView } from "../projection";
import type { ToolPlaneAudit } from "./index";
import { admitSparkActor, admitSparkReader } from "./spark-doors";
import type { SparkService } from "./sparks";

// SA-4 (2026-12-24) — two of the sparks' doors (compose.ts, SA-1). `compose.sparks.pin` pins a spark or takes its pin
// off, and `compose.sparks.subscribe` sends this desktop's sparks, whole, as their records change. Both are `sparks.use`
// and federated: a screen on another desktop, or a phone, reaches the desktop that keeps the spark through its own home,
// as with `compose.sparks.open`, and spark-doors.ts says who is answered. The stream is this desktop's sparks alone: the
// home's merge of every desktop's is `compose.sparks.list`'s.

export interface SparkPinDoorsDeps {
  readonly sparks: Pick<SparkService, "list" | "pin" | "pinnable">;
  /** a record was kept, taken away or set aside (`SparkStore.onChange`); answers its unsubscribe */
  onChange(listener: () => void): () => void;
  readonly audit: ToolPlaneAudit;
  /** this desktop's id, which every spark it answers names */
  self(): string;
  /** a frame that could not be read or sent; the next change tries again */
  onFrameFailed(error: unknown): void;
}

export function registerSparkPinDoors(api: ObjectDoorsApi, deps: SparkPinDoorsDeps): void {
  const here = (spark: SparkSummary): SparkSummary => ({ ...spark, device: deps.self() });

  api.registerSubscription("compose.sparks.subscribe", (ctx, params, emit) => {
    admitSparkReader(ctx, "compose.sparks.subscribe");
    if (!ComposeSparksSubscribeParams.safeParse(params ?? {}).success)
      throw new RpcCallError("PRECONDITION_FAILED", "expected { device? }", false);
    // Records that cannot be read refuse the open in the store's words: a stream never begins with fewer sparks.
    // A screen asks for the list too, so the one it holds may be newer than the last frame. Each change therefore
    // replaces what it holds (`resnapshot`), also one that was undone before its frame left: that frame is equal to
    // the last one, and `wholeValueDoor`, which sends only what moved, would send nothing.
    const stream: RevisionedSubscription<ComposeSparksListResult, ComposeSparksListResult> =
      new RevisionedSubscription({
        view: wholeValueView(() => ({ sparks: deps.sparks.list().map(here) })),
        subscribe: () => deps.onChange(() => stream.resnapshot()),
        emit,
        minIntervalMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS,
        onError: (error) => deps.onFrameFailed(error),
      });
    return { snapshot: stream.snapshot, dispose: () => stream.dispose() };
  });

  api.register("compose.sparks.pin", async (ctx, params) => {
    admitSparkActor(ctx, "compose.sparks.pin");
    const parsed = ComposeSparksPinParams.safeParse(params);
    if (!parsed.success)
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "expected { spark, pinned: boolean, device? }",
        false,
      );
    const { spark: id, pinned } = parsed.data;
    // asked before the audit: a pin refused with nothing changed leaves no line there
    deps.sparks.pinnable(id, pinned);
    return await deps.audit.required(
      ctx,
      { action: "compose.spark.pin", target: { kind: "spark", id }, attrs: { pinned } },
      () => ({ spark: here(deps.sparks.pin(id, pinned)) }),
      () => ({ outcome: "succeeded", attrs: { pinned } }),
    );
  });
}
