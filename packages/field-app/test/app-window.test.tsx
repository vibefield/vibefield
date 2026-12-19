// @vitest-environment happy-dom

// IN-2 (2026-12-03) — the app's window's strip (DESIGN.md §8 "The app's window"): the shipping view over the
// catalog's own fixture frames, so the plate a person looks at and the rows below are one page. The frame is the
// contracts' (`app-window-frame.*.json` parse into it); a press is said as the contract's act; the strip's height
// and the window's ground are the tokens main projects (`APP_WINDOW`).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APP_PUBLISH,
  APP_WINDOW,
  APP_WINDOW_SHARE_STATES,
  type AppWindowAct,
  AppWindowFrame,
  PUBLIC_SHARE,
  SHARE_UNAVAILABLE_REASONS,
} from "@vibefield/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppWindow, type AppWindowDoor, AppWindowView } from "../src/frame/apps/window/AppWindow";
import {
  dayWords,
  faceWords,
  installRows,
  madeByWords,
  refusedWords,
  shareWords,
  starWords,
  versionWords,
} from "../src/frame/apps/window/app-window-words";
import {
  APP_WINDOW_FIXTURE,
  APP_WINDOW_PREVIEW_STATES,
  appWindowFixture,
} from "../src/frame/apps/window/design-system";

const here = dirname(fileURLToPath(import.meta.url));
const tokens = readFileSync(join(here, "..", "..", "design-kit", "src", "tokens.css"), "utf8");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(here, "..", "..", "contracts", "fixtures", name), "utf8"));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(
  frame: AppWindowFrame,
  acts: AppWindowAct[] = [],
  overlay?: "card" | "menu" | "versions" | null,
) {
  act(() => {
    root.render(
      createElement(AppWindowView, {
        frame,
        act: (a: AppWindowAct) => acts.push(a),
        ...(overlay !== undefined ? { overlay } : {}),
      }),
    );
  });
  return acts;
}

const press = (el: Element | null): void => {
  if (el === null) throw new Error("nothing to press");
  act(() => {
    (el as HTMLElement).click();
  });
};

describe("IN-2 — the strip", () => {
  it("draws the name, the star right after it, and ⋯; private says nothing, shared says Public", () => {
    render(APP_WINDOW_FIXTURE);
    const name = host.querySelector(".vf-appwin-name");
    expect(name?.textContent).toContain("Trip Planner");
    expect(name?.textContent).not.toContain("Public");
    const star = host.querySelector(".vf-appwin-star");
    expect(star?.getAttribute("aria-label")).toBe("Add to Favorites");
    expect(star?.getAttribute("aria-pressed")).toBe("false");
    // the star stands right after the name, in the strip's middle
    expect(name?.nextElementSibling).toBe(star);
    expect(host.querySelector(".vf-appwin-more")?.getAttribute("aria-label")).toBe("More");

    render(appWindowFixture("shared").frame);
    expect(host.querySelector(".vf-appwin-name em")?.textContent).toBe("· Public");
  });

  it("is Keep renamed: pressing the star asks to make it a favorite, and a favorite's star asks the opposite", () => {
    const acts = render(APP_WINDOW_FIXTURE);
    press(host.querySelector(".vf-appwin-star"));
    expect(acts).toEqual([{ act: "favorite", on: true }]);
    const again = render({ ...APP_WINDOW_FIXTURE, favorite: true });
    expect(host.querySelector(".vf-appwin-star")?.getAttribute("aria-label")).toBe(
      "Remove from Favorites",
    );
    press(host.querySelector(".vf-appwin-star"));
    expect(again.at(-1)).toEqual({ act: "favorite", on: false });
  });

  it("draws no star where the open did not say whether it is one", () => {
    const { favorite: _favorite, ...unsaid } = APP_WINDOW_FIXTURE;
    render(unsaid);
    expect(host.querySelector(".vf-appwin-star")).toBeNull();
  });

  it("wears an app's dealt picture, and a page's fallback squircle in the strip with its preview on the card", () => {
    render(APP_WINDOW_FIXTURE);
    expect(host.querySelector(".vf-appwin-name img")?.getAttribute("src")).toMatch(
      /^data:image\/png;base64,/,
    );
    const { frame, overlay } = appWindowFixture("page-card");
    render(frame, [], overlay ?? null);
    expect(host.querySelector(".vf-appwin-name img")).toBeNull();
    expect(host.querySelector(".vf-appwin-card__preview img")?.getAttribute("src")).toBe(
      frame.preview,
    );
  });

  it("stands on the page's colour with the ink that reads on it, and on the window's ground before that", () => {
    render(APP_WINDOW_FIXTURE);
    const before = host.querySelector(".vf-appwin") as HTMLElement;
    expect(before.dataset["band"]).toBe("ground");
    render(appWindowFixture("band").frame);
    const after = host.querySelector(".vf-appwin") as HTMLElement;
    expect(after.dataset["band"]).toBe("page");
    expect(after.dataset["ink"]).toBe("light");
    expect(after.style.getPropertyValue("--vf-appwin-band")).toBe("#1d2b5e");
  });
});

