import {
  APP_INSTALL_WORDS,
  APP_PUBLISH,
  type AppInstallState,
  type AppVersion,
  type AppWindowFrame,
  type AppWindowShare,
  appInstallRefusalWords,
  PUBLIC_SHARE,
} from "@vibefield/contracts";

// IN-2 (2026-12-03) — the app's window's words (DESIGN.md §9 "The app's window"). One place, so the strip, its card,
// its menu and its faces say the same thing the catalog shows. Favorites is Keep renamed (AW-D7 (a)): no word here
// says Keep. IN-2 wiring (2026-12-04): Share says §9 "Share's words" (one per `SHARE_STATES` value and
// `PUBLIC_SHARE.REASON_*`), Install as App says contracts' `APP_INSTALL_WORDS` and `appInstallRefusalWords` (§9
// "Install as App"), and the versions' sheet says §9 "The app's window"'s Versions line.

/** The star's name for itself, said aloud and on its tooltip. */
export function starWords(on: boolean): string {
  return on ? "Remove from Favorites" : "Add to Favorites";
}

/** The card's second line: who made it, and on which desktop it runs. */
export function madeByWords(frame: Pick<AppWindowFrame, "maker" | "desktop">): string {
  return frame.maker === undefined
    ? `On ${frame.desktop}`
    : `Made by ${frame.maker} · ${frame.desktop}`;
}

/** A day as the Mac writes a date ("Dec 1, 2026"). */
export function dayWords(day: number | undefined): string | undefined {
  if (day === undefined) return undefined;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(day));
}

/** The face over the page while it is not shown: its heading and its line. */
export function faceWords(frame: Pick<AppWindowFrame, "page" | "desktop">): {
  title: string;
  line?: string;
  retry: boolean;
} {
  switch (frame.page) {
    case "opening":
      return { title: `Opening on ${frame.desktop}…`, retry: false };
    case "unreachable":
      return { title: `Can’t reach ${frame.desktop}`, line: "It isn’t answering.", retry: true };
    case "offline":
      return {
        title: `Can’t reach ${frame.desktop}`,
        line: "This Mac isn’t connected to your devices right now.",
        retry: true,
      };
    default:
      return { title: "", retry: false };
  }
}

/** Share's words on the card, by its state (DESIGN.md §9 "Share's words", each from its contract value):
 *  - head: the state's own heading; line: what it means; go: the act that starts a share (Share);
 *  - retryStop: the action repeats a failed Stop instead of requesting a new link;
 *  - allow: Tailscale's page for allowing this Mac to share, present only when the share names one;
 *  - wait: a share on its way (a spinner beside it). */
export function shareWords(
  share: AppWindowShare,
  app: string,
  desktop: string,
): {
  head?: string;
  line?: string;
  go?: string;
  allow?: string;
  wait?: boolean;
  retryStop?: boolean;
} {
  switch (share.state) {
    case "unready":
      return { go: "Share", line: "Sharing isn’t on this Mac yet." };
    case "off":
      return { go: "Share", line: "Anyone with the link can open it, from any phone or computer." };
    case "opening":
      return {
        head: "Opening the link…",
        line: "The first visit can take about a minute while the link reaches the internet.",
        wait: true,
      };
    case "on":
      return {
        head: "Shared",
        line: `Anyone with this link can open ${app}. They see the app, never your data.`,
      };
    case "stopped":
      return { head: "Stopped", line: `This link no longer opens ${app}.`, go: "Share" };
    case "needs-https":
      return {
        head: "Turn on HTTPS for Tailscale",
        line: `Tailscale needs HTTPS turned on before a link can open outside your devices. ${app} shares as soon as it is.`,
      };
    case "needs-approval":
      return {
        head: `Allow sharing from ${desktop}`,
        line: `Tailscale asks you once to let ${desktop} share links.`,
        ...(share.enableUrl !== undefined ? { allow: "Allow in Tailscale" } : {}),
      };
    case "asleep":
      return { line: `${desktop} is asleep. The link opens ${app} again when it wakes.` };
    default:
      return unavailableWords(share, app, desktop);
  }
}

/** Why a share cannot open now, by its reason (`PUBLIC_SHARE.REASON_*`); a reason this build does not know reads as
 * the one that says try again. */
