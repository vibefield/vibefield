import { useEffect, useState } from "react";

// THE CLOCK A CHAT'S TIMES ARE SAID BY (SP-1b; cut out of `ChatView` at SA-7, 2026-12-24, so that a chat over another
// view reads the same one).

/** How often the times are said again while the chat shows ("now" becomes "9:41"). */
const CLOCK_MS = 30_000;

/** Epoch ms, read as the chat shows and again while it does; hidden, it stands. */
export function useChatClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}