describe("IN-2 — the card, ⋯ and the ask", () => {
  it("opens the card from the name and says so to the host, and a press outside closes it", () => {
    const acts = render(APP_WINDOW_FIXTURE);
    press(host.querySelector(".vf-appwin-name"));
    expect(host.querySelector(".vf-appwin-card")).not.toBeNull();
    expect(acts).toEqual([{ act: "overlay", open: true }]);
    expect(host.querySelector(".vf-appwin-card__who span")?.textContent).toBe(
      "Made by Claude Code · Mac mini",
    );
    press(host.querySelector(".vf-appwin-dismiss"));
    expect(host.querySelector(".vf-appwin-card")).toBeNull();
    expect(acts.at(-1)).toEqual({ act: "overlay", open: false });
  });

  it("says Share is not on this Mac yet, its button held, while the share door does not answer", () => {
    render({ ...APP_WINDOW_FIXTURE, share: { state: "unready" } }, [], "card");
    const go = host.querySelector(".vf-appwin-card__go") as HTMLButtonElement | null;
    expect(go?.textContent).toContain("Share");
    expect(go?.disabled).toBe(true);
    expect(host.querySelector(".vf-appwin-card__need")?.textContent).toContain("isn’t on this Mac");
  });

  it("shares with one press that asks nothing more, and offers Tailscale's page only when the share names one", () => {
    const acts = render(APP_WINDOW_FIXTURE, [], "card");
    press(host.querySelector(".vf-appwin-card__go"));
    expect(acts).toEqual([{ act: "share" }]);
    const approval = appWindowFixture("share-approval");
    const asked = render(approval.frame, [], "card");
    expect(host.querySelector(".vf-appwin-card__need b")?.textContent).toBe(
      "Allow sharing from Mac mini",
    );
    press(host.querySelector(".vf-appwin-card__go"));
    expect(asked).toEqual([{ act: "share-allow" }]);
    render({ ...APP_WINDOW_FIXTURE, share: { state: "needs-approval" } }, [], "card");
    expect(host.querySelector(".vf-appwin-card__go")).toBeNull();
  });

  it("retries a pending Stop without asking for a link and only renews an inactive link on Share again", () => {
    const pending = render(
      {
        ...APP_WINDOW_FIXTURE,
        share: { state: "unavailable", reason: PUBLIC_SHARE.REASON_STOP_PENDING },
      },
      [],
      "card",
    );
    expect(host.querySelector(".vf-appwin-card__go")?.textContent).toContain("Retry stop sharing");
    press(host.querySelector(".vf-appwin-card__go"));
    expect(pending).toEqual([{ act: "share-stop" }]);
    const inactive = render(
      {
        ...APP_WINDOW_FIXTURE,
        share: { state: "unavailable", reason: PUBLIC_SHARE.REASON_INACTIVE_LINK },
      },
      [],
      "card",
    );
    expect(host.querySelector(".vf-appwin-card__need")?.textContent).toContain("new link");
    expect(host.querySelector(".vf-appwin-card__go")?.textContent).toContain("Share again");
    expect(inactive).toEqual([]);
    press(host.querySelector(".vf-appwin-card__go"));
    expect(inactive).toEqual([{ act: "share" }]);
  });

  it("shows the QR code first once shared, with the link, Copy, Send… and Stop sharing", () => {
    const acts = render(appWindowFixture("shared").frame, [], "card");
    const share = host.querySelector(".vf-appwin-card__share");
    expect(share?.firstElementChild?.className).toBe("vf-appwin-card__qr");
    expect(host.querySelector(".vf-appwin-card__url span")?.textContent).toBe(
      "https://mac-mini.tail-sample.ts.net/s/k7pq2xzabcdefghijklmnopqrs/",
    );
    expect(host.querySelector(".vf-appwin-card__need b")?.textContent).toBe("Shared");
    press(host.querySelector(".vf-appwin-card__url button"));
    const [send, stop] = host.querySelectorAll(".vf-appwin-card__acts button");
    press(send ?? null);
    press(stop ?? null);
    expect(acts).toEqual([{ act: "copy-link" }, { act: "send" }, { act: "share-stop" }]);
  });

  it("holds Reload, Versions… (a published app's), Open in Browser and Install as App…", () => {
    const acts = render(APP_WINDOW_FIXTURE, [], "menu");
    const rows = [...host.querySelectorAll(".vf-appwin-menu button")] as HTMLButtonElement[];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Reload⌘R",
      "Versions…",
      "Open in Browser",
      "Install as App…",
    ]);
    expect(rows.map((row) => row.disabled)).toEqual([false, false, false, false]);
    press(rows[0] ?? null);
    press(rows[2] ?? null);
    press(rows[3] ?? null);
    expect(acts).toEqual([{ act: "reload" }, { act: "browser" }, { act: "install" }]);
  });

  it("has no Versions… for a page, and no Install row where installing is not offered", () => {
    render(
      {
        ...APP_WINDOW_FIXTURE,
        kind: "page",
        versions: false,
        install: { state: "unavailable", reason: "platform" },
      },
      [],
      "menu",
    );
    const rows = [...host.querySelectorAll(".vf-appwin-menu button")].map((row) => row.textContent);
    expect(rows).toEqual(["Reload⌘R", "Open in Browser"]);
  });

  // AP-7b (2026-12-04): a page is never installed as an app, so its ⋯ never offers it, whatever its state says
  it("has no Install row for a page, ever", () => {
    for (const install of [
      { state: "unavailable", reason: "page" },
      { state: "available" },
      { state: "installed", name: "Trip Planner" },
    ] as const) {
      render({ ...APP_WINDOW_FIXTURE, kind: "page", versions: false, install }, [], "menu");
      const rows = [...host.querySelectorAll(".vf-appwin-menu button")].map(
        (row) => row.textContent,
      );
      expect(rows, install.state).toEqual(["Reload⌘R", "Open in Browser"]);
    }
    expect(installRows({ state: "available" }, "page")).toEqual([]);
    expect(installRows({ state: "available" }, "app")).toEqual([
      { label: "Install as App…", act: "install" },
    ]);
  });

  it("says an installed app's state, with Remove, and holds the row while it runs", () => {
    const acts = render(appWindowFixture("menu-installed").frame, [], "menu");
    const rows = [...host.querySelectorAll(".vf-appwin-menu button")] as HTMLButtonElement[];
    expect(rows.slice(-2).map((row) => [row.textContent, row.disabled])).toEqual([
      ["Installed", true],
      ["Remove", false],
    ]);
    press(rows.at(-1) ?? null);
    expect(acts).toEqual([{ act: "remove" }]);
    expect(installRows({ state: "installing" }, "app")).toEqual([{ label: "Installing…" }]);
    expect(installRows({ state: "removing" }, "app")).toEqual([{ label: "Removing…" }]);
  });

  it("opens the versions' sheet from ⋯, marks the one on show, shows another, and removes one at a second press", () => {
    const acts = render(APP_WINDOW_FIXTURE, []);
    press(host.querySelector(".vf-appwin-more"));
    const versions = [...host.querySelectorAll(".vf-appwin-menu button")].find(
      (row) => row.textContent === "Versions…",
    );
    press(versions ?? null);
    expect(acts).toEqual([{ act: "overlay", open: true }, { act: "versions" }]);
    expect(host.querySelector(".vf-appwin-versions")?.textContent).toContain(
      "Reading its versions…",
    );
    const said = render(appWindowFixture("versions").frame, [], "versions");
    const rows = [...host.querySelectorAll(".vf-appwin-versions__rows li")];
    expect(rows.map((row) => row.querySelector("b")?.textContent)).toEqual([
      "Version 3",
      "Version 2",
      "Version 1",
    ]);
    expect(rows[0]?.querySelector(".vf-appwin-versions__on")?.textContent).toBe("On show");
    const [show, remove] = rows[1]?.querySelectorAll("button") ?? [];
    press(show ?? null);
    press(remove ?? null);
    expect(remove?.textContent).toBe("Confirm remove");
    press(remove ?? null);
    expect(said).toEqual([
      { act: "version-show", version: 2 },
      { act: "version-drop", version: 2 },
    ]);
    expect(
      versionWords({ version: 2, publishedAt: Date.UTC(2026, 11, 2, 12), by: "person" }),
    ).toEqual({
      name: "Version 2",
      line: "Dec 2, 2026 · by you",
    });
  });

  it("says at the sheet's foot how many versions an app keeps, and nothing of space", () => {
    // while the list is read there is no foot
    render(APP_WINDOW_FIXTURE, [], "versions");
    expect(host.querySelector(".vf-appwin-versions")?.textContent).toContain(
      "Reading its versions…",
    );
    expect(host.querySelector(".vf-appwin-versions__foot")).toBeNull();
    render(appWindowFixture("versions").frame, [], "versions");
    const foot = host.querySelector(".vf-appwin-versions > :last-child");
    expect(foot?.className).toBe("vf-appwin-versions__foot");
    expect(foot?.textContent).toBe(
      `VibeField keeps the newest ${APP_PUBLISH.VERSIONS_KEPT} versions.`,
    );
    expect(foot?.textContent).toBe("VibeField keeps the newest 20 versions.");
    // a size is Settings → Storage's alone: the sheet prints none
    expect(host.querySelector(".vf-appwin-versions")?.textContent).not.toMatch(
      /\d\s?(?:bytes|kB|KB|MB|GB)\b/,
    );
  });

  it("asks before a link leaves the app, and says the answer", () => {
    const acts = render(appWindowFixture("ask").frame);
    expect(host.querySelector(".vf-appwin-ask b")?.textContent).toBe(
      "Open example.com in your browser?",
    );
    const [cancel, go] = host.querySelectorAll(".vf-appwin-ask button");
    press(cancel ?? null);
    press(go ?? null);
    expect(acts).toEqual([
      { act: "ask", open: false },
      { act: "ask", open: true },
    ]);
  });
});

