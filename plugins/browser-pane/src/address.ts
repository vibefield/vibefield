// The ADDRESS — as the head prints it and as it is typed (the prototype's lab/web-feed.ts `displayOf` and
// `resolveAddress`, moved; BROWSER.md §6). Pure.
//
// PK-3 (2026-12-16) — A PANE WITH NO ADDRESS YET (`hasNoAddress`): the address a new pane has always been made with
// (`SAMPLE_URL`, as people's boards and desktops store it), an empty one, or about:blank. It shows the start page
// (start-page.ts); its head prints nothing, and in hand its capsule is empty, with the prompt.

import { SAMPLE_URL } from "./ids";

/** The prompt the capsule carries when there is no address — the start page's (Safari's words). */
export const PROMPT = "Search or enter website name";

/** PK-3 (2026-12-16) — does a pane at this address have no address yet: the one a new pane is made with, none, or about:blank? */
export function hasNoAddress(url: string): boolean {
  const t = url.trim();
  return t === "" || t === SAMPLE_URL || t.toLowerCase() === "about:blank";
}

/** A URL as the head prints it: the host (without its `www.`), as Safari does; nothing for a blank page, nor for a pane with no
 * address yet; a file by its name. */
export function displayOf(url: string): string {
  if (hasNoAddress(url)) return "";
  try {
    const u = new URL(url);
    if (u.protocol === "about:") return "";
    if (u.protocol === "file:") return decodeURIComponent(u.pathname.split("/").pop() ?? "");
    return u.host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Is the address a secure one (the head's lock)? Never one with no address yet. */
export const isSecure = (url: string): boolean => {
  if (hasNoAddress(url)) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

/** What an address typed into the head means: a URL, a host — or a search. Nothing typed is no address (a new pane's). */
export function resolveAddress(typed: string): string {
  // Browsers discard pasted line breaks in an omnibox; ordinary spaces remain search terms.
  const t = typed.replace(/[\r\n\t]/g, "").trim();
  if (!t) return SAMPLE_URL;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^about:/i.test(t)) return t;
  if (!/\s/.test(t)) {
    try {
      const url = new URL(`https://${t}`);
      const host = url.hostname;
      const local =
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host === "[::1]" ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2[0-9]|3[01])\./.test(host);
      // Ports, IPv4/IPv6, Unicode hosts, query strings and fragments are all parsed as URLs.
      if (!url.username && !url.password && (local || host.includes(".") || host.startsWith("[")))
        return `${local ? "http" : "https"}://${t}`;
    } catch {
      /* A phrase or malformed host is searched. */
    }
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(t)}`;
}