function unavailableWords(
  share: AppWindowShare,
  app: string,
  desktop: string,
): { head?: string; line?: string; go?: string; retryStop?: boolean } {
  switch (share.reason) {
    case PUBLIC_SHARE.REASON_INACTIVE_LINK:
      return {
        head: "This link is inactive",
        line: "Share again to create a new link. Anyone with the new link can open it.",
        go: "Share again",
      };
    case PUBLIC_SHARE.REASON_STOP_PENDING:
      return {
        head: "Stop sharing needs confirmation",
        line: "Retry to finish removing this link.",
        go: "Retry stop sharing",
        retryStop: true,
      };
    case PUBLIC_SHARE.REASON_NOT_LINKED:
      return { line: `Sign in to Tailscale on ${desktop} to share.` };
    case PUBLIC_SHARE.REASON_NO_MESH:
      return { line: `${desktop} isn’t connected right now. ${app} shares as soon as it is.` };
    case PUBLIC_SHARE.REASON_NOT_SUPPORTED:
      return {
        line: `This version of VibeField on ${desktop} can’t share links. Update VibeField.`,
      };
    case PUBLIC_SHARE.REASON_CONTROL:
      return {
        head: `Tailscale can’t turn on sharing for ${desktop} right now.`,
        ...(share.text !== undefined ? { line: share.text } : {}),
      };
    case PUBLIC_SHARE.REASON_NO_FILE:
      return {
        line: `${desktop} doesn’t keep a copy of this page yet. Open it there once, then share.`,
      };
    default:
      return { line: "The link didn’t open. Try again.", go: "Share" };
  }
}

/** ⋯'s rows. Install as App's are contracts' (`APP_INSTALL_WORDS`, §9 "Install as App"). */
export const MENU_WORDS = {
  reload: "Reload",
  versions: "Versions…",
  browser: "Open in Browser",
  install: "Install as App…",
  installing: APP_INSTALL_WORDS.installing,
  removing: APP_INSTALL_WORDS.removing,
  installed: "Installed",
  remove: "Remove",
} as const;

/** ⋯'s Install as App rows, by the installer's state: none when it is not offered on this system or in this build, and
 * none for a page, whatever its state says (AP-7b, 2026-12-04: a page is never installed as an app). */
export function installRows(
  install: AppInstallState,
  kind: "app" | "page",
): { label: string; act?: "install" | "remove" }[] {
  if (kind === "page") return [];
  switch (install.state) {
    case "available":
      return [{ label: MENU_WORDS.install, act: "install" }];
    case "installing":
      return [{ label: MENU_WORDS.installing }];
    case "removing":
      return [{ label: MENU_WORDS.removing }];
    case "installed":
      return [{ label: MENU_WORDS.installed }, { label: MENU_WORDS.remove, act: "remove" }];
    case "unavailable":
      return [];
  }
}

/** The versions' sheet (§9 "The app's window", Versions). */
export const VERSION_WORDS = {
  title: "Versions",
  reading: "Reading its versions…",
  onShow: "On show",
  show: "Show",
  remove: "Remove",
  confirmRemove: "Confirm remove",
  showing: "Showing…",
  removing: "Removing…",
  /** the sheet's foot (2026-12-19): how many versions an app keeps, and nothing of space */
  kept: `VibeField keeps the newest ${APP_PUBLISH.VERSIONS_KEPT} versions.`,
} as const;

/** One version's two lines: its number, and when and by whom it was published. */
export function versionWords(row: Pick<AppVersion, "version" | "publishedAt" | "by">): {
  name: string;
  line: string;
} {
  return {
    name: `Version ${row.version}`,
    line: `${dayWords(row.publishedAt) ?? ""} · ${row.by === "agent" ? "by an agent" : "by you"}`,
  };
}

/** The link-out ask. */
export function askWords(host: string, title: string): { head: string; line: string } {
  return {
    head: `Open ${host} in your browser?`,
    line: `${title} is opening a page outside VibeField.`,
  };
}

/** One line for an act that did not go through. Install as App's say why, in its own words. */
export function refusedWords(
  frame: Pick<AppWindowFrame, "refused" | "title" | "favorite" | "installRefusal">,
): string | undefined {
  switch (frame.refused) {
    case "favorite":
      return frame.favorite === true
        ? `Couldn’t remove ${frame.title} from Favorites.`
        : `Couldn’t add ${frame.title} to Favorites.`;
    case "share":
      return `Couldn’t share ${frame.title}.`;
    case "install":
    case "remove":
      return (
        appInstallRefusalWords(frame.installRefusal ?? "failed", frame.title, frame.refused) ??
        undefined
      );
    case "open":
      return "Couldn’t open it in your browser.";
    case "versions":
      return `Couldn’t read the versions of ${frame.title}.`;
    case "version":
      return "That version didn’t change. Try again.";
    default:
      return undefined;
  }
}