describe("IN-2 — the faces and the words", () => {
  it("says where the app is while its page is not shown, with Try Again where it can help", () => {
    const acts = render(appWindowFixture("unreachable").frame);
    expect(host.querySelector(".vf-appwin-face__title")?.textContent).toBe("Can’t reach Mac mini");
    press(host.querySelector(".vf-appwin-face button"));
    expect(acts).toEqual([{ act: "retry" }]);
    render(appWindowFixture("opening").frame);
    expect(host.querySelector(".vf-appwin-face__title")?.textContent).toBe("Opening on Mac mini…");
    expect(host.querySelector(".vf-appwin-face button")).toBeNull();
  });

  it("words every share state and every reason as §9 Share's words say, and says no Keep anywhere", () => {
    for (const state of APP_WINDOW_SHARE_STATES) {
      const words = shareWords({ state }, "Trip Planner", "Mac mini");
      expect(Object.values(words).length, state).toBeGreaterThan(0);
      expect(JSON.stringify(words)).not.toMatch(/\bKeep\b|proxy|artifact|funnel|shim|partition/i);
    }
    for (const reason of SHARE_UNAVAILABLE_REASONS) {
      const words = shareWords({ state: "unavailable", reason }, "Trip Planner", "Mac mini");
      expect(words.line ?? words.head, reason).toBeTruthy();
    }
    expect(
      shareWords({ state: "unavailable", reason: "no-mesh" }, "Trip Planner", "Mac mini").line,
    ).toBe("Mac mini isn’t connected right now. Trip Planner shares as soon as it is.");
    expect(
      shareWords(
        { state: "unavailable", reason: "control", text: "Funnel is off." },
        "A",
        "Mac mini",
      ),
    ).toEqual({
      head: "Tailscale can’t turn on sharing for Mac mini right now.",
      line: "Funnel is off.",
    });
    expect(shareWords({ state: "opening" }, "A", "Mac mini").head).toBe("Opening the link…");
    for (const refused of [
      "favorite",
      "share",
      "install",
      "remove",
      "open",
      "versions",
      "version",
    ] as const)
      expect(refusedWords({ refused, title: "Trip Planner", favorite: false })).toBeTruthy();
    expect(
      refusedWords({ refused: "install", installRefusal: "name-taken", title: "Trip Planner" }),
    ).toBe(
      "Couldn't install Trip Planner. Something in the VibeField Apps folder already has its name.",
    );
    expect(starWords(false)).toBe("Add to Favorites");
    expect(madeByWords({ desktop: "Mac mini" })).toBe("On Mac mini");
    expect(dayWords(Date.UTC(2026, 11, 1, 12))).toBe("Dec 1, 2026");
    expect(faceWords({ page: "offline", desktop: "Mac mini" }).retry).toBe(true);
  });

  it("draws every catalog state without throwing", () => {
    for (const state of APP_WINDOW_PREVIEW_STATES) {
      const { frame, overlay } = appWindowFixture(state);
      render(AppWindowFrame.parse(frame), [], overlay ?? null);
      expect(host.querySelector(".vf-appwin"), state).not.toBeNull();
    }
  });
});

