import { type BrowserCacheRequest, BrowserCacheResult } from "@vibefield/contracts";
import { InlineNotice, UiButton } from "@vibefield/design-kit/primitives";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { formatBytes } from "../format/bytes";
import type { FieldHost } from "../host";
import { SettingsAsk } from "./SettingsAsk";
import { SettingsSection } from "./settings-ui";

type CacheHost = NonNullable<FieldHost["browserCache"]>;

function resultText(result: BrowserCacheResult): string {
  switch (result.state) {
    case "empty":
      return "No cached web content was found in browser profiles opened this session.";
    case "busy":
      return "Another cache check is in progress. Try again in a moment.";
    case "stale":
      return "The preview expired or the active profiles changed. Check the cache again.";
    case "unavailable":
      return "Couldn’t verify the browser cache. Check again with this window in front.";
    case "finished": {
      const scope = result.profiles === 1 ? "1 profile" : `${result.profiles} profiles`;
      const done =
        result.cleared === result.profiles
          ? `Cleared cached web content for ${scope}.`
          : result.profiles === 1
            ? "Couldn’t clear this web cache. Try again."
            : `Cleared web caches for ${result.cleared} of ${result.profiles} profiles. Try again for the rest.`;
      return result.after === null
        ? `${done} Couldn’t measure the remaining cache.`
        : `${done} Cache size went from ${formatBytes(result.before)} to ${formatBytes(result.after)}.`;
    }
    default:
      return "";
  }
}

export function StorageCacheView({
  result,
  pending,
  act,
}: {
  result: BrowserCacheResult | null;
  pending: BrowserCacheRequest["action"] | null;
  act: (request: BrowserCacheRequest) => void;
}): ReactElement {
  const ready = result?.state === "ready" ? result : null;
  const notice = result ? resultText(result) : "";
  const warning =
    result?.state === "stale" ||
    result?.state === "unavailable" ||
    (result?.state === "finished" && (result.cleared !== result.profiles || result.after === null));
  return (
    <SettingsSection
      title="Temporary browser files"
      description="Check downloaded web content on the profile drive for browser profiles opened this session. Code and graphics caches are excluded."
      action={
        !ready ? (
          <UiButton
            disabled={pending !== null}
            running={pending === "preview"}
            onClick={() => act({ action: "preview" })}
          >
            {pending === "preview" ? "Checking…" : "Check cache"}
          </UiButton>
        ) : undefined
      }
    >
      {ready && (
        <SettingsAsk
          label="Clear web cache"
          lines={[
            `Clear about ${formatBytes(ready.bytes)} of web cache ${ready.profiles === 1 ? "for this profile" : `across ${ready.profiles} profiles`}?`,
            "Pages may load more slowly next time. Cookies, sign-ins and saved site data stay on this computer.",
          ]}
          confirm="Clear cache"
          running={pending === "clear"}
          onConfirm={() => act({ action: "clear", nonce: ready.nonce })}
          onCancel={() => act({ action: "cancel", nonce: ready.nonce })}
        />
      )}
      {notice && (
        <InlineNotice role="status" tone={warning ? "attention" : "neutral"}>
          {notice}
        </InlineNotice>
      )}
    </SettingsSection>
  );
}

export function StorageCache({
  host,
  remeasure,
}: {
  host: CacheHost;
  remeasure: () => void;
}): ReactElement {
  const [result, setResult] = useState<BrowserCacheResult | null>(null);
  const [pending, setPending] = useState<BrowserCacheRequest["action"] | null>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function act(request: BrowserCacheRequest) {
    if (busy.current) return;
    busy.current = true;
    setPending(request.action);
    if (request.action !== "clear") setResult(null);
    let next: BrowserCacheResult;
    try {
      next = BrowserCacheResult.parse(await host(request));
    } catch {
      next = { state: "unavailable" };
    } finally {
      busy.current = false;
    }
    if (!mounted.current) return;
    setPending(null);
    setResult(next);
    if (request.action === "clear") remeasure();
  }
  return (
    <StorageCacheView result={result} pending={pending} act={(request) => void act(request)} />
  );
}