describe("IN-2 — the door, the contract and the tokens", () => {
  it("draws what the door says, and parses the contracts' frame fixtures", () => {
    let listener: ((frame: AppWindowFrame) => void) | null = null;
    const said: AppWindowAct[] = [];
    const door: AppWindowDoor = {
      subscribe: (next) => {
        listener = next;
        return () => {
          listener = null;
        };
      },
      act: (a) => said.push(a),
    };
    act(() => root.render(createElement(AppWindow, { door })));
    expect(host.querySelector(".vf-appwin")).toBeNull();
    for (const name of [
      "app-window-frame.valid.json",
      "app-window-frame.shared.json",
      "app-window-frame.unreachable.json",
    ]) {
      const frame = AppWindowFrame.parse(fixture(name));
      act(() => listener?.(frame));
      expect(host.querySelector(".vf-appwin-name b")?.textContent, name).toBe(frame.title);
    }
  });

  it("keeps the strip's height and the window's ground equal to what main projects (APP_WINDOW)", () => {
    expect(tokens).toContain(`--vf-appwin-strip-h: ${APP_WINDOW.STRIP_HEIGHT}px;`);
    const root = tokens.slice(0, tokens.indexOf(".dark {"));
    const dark = tokens.slice(tokens.indexOf(".dark {"));
    expect(root).toContain(`--vf-appwin-ground: ${APP_WINDOW.GROUND_LIGHT};`);
    expect(dark).toContain(`--vf-appwin-ground: ${APP_WINDOW.GROUND_DARK};`);
  });
});
