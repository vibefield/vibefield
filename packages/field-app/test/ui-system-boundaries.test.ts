// @vitest-environment node

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = (relativePath: string): string =>
  readFileSync(join(PACKAGE_ROOT, "src", relativePath), "utf8");

/** Every catalog page module: the shell plus each section, discovered so a new
 * section is covered by these boundaries the moment it exists. */
const catalogPageSources = (): string => {
  const sections = readdirSync(join(PACKAGE_ROOT, "src", "design-system", "sections"))
    .filter((name) => name.endsWith(".tsx"))
    .sort()
    .map((name) => source(`design-system/sections/${name}`));
  return [source("design-system/DesignSystemPage.tsx"), ...sections].join("\n");
};

/** UA-7's spelling of a colour literal: a hex, or a colour function. */
const COLOUR_LITERAL = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(/i;

/** The Setup Assistant's own modules and stylesheet (item 136), discovered so a new pane is covered the moment it
 * exists: every .tsx and .css under boot/onboarding, as paths relative to it. */
const ONBOARDING_ROOT = join(PACKAGE_ROOT, "src", "boot", "onboarding");
const onboardingFiles = (): string[] =>
  (readdirSync(ONBOARDING_ROOT, { recursive: true }) as string[])
    .filter((file) => /\.(?:tsx|css)$/.test(file))
    .sort();

/** The repo's plugins (`plugins/*`), whose own styles a row below holds to the kit's tokens (item 564). */
const REPO_ROOT = join(PACKAGE_ROOT, "..", "..");
/** Every source file of every plugin, as `<plugin>/src/<path>`, discovered so a new plugin or a new file is covered the
 * moment it exists. A folder with no package.json is a retired plugin's leftover, not a package (as glyphs.test.tsx). */
const pluginSourceFiles = (): string[] =>
  readdirSync(join(REPO_ROOT, "plugins"))
    .filter((plugin) => existsSync(join(REPO_ROOT, "plugins", plugin, "package.json")))
    .flatMap((plugin) =>
      (readdirSync(join(REPO_ROOT, "plugins", plugin, "src"), { recursive: true }) as string[])
        .filter((file) => /\.(?:tsx?|css)$/.test(file))
        .map((file) => `${plugin}/src/${file.split("\\").join("/")}`),
    )
    .sort();

/** A token's value in one theme's block of tokens.css (`:root` or `.dark`), as written. */
const tokenValue = (tokens: string, theme: ":root" | ".dark", name: string): string => {
  const start = tokens.indexOf(`\n${theme} {`);
  const block = tokens.slice(start, tokens.indexOf("\n}", start));
  const value = new RegExp(`\\s${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();
  if (start < 0 || value === undefined) throw new Error(`${name} has no value in ${theme}`);
  return value;
};

/** An sRGB colour as tokens.css spells one: `#rgb`, `#rrggbb`, or `rgb(r g b / a%)`. */
const parseColour = (value: string): { rgb: [number, number, number]; alpha: number } => {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value)?.[1];
  if (hex !== undefined) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
    return {
      rgb: [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as [
        number,
        number,
        number,
      ],
      alpha: 1,
    };
  }
  const fn = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)%)?\s*\)$/.exec(value);
  if (fn === null) throw new Error(`not a colour this row reads: ${value}`);
  return {
    rgb: [Number(fn[1]), Number(fn[2]), Number(fn[3])],
    alpha: fn[4] === undefined ? 1 : Number(fn[4]) / 100,
  };
};

/** WCAG 2's contrast of an ink, composited at its alpha, over an opaque ground. */
const contrastOver = (ink: string, ground: string): number => {
  const over = parseColour(ground);
  const word = parseColour(ink);
  const mix = (a: number, b: number): number => a * word.alpha + b * (1 - word.alpha);
  const shown: [number, number, number] = [
    mix(word.rgb[0], over.rgb[0]),
    mix(word.rgb[1], over.rgb[1]),
    mix(word.rgb[2], over.rgb[2]),
  ];
  const linear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ([r, g, b]: readonly [number, number, number]): number =>
    0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const [a, b] = [luminance(shown), luminance(over.rgb)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

/** HR-V5 (S19.3): what Chat's thread's one module may import of `@vibefield/rosetta-room`. */
const THREAD_CHUNK_IMPORTS: ReadonlySet<string> = new Set([
  "@vibefield/rosetta-room/conversation",
  "@vibefield/rosetta-room/styles/conversation.css",
]);

describe("UI system ownership boundaries", () => {
  it("keeps the app and catalog stylesheets as manifests", () => {
    const appManifest = source("styles.css");
    expect(appManifest).toContain('@import "./styles/base.css";');
    expect(appManifest).toContain('@import "./styles/utilities.css";');
    expect(appManifest).toContain('@import "./panels/settings.css";');
    expect(appManifest).toContain('@import "./godview/godview.css";');
    expect(appManifest).toContain('@import "./godview/deck-zoom.css";');
    // AR-5: the monitor's views ship in the puppeteer views package, and their
    // stylesheet enters through the manifest like any other — one row, the
    // package's own bundle, never a copy of its rules.
    expect(appManifest).toContain('@import "@vibefield/puppeteer-views/styles/views.css";');
    // GT-6: the deck's pane frame (record §07) ships in the same package since
    // PU-14 and enters the same way — and AFTER godview.css, so the record's
    // pane rules outrank anything a host still says about a pane.
    expect(appManifest).toContain('@import "@vibefield/puppeteer-views/styles/deck-frame.css";');
    expect(appManifest.indexOf("deck-frame.css")).toBeGreaterThan(
      appManifest.indexOf("godview.css"),
    );
    // AR-8c: History is rosetta's room, and its sheet rides the ROOM'S chunk,
    // never this manifest (2026-10-04): the first paint does not carry it. It
    // enters with the room — one row, the package's own bundle, never a copy of
    // its rules — and lands after the kit's tokens, whose --vf-* names it reads
    // (its README's one ordering rule), by load order: the manifest is the
    // entry's sheet, the room's chunk comes later. The chunk itself is held by
    // the row below and by `pnpm bundle:assert`.
    expect(appManifest).not.toMatch(/@import\s+"@vibefield\/rosetta-room/);
    expect(source("history/HistoryRoomView.tsx")).toContain(
      'import "@vibefield/rosetta-room/styles/room.css";',
    );

    const catalogManifest = source("design-system/design-system.css");
    expect(catalogManifest).toContain('@import "./styles/catalog-shell.css";');
    expect(catalogManifest).toContain('@import "./styles/foundations.css";');
    expect(catalogManifest).toContain('@import "./styles/scenes.css";');
    expect(catalogManifest).toContain('@import "./styles/sparks.css";');
    expect(catalogManifest).toContain('@import "./styles/tweaks.css";');
  });

  it("keeps Settings behind its chunk's one dynamic import — nothing in the product imports the panel statically (Q20, 2026-10-28)", () => {
    // Settings on demand: `panels/settings-chunk.tsx` reaches `SettingsPanel` by
    // ONE dynamic import, and `pnpm bundle:assert` holds the build. An import or a
    // re-export of it anywhere in the product, the panels barrel above all, puts it
    // back in the window's first load. `import type` is erased and costs nothing.
    // The catalog mounts `SettingsDialog`, never the panel, and is its own build.
    const offenders: string[] = [];
    const walk = (relativeDir: string): void => {
      for (const entry of readdirSync(join(PACKAGE_ROOT, "src", relativeDir), {
        withFileTypes: true,
      })) {
        const relativePath = relativeDir === "" ? entry.name : `${relativeDir}/${entry.name}`;
        if (entry.isDirectory()) {
          if (relativePath !== "design-system") walk(relativePath);
        } else if (
          /\.tsx?$/.test(entry.name) &&
          /^(?:import|export)\s+(?!type\s)[^;]*?from\s+"[^"]*\/SettingsPanel"/m.test(
            source(relativePath),
          )
        ) {
          offenders.push(`${relativePath}: reaches the Settings panel statically`);
        }
      }
    };
    walk("");
    expect(offenders).toEqual([]);
    expect(source("panels/settings-chunk.tsx")).toContain('import("./SettingsPanel")');
    expect(source("field/ChromeLayer.tsx")).toMatch(/<SettingsPanelMount\s/u);
  });

  it("keeps History's room behind its chunk's one dynamic import — nothing in the product imports it statically (2026-10-04)", () => {
    // The room's chunk (`history/room-chunk.tsx`) reaches `HistoryRoomView` —
    // and through it everything under `@vibefield/rosetta-room`, its sheet included — by
    // ONE dynamic import. A static import anywhere in the product pulls the
    // room back onto the canvas's chunk (or the first paint); `import type` is
    // erased and costs nothing, while `import { type X }` is NOT (under
    // verbatimModuleSyntax it stays a bare import of the module). The catalog
    // mounts the view directly — it is its own build.
    // HG-2 (HG-D2, 2026-11-08): History's sample IS the room, so the modules
    // that draw it are the chunk's too — the glass layer, the sample and the
    // sample's data. They may import the package because nothing outside the
    // chunk imports THEM statically: they ride the view's one dynamic import.
    const chunk = new Set([
      "history/HistoryRoomView.tsx",
      "history/HistoryGlass.tsx",
      "history/HistorySample.tsx",
      "history/history-sample.ts",
    ]);
    // HR-V5 (S19.3, 2026-11-27): the second chunk set, Chat's thread. Its one module may import the shared
    // conversation view's entry and its sheet, and nothing else of the package (its own test, below).
    const threadChunk = new Set(["chat/ThreadConversation.tsx"]);
    const offenders: string[] = [];
    const walk = (relativeDir: string): void => {
      for (const entry of readdirSync(join(PACKAGE_ROOT, "src", relativeDir), {
        withFileTypes: true,
      })) {
        const relativePath = relativeDir === "" ? entry.name : `${relativeDir}/${entry.name}`;
        if (entry.isDirectory()) {
          if (relativePath !== "design-system") walk(relativePath);
        } else if (/\.tsx?$/.test(entry.name) && !chunk.has(relativePath)) {
          const text = source(relativePath);
          if (
            /^import\s+(?!type\s)[^;]*?from\s+"[^"]*\/(?:HistoryRoomView|HistoryGlass|HistorySample|history-sample)"/m.test(
              text,
            )
          ) {
            offenders.push(`${relativePath}: imports the room's chunk statically`);
          }
          const reached = [
            ...text.matchAll(
              /^import\s+(?!type\s)[^;]*?from\s+"(@vibefield\/rosetta-room(?:\/[^"]*)?)"/gm,
            ),
            ...text.matchAll(/^import\s+"(@vibefield\/rosetta-room[^"]*)"/gm),
          ].map((found) => found[1]);
          const allowed = threadChunk.has(relativePath) ? THREAD_CHUNK_IMPORTS : new Set<string>();
          if (reached.some((specifier) => specifier === undefined || !allowed.has(specifier))) {
            offenders.push(`${relativePath}: imports @vibefield/rosetta-room's code or sheet`);
          }
        }
      }
    };
    walk("");
    expect(offenders).toEqual([]);
    expect(source("history/room-chunk.tsx")).toContain('import("./HistoryRoomView")');
    expect(source("history/HistoryView.tsx")).toMatch(/<HistoryRoomMount\s/u);
    // the chunk's own chain: the view → the layer → the sample → its data (the package's demo)
    expect(source("history/HistoryRoomView.tsx")).toMatch(
      /^import \{[^}]*\} from "\.\/HistoryGlass";$/mu,
    );
    expect(source("history/HistoryGlass.tsx")).toMatch(
      /^import \{ HistorySample \} from "\.\/HistorySample";$/mu,
    );
    expect(source("history/HistorySample.tsx")).toMatch(
      /^import \{[^}]*\} from "\.\/history-sample";$/mu,
    );
    expect(source("history/history-sample.ts")).toContain(
      'from "@vibefield/rosetta-room/fixtures"',
    );
  });

  it("keeps Chat's thread behind its chunk's one dynamic import — the shared view's entry and sheet, and nothing else of the package (HR-V5, S19.3)", () => {
    // The thread's chunk (`chat/thread-chunk.tsx`) reaches `ThreadConversation` by ONE dynamic import; that module is
    // the product's only importer of `@vibefield/rosetta-room/conversation` and its sheet. A static import of it
    // anywhere pulls the view onto the window's first load; `import type` is erased and costs nothing.
    const offenders: string[] = [];
    const walk = (relativeDir: string): void => {
      for (const entry of readdirSync(join(PACKAGE_ROOT, "src", relativeDir), {
        withFileTypes: true,
      })) {
        const relativePath = relativeDir === "" ? entry.name : `${relativeDir}/${entry.name}`;
        if (entry.isDirectory()) {
          if (relativePath !== "design-system") walk(relativePath);
        } else if (/\.tsx?$/.test(entry.name) && relativePath !== "chat/ThreadConversation.tsx") {
          if (
            /^(?:import|export)\s+(?!type\s)[^;]*?from\s+"[^"]*\/ThreadConversation"/m.test(
              source(relativePath),
            )
          ) {
            offenders.push(`${relativePath}: reaches Chat's thread statically`);
          }
        }
      }
    };
    walk("");
    expect(offenders).toEqual([]);
    const thread = source("chat/ThreadConversation.tsx");
    expect(thread).toContain('from "@vibefield/rosetta-room/conversation";');
    expect(thread).toContain('import "@vibefield/rosetta-room/styles/conversation.css";');
    expect(source("chat/thread-chunk.tsx")).toContain('import("./ThreadConversation")');
    expect(source("chat/spark-thread.tsx")).toMatch(/<ThreadConversationMount\s/u);
    expect(source("field/ChromeLayer.tsx")).toContain("prefetchThreadWhenIdle()");
  });

  it("does not let catalog CSS own production component selectors", () => {
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/sparks.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");

    expect(catalogCss).not.toMatch(
      /^\.vf-(?:artifact|godview\b|widget-tray\b|command-palette\b|palette-|settings-dialog\b|loading-veil\b|terminal-picker\b|deck-zoom\b|me\b|me-|face\b|face-|face-picker|settings-account|edge-tray\b|views\b|views-|cover\b|cover-|history\b|history-|line\b|line-|at-|head\b|head-|menu\b|menu-|ah-|tr-|bar\b|bar-|status-line|stories\b|stories-|story\b|story-|card\b|card-|cards\b|cards-)/m,
    );
    // HN-8 (PL-D2): the package circle's plates stage it, and never restyle it
    expect(catalogCss).not.toMatch(/^\.vf-package-/m);
    // MA-4a (the lead's C18): From your agents' plates stage the shipping group at the shelf's
    // width, and never restyle a made tile; its rules are made-apps.css's
    expect(catalogCss).not.toMatch(/^\.vf-apps(?:\b|-)/m);
    // A3 (2026-12-03): the islands' plates stage the shipping shelf, and never restyle an island,
    // a card's sticker or an icon; their rules are apps-shelf.css's
    expect(catalogCss).not.toMatch(/^\.vf-shelf(?:\b|-)/m);
    // item 550 (2026-11-18): the at-work plates lay the lit mat; the mark's rules are at-work.css's
    expect(catalogCss).not.toMatch(/^\.vf-atwork(?:\b|-|_)/m);
    // SA-2 (2026-12-24): a spark's star that takes a press is mounted, never restyled: its rules are spark-star.css's
    expect(catalogCss).not.toMatch(/^\.vf-spark-star(?:\b|-)/m);
    // SA-6 (2026-12-24): the sparks' row's plates are a view's ground; the row's rules are sparks-row.css's
    expect(catalogCss).not.toMatch(/^\.vf-sparks(?:\b|-)/m);
    // SP-1b: Chat's plate is a box on the frame's ground; the panel's rules are the product's
    expect(catalogCss).not.toMatch(/^\.vf-chat(?:\b|-)/m);
    // SP-1c: the New spark sheet's plate stages it over Chat; the sheet's rules are the product's
    expect(catalogCss).not.toMatch(/^\.vf-new-spark(?:\b|-)/m);
    // CP-3: the needs-you card's plates are boxes on the canvas's ground; the card's rules are the product's
    expect(catalogCss).not.toMatch(/^\.vf-needs(?:\b|-)/m);
    // SA-14: a spark's name and its profile are boxed the same way: their rules are spark-profile.css's
    expect(catalogCss).not.toMatch(/^\.vf-spark-(?:name|profile)(?:\b|-)/m);
    // SA-7: a spark's chat over a view is boxed the same way: its rules are small-chat.css's
    expect(catalogCss).not.toMatch(/^\.vf-small-chat(?:\b|-)/m);
    // FG-6: the first run's frames box the shipping field and glass; their rules are boot.css's and
    // wizard-ui.css's, and the field's still is the field's own rule, never a copy of its picture
    expect(catalogCss).not.toMatch(/^\.vf-(?:field|splash|wizard)(?:\b|-)/m);
    expect(catalogCss).not.toContain("splash-still");
    // the vault's pause screen is boxed the same way: its rules are boot.css's and away.css's (2026-12-19)
    expect(catalogCss).not.toMatch(/^\.vf-away(?:\b|-)/m);
    // the pane header's buttons and cards, and the effort control: their rules are pane-header.css's and
    // effort-control.css's (2026-12-22)
    expect(catalogCss).not.toMatch(/^\.vf-(?:header|effort)(?:\b|-)/m);
  });

  it("stands the first run's frames on the shipping field over its still — the page a window asks with, never a copy (FG-6)", () => {
    // The catalog stands in for the page a window that can't run the field is (`?field=still`), and mounts the
    // product's own field layer and glass on it. Never the field's or the glass's classes, never its picture or a
    // stylesheet, never the field's door.
    const preview = source("design-system/OnboardingPreview.tsx");
    expect(preview).toContain('const STILL_PAGE = { search: "?field=still" } as const;');
    expect(preview).toMatch(
      /<FieldLayer mark=\{false\} page=\{STILL_PAGE\}>\s*<WizardShellView [^>]*ground="field">/u,
    );
    expect(preview).not.toMatch(/className="vf-(?:field|splash|wizard)/u);
    expect(preview).not.toContain("splash-still");
    expect(preview).not.toContain("<style");
    expect(preview).not.toContain("openFieldDoor");
    expect(preview).not.toContain("FieldGlassContext");
  });

  it("stands the vault's pause screen on the shipping field and its own words — never a copy of either (2026-12-19)", () => {
    // The adapter supplies main's state and the product's `pauseScreen` turns it into the screen the shipping
    // `AwayView` draws, on the field's own layer over its still. Never the screen's classes, its sentences or the
    // controller that holds a window's doors.
    const preview = source("design-system/AwayPreview.tsx");
    expect(preview).toContain('import { AwayView } from "../boot/AwayFace";');
    expect(preview).toMatch(/<FieldLayer mark page=\{STILL_PAGE\}>/u);
    expect(preview).toContain("pauseScreen(pause, NOW)");
    expect(preview).not.toMatch(/className="vf-(?:away|field|splash)/u);
    expect(preview).not.toMatch(/isn’t connected|stopped suddenly|your vault’s drive/u);
    expect(preview).not.toContain("<AwayFace");
    expect(preview).not.toContain("<style");
    // the boot's own modules stay on the kit's leaves and the contracts' types (the splash is boot-reachable)
    for (const module of ["boot/AwayFace.tsx", "vault-pause.ts"]) {
      // a type is erased; a value from either barrel would pull the barrel into the splash
      expect(source(module), module).not.toMatch(
        /^import (?!type )[^;]*from "@vibefield\/(?:contracts|design-kit)";/m,
      );
      expect(source(module), module).not.toMatch(/from "\.\.\/panels\//);
    }
  });

  it("mounts in the catalog the thread the product mounts — never a flow Chat no longer draws (HR-V5, 2026-11-27)", () => {
    // docs/UI_SYSTEM.md: the catalog mounts the SHIPPING view. The thread's controller (`useSparkThread`, cut out of
    // ChatView at SA-7) mounts the conversation through the thread's chunk (`ThreadConversationMount`); a catalog
    // plate that still mounts the flow before it (`ThreadFlowView`) would show a thread no window draws. Every catalog
    // file that draws a thread mounts what it mounts.
    const controller = source("chat/spark-thread.tsx");
    const productMounts = [/<ThreadConversationMount\s/u, /<ThreadFlowView\s/u].filter((mount) =>
      mount.test(controller),
    );
    expect(productMounts.map(String)).toEqual([String(/<ThreadConversationMount\s/u)]);
    const offenders: string[] = [];
    const walk = (relativeDir: string): void => {
      for (const entry of readdirSync(join(PACKAGE_ROOT, "src", relativeDir), {
        withFileTypes: true,
      })) {
        const relativePath = `${relativeDir}/${entry.name}`;
        if (entry.isDirectory()) walk(relativePath);
        else if (/\.tsx$/u.test(entry.name) && /<ThreadFlowView\s/u.test(source(relativePath)))
          offenders.push(`${relativePath}: mounts ThreadFlowView`);
      }
    };
    walk("design-system");
    expect(offenders).toEqual([]);
    for (const file of ["design-system/ChatPreview.tsx", "design-system/CrewCardPreview.tsx"])
      expect(source(file), file).toMatch(/<ThreadConversationMount\s/u);
  });

  it("keeps Chat's fixture an ADAPTER — the product's reading over fixture sparks and rows, never the panel's markup (SP-1b)", () => {
    // The catalog stands in for what fieldd answers — the sparks it keeps and the field board's rows — and runs them
    // through the PRODUCT's own reading (`sparkEntriesOf`); the panel it mounts is the shipping one. Never the
    // panel's classes, never a stylesheet, never the product's doors, its feed or the host.
    const preview = source("design-system/ChatPreview.tsx");
    const fixtures = source("design-system/chat-fixtures.ts");
    expect(preview).toMatch(/<ChatPanelView\s/u);
    expect(fixtures).toContain("sparkEntriesOf");
    // SP-1d: the thread's items are the product's own reading of the shown spark (TH-1: its foot, `footItemsOf`), never
    // a drawn copy of a card
    expect(preview).toContain("footItemsOf(");
    expect(preview).not.toMatch(/<ThreadItemsView\s/u);
    // TH-1: every thread's plate mounts the shipping thread over fixture record lines read as the reader reads them —
    // never a drawn conversation, nor a copy of the hello. HR-V5 (2026-11-27): the thread is the one Chat's
    // controller mounts (`ThreadConversationMount`, the thread's chunk), over History's service stood in for by the
    // room's own conversation demo, with the product's own spine and facts of the record (`threadOfRecord`:
    // `threadSpineOf`, `threadFactsOf`); the record first read or unreadable is the product's own line. It mounted
    // `ThreadFlowView` over `transcriptItemsOf`, which the product no longer draws.
    const thread = source("design-system/thread-fixtures.ts");
    expect(preview).toMatch(/<ThreadConversationMount\s/u);
    expect(preview).toMatch(/<ThreadRecordLine\s/u);
    expect(preview).toContain("threadOfRecord(");
    expect(preview).toContain("sparkWorking(");
    expect(fixtures).toContain("transcriptReadingOf(");
    expect(thread).toContain('from "@vibefield/rosetta-room/fixtures"');
    expect(thread).toContain("createConversationDemo(");
    expect(thread).toContain("threadSpineOf(");
    expect(thread).toContain("threadFactsOf(");
    expect(thread).not.toMatch(/from "@vibefield\/rosetta-room\/conversation"/u);
    // track ES: the empty plates mount the shipping night, handed the panel as the product hands it — never a drawn sky
    expect(preview).toMatch(/<ChatEmptyView\s/u);
    for (const file of [preview, fixtures, thread]) {
      expect(file).not.toMatch(/className="vf-chat/);
      expect(file).not.toContain("<style");
      expect(file).not.toContain("getHost");
      expect(file).not.toContain("useFielddClient");
      expect(file).not.toContain("sparksPortOver");
      expect(file).not.toContain("startSparksFeed");
    }
    // the frame's cover mounts the same preview, as it mounts History's
    expect(source("design-system/ViewFramePreview.tsx")).toContain("<ChatPreview");
  });

  it("keeps the needs-you card's fixture an ADAPTER — the shipping card over the product's reading of fixture items (CP-3)", () => {
    // The catalog stands in for what fieldd answers — the queue's items, and what an answer hands back — and runs
    // them through the PRODUCT's own card (`needsCardOf`, `waitingCardOf`); the card it mounts is the shipping one,
    // standing in the shipping thread items on the live plate under the product's own controller over a fixture door.
    // Never the card's classes, never a stylesheet, never the product's doors, its feed, the status line or the host.
    const preview = source("design-system/NeedsCardPreview.tsx");
    const fixtures = source("design-system/chat-fixtures.ts");
    const chat = source("design-system/ChatPreview.tsx");
    expect(preview).toMatch(/<NeedsCardView\s/u);
    expect(preview).toMatch(/<ThreadItemsView\s/u);
    expect(preview).toContain("useNeedsCard(");
    expect(fixtures).toContain("needsCardOf(");
    expect(chat).toContain("waitingCardOf(");
    for (const file of [preview, fixtures, chat]) {
      expect(file).not.toMatch(/className="vf-needs/);
      expect(file).not.toContain("<style");
      expect(file).not.toContain("getHost");
      expect(file).not.toContain("useFielddClient");
      expect(file).not.toContain("sparksPortOver");
      expect(file).not.toContain("startSparksFeed");
      expect(file).not.toContain("useNeedsAnswerer");
      expect(file).not.toContain("sayStatus");
    }
    expect(preview).not.toMatch(/className="vf-chat/);
    expect(source("design-system/sections/ChromeSection.tsx")).toMatch(
      /<NeedsCardLivePlate\s*\/>/u,
    );
    expect(source("design-system/sections/ChromeSection.tsx")).toMatch(/<NeedsCardPlates\s*\/>/u);
  });

  it("keeps the crew card's fixture an ADAPTER — the shipping card in the shipping flow over the product's reading (SP-1e2)", () => {
    // The catalog stands in for what fieldd answers — Vela's record lines, the crews it keeps, the board's rows — and
    // runs them through the PRODUCT's own readings (`transcriptItemsOf`, `crewsOfFlow`, `crewCardsOf`, @'s
    // `sessionHandlesOf`); the card it mounts is the shipping one, inside the shipping thread, and the live plate reads
    // its fixture door through the product's own reader (`useSparkCrews`). Never the card's classes, never a
    // stylesheet, never the product's doors, its feed, the line, the reveal or Godview. HR-V5 (2026-11-27): the thread
    // is the one Chat's controller mounts (`ThreadConversationMount`), its crew's act line one of the product's facts
    // of the record (`threadOfRecord`); it was the shipping flow (`ThreadFlowView`), which the product no longer draws.
    const preview = source("design-system/CrewCardPreview.tsx");
    const fixtures = source("design-system/crew-fixtures.ts");
    expect(preview).toMatch(/<ThreadConversationMount\s/u);
    expect(preview).toContain("threadOfRecord(");
    expect(preview).toContain("useSparkCrews(");
    expect(fixtures).toContain("crewCardsOf(");
    expect(fixtures).toContain("crewsOfFlow(");
    expect(fixtures).toContain("sessionHandlesOf(");
    for (const file of [preview, fixtures]) {
      expect(file).not.toMatch(/className="vf-crew/);
      expect(file).not.toMatch(/className="vf-chat/);
      expect(file).not.toContain("<style");
      expect(file).not.toContain("getHost");
      expect(file).not.toContain("useFielddClient");
      expect(file).not.toContain("crewsDoorOver");
      expect(file).not.toContain("startSparksFeed");
      expect(file).not.toContain("sayOnLine");
      expect(file).not.toContain("revealRun");
      expect(file).not.toContain("requestView");
    }
    const chrome = source("design-system/sections/ChromeSection.tsx");
    expect(chrome).toMatch(/<CrewCardLivePlate\s*\/>/u);
    expect(chrome).toMatch(/<CrewCardPlates\s*\/>/u);
  });

  it("keeps the spark's profile an ADAPTER — the shipping name and the shipping card over the product's reading (SA-14)", () => {
    // The catalog stands in for a head's words with one box, and mounts the name live and the card still over fixture
    // records and rows the PRODUCT reads (`sparkEntriesOf`). Never their classes, never the head's, never a stylesheet,
    // never the window's host or its view.
    const preview = source("design-system/SparkProfilePreview.tsx");
    expect(preview).toMatch(/<SparkName\s/u);
    expect(preview).toMatch(/<SparkProfileCard\s/u);
    expect(preview).toContain("sparkEntriesOf(");
    expect(preview).not.toMatch(/className="vf-(?:spark|chat)/);
    expect(preview).not.toContain("<style");
    expect(preview).not.toContain("setHost");
    expect(preview).not.toContain("getHost");
    expect(preview).not.toContain("useFielddClient");
    expect(preview).not.toContain("requestView");
    expect(source("design-system/sections/ChromeSection.tsx")).toMatch(
      /<SparkProfilePlates\s*\/>/u,
    );
  });

  it("keeps a spark's chat over a view an ADAPTER — the shipping glass, head and body over what Chat's plates stand on (SA-7)", () => {
    // The catalog stands a window's right end in for the window and hangs the chat there: the shipping glass, and in it
    // the shipping view over the fixtures of Chat's plates and the crew card's, its thread the shipping mount, its message
    // field the shipping view. Never their classes, never a stylesheet, never the feed, fieldd, the frame's view or the
    // store of which chat stands.
    const preview = source("design-system/SmallChatPreview.tsx");
    expect(preview).toMatch(/<SmallChatShell\s/u);
    expect(preview).toMatch(/<SmallChatView\s/u);
    expect(preview).toMatch(/<ThreadConversationMount\s/u);
    expect(preview).toMatch(/<ThreadRecordLine\s/u);
    expect(preview).toMatch(/<ChatComposerView\s/u);
    expect(preview).toContain("pinsFullWords(");
    expect(preview).not.toMatch(/className="vf-(?:small|chat|spark|crew|needs)/);
    expect(preview).not.toContain("<style");
    for (const door of [
      "getHost",
      "useFielddClient",
      "startSparksFeed",
      "useSmallChat",
      "openSmallChat",
      "sayStatus",
      "requestView",
    ])
      expect(preview, door).not.toContain(door);
    expect(source("design-system/sections/ChromeSection.tsx")).toMatch(/<SmallChatSpecimen\s*\/>/u);
  });

  it("never reaches a terminal from Chat's catalog — the thread is the shipping flow, never a pane (SP-1d; TH-1)", () => {
    // A catalog holds no terminal pool ("a host, never a painter"): the pool is never reached from Chat's plates, and
    // no picture of a terminal stands in. *TH-1, the pane leaves Chat:* the pane's place was the shipping
    // `SparkPaneView` in the words the product's pane said; the pane, its view and its door retired, so no plate names
    // them.
    const preview = source("design-system/ChatPreview.tsx");
    const fixtures = source("design-system/chat-fixtures.ts");
    for (const file of [preview, fixtures]) {
      expect(file).not.toMatch(/<SparkPane[\s/>]/u);
      expect(file).not.toMatch(/from "\.\.\/chat\/(SparkPane|SparkPaneView|thread-pane-door)"/u);
      expect(file).not.toContain("terminal/pool");
      expect(file).not.toContain("useTerminalPool");
      expect(file).not.toContain("terminalPoolRuntime");
      expect(file).not.toContain("@vibecook/ghosttea-react");
    }
  });

  it("keeps Chat's composer fixture an ADAPTER — the shipping view over fixture drafts and @ rows, never its controller (SP-1d)", () => {
    // The catalog stands in for what the composer's controller would hand its view — a draft, @'s rows read by the
    // product's own `atRowsOf`, an agent's menu read by the controller's own `agentChipMenuOf` — and mounts the
    // shipping `ChatComposerView`. Never the controller (it registers the hand's place and sends), never the hand's
    // registry, never the product's doors or feed.
    const preview = source("design-system/ChatPreview.tsx");
    const fixtures = source("design-system/chat-fixtures.ts");
    expect(preview).toMatch(/<ChatComposerView\s/u);
    expect(fixtures).toContain("atRowsOf");
    // one reading of an agent's chip menu (SP-1d's fix review): the controller and the plates both call it, and
    // neither reads the sheet's `agentMenuOf` beside it
    for (const file of [source("chat/ChatComposer.tsx"), fixtures]) {
      expect(file).toContain("agentChipMenuOf(");
      expect(file).not.toContain("agentMenuOf(");
    }
    // rulings-5: a plate's blank and armed are the draft's own readings, and a send under way is one fact handed to
    // the panel and the composer, never a busy drawn on one of them alone
    expect(fixtures).toContain("draftBlank");
    expect(fixtures).toContain("draftSendable");
    expect(preview).toContain("CHAT_SENDING");
    for (const file of [preview, fixtures]) {
      expect(file).not.toMatch(/<ChatComposer[\s/>]/u);
      expect(file).not.toMatch(/from "\.\.\/chat\/ChatComposer"/u);
      expect(file).not.toContain("cardTargets");
      expect(file).not.toContain("sendToThread");
      expect(file).not.toContain("sparksPortOver");
      expect(file).not.toContain("newSparkPortOver");
    }
  });

  it("keeps the New spark sheet's fixture an ADAPTER — the product's sheet over a fixture port, never its markup (SP-1c)", () => {
    // The catalog stands in for what fieldd answers the sheet — the agents, the profiles, a picker, a hatch — behind
    // the product's own port shape, and reads its still states through the product's own helpers; the sheet it mounts
    // is the shipping one, live and still. Never the sheet's classes, never a stylesheet, never the product's doors or
    // the host.
    const preview = source("design-system/NewSparkPreview.tsx");
    const fixtures = source("design-system/new-spark-fixtures.ts");
    expect(preview).toMatch(/<NewSparkSheet\s/u);
    expect(preview).toMatch(/<NewSparkSheetView\s/u);
    for (const reading of [
      "sparkAgentsOf",
      "agentMenuOf",
      "effortOf",
      "profileChipsOf",
      "reachOf",
      "refusalOf",
    ])
      expect(fixtures).toContain(reading);
    for (const file of [preview, fixtures]) {
      expect(file).not.toMatch(/className="vf-new-spark/);
      expect(file).not.toContain("<style");
      expect(file).not.toContain("getHost");
      expect(file).not.toContain("useFielddClient");
      expect(file).not.toContain("newSparkPortOver");
    }
  });

  it("keeps the face's own styling free of colour literals of any spelling (UA-7)", () => {
    // The one colour a face carries is its emoji's (DESIGN.md §2.8, I-1).
    for (const stylesheet of [
      source("account/FacePicker.css"),
      source("account/MeMenu.css"),
      readFileSync(join(PACKAGE_ROOT, "../design-kit/src/face.css"), "utf8"),
    ]) {
      expect(stylesheet).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(/i);
    }
  });

  it("keeps the Setup Assistant's own compositions free of colour literals of any spelling (item 136)", () => {
    // Its actions, fields and headlines wear tokens (DESIGN.md §5 "Setup Assistant", §8's inverted solid;
    // docs/UI_SYSTEM.md, tokens → compositions): no hex or colour function, no black/white/grey utility at any alpha
    // or state in its class strings, and no named black or white in its stylesheet.
    const utility =
      /(?:^|[\s"'`])(?:[a-z-]+:)*(?:bg|text|border|ring|ring-offset|shadow|outline|fill|stroke|divide|from|via|to|caret|accent|decoration)-(?:black|white|neutral|gray|slate|zinc|stone)\b/;
    const offenders: string[] = [];
    for (const file of onboardingFiles()) {
      const text = readFileSync(join(ONBOARDING_ROOT, file), "utf8");
      text.split("\n").forEach((line, index) => {
        const named =
          file.endsWith(".css") &&
          /:\s*[^;]*\b(?:black|white)\b/i.test(line.replace(/url\([^)]*\)/g, "url()"));
        if (COLOUR_LITERAL.test(line) || utility.test(line) || named) {
          offenders.push(`${file}:${index + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it("gives every placeholder in the Setup Assistant a token ink that reads at 4.5:1 on its field (item 136)", () => {
    // A placeholder is a word that is read (DESIGN.md §2.4), and no walk can witness it: a `::placeholder` is no text
    // node. So the witness is this row: every input of the chapter that shows one wears `.vf-wizard-field`, whose
    // placeholder is a ramp token; the token is resolved as the glass re-projects it (`.vf-wizard-shell`), and its
    // ratio over the field's face is computed from tokens.css: by day the opaque `--vf-chrome-solid`, by night the
    // night `--vf-chrome-solid`, lighter than the field's real face there (white 6% over the smoke), so a bound.
    const inputs = onboardingFiles()
      .filter((file) => file.endsWith(".tsx"))
      .flatMap((file) =>
        [...readFileSync(join(ONBOARDING_ROOT, file), "utf8").matchAll(/<input\b[\s\S]*?\/>/g)]
          .map((match) => ({ file, tag: match[0] }))
          .filter(({ tag }) => /\splaceholder=/.test(tag)),
      );
    expect(inputs.length).toBeGreaterThan(0);
    expect(
      inputs.filter(({ tag }) => !/\bvf-wizard-field\b/.test(tag)).map(({ file }) => file),
    ).toEqual([]);

    const css = readFileSync(join(ONBOARDING_ROOT, "wizard-ui.css"), "utf8");
    const ink = /\.vf-wizard-field::placeholder\s*\{[^}]*?\bcolor:\s*var\((--[\w-]+)\)/.exec(
      css,
    )?.[1];
    expect(ink).toMatch(/^--vf-text-/);
    const shell = /\.vf-wizard-shell\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const projected = new RegExp(`${ink}:\\s*var\\((--[\\w-]+)\\)`).exec(shell)?.[1] ?? ink ?? "";
    const tokens = readFileSync(join(PACKAGE_ROOT, "../design-kit/src/tokens.css"), "utf8");
    for (const theme of [":root", ".dark"] as const) {
      const ratio = contrastOver(
        tokenValue(tokens, theme, projected),
        tokenValue(tokens, theme, "--vf-chrome-solid"),
      );
      expect(ratio, `${theme} ${projected}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps UA-7's boot-reachable modules on leaf entries, never a barrel", () => {
    // The Setup Assistant mounts these, so they take the kit's and the face
    // policy's leaf entries (`/face`, `/primitives`, `/user-face`).
    // AO-1: every file of the Setup Assistant, its controllers and views alike,
    // so a pane added later is held to the rule without being listed here.
    const onboarding = readdirSync(join(PACKAGE_ROOT, "src", "boot", "onboarding"), {
      recursive: true,
    })
      .map((file) => String(file).replaceAll("\\", "/"))
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => `boot/onboarding/${file}`);
    expect(onboarding).toContain("boot/onboarding/OnboardingWizard.tsx");
    expect(onboarding).toContain("boot/onboarding/views/connect.tsx");
    for (const module of [
      "account/FacePicker.tsx",
      "account/faces.ts",
      "account/use-account.ts",
      // TS-7b — the Connected aside's phone code: connect.tsx mounts it, so it is boot-reachable too
      "account/door/add-phone-code.tsx",
      ...onboarding,
    ]) {
      expect(source(module), module).not.toMatch(/from "@vibefield\/(?:contracts|design-kit)";/);
    }
  });

  it("keeps the spend specimen's fixture an ADAPTER: the package's own afternoon on a door, never the view's markup (MV-7)", () => {
    // The specimen is the shipping spend view through the shipping Godview
    // (`GodviewPreview`), and its fixture supplies only what a desktop's model
    // board supplies — rows, from the views package's own afternoon — never a
    // drawing, a class of the view's or a cost of its own making.
    const section = source("design-system/sections/GodviewSection.tsx");
    expect(section).toMatch(/<GodviewPreview door=\{moneyDoor\} initialView="spend"/);
    const fixture = source("design-system/godview-spend-fixtures.ts");
    expect(fixture).toMatch(
      /import \{[^}]*spendAfternoon[^}]*spendRows[^}]*\} from "@vibefield\/puppeteer-views"/,
    );
    expect(fixture).not.toMatch(/vf-monitor-spend|mv-spend/);
    expect(fixture).not.toMatch(/<[a-z]+[\s/>]/);
    expect(fixture).not.toMatch(/\b(usd|series|steps):/);
  });

  it("keeps the view frame's fixture an ADAPTER — the owner's value, never the frame's markup (FR-1)", () => {
    // The catalog stands in for the one thing a host supplies — the window's
    // view, which main owns in the product — and for the keys' timing, which the
    // controller owns. The track, the cover and History's room are the shipping
    // views, and their selectors are the product's alone. (AR-8c: History's
    // room is the shipping view over the package's fixture ports.)
    const fixture = source("design-system/ViewFramePreview.tsx");
    expect(fixture).toContain("ViewsTrackView");
    expect(fixture).toContain("ViewCoverView");
    expect(fixture).toContain("HistoryPreview");
    // the cover's motion is the product's own rule, not a fixture's copy of it
    expect(fixture).toContain("coverAfter");
    expect(fixture).not.toMatch(/className="vf-(?:views|cover|history-room)/);
    expect(fixture).not.toContain("<style");
    // and the fixture never reaches the owner a host would hold
    expect(fixture).not.toContain("requestView");
    expect(fixture).not.toContain("getHost");
  });

  it("starts History's layer at the head band's foot and ends it at the reserve, so the room's dialogs never cover the band (2026-10-04; the Peek's button, 2026-10-08)", () => {
    // The room's dialogs centre in the layer they portal into: the band 0–52 is
    // the head's and keeps the window's lights and the frame's search button
    // (DESIGN.md §8 "History"). vitest loads no CSS, so the rule is held here
    // and its geometry by the catalog's photographs.
    const css = source("history/history-room-view.css");
    const rule = css.match(/^\.vf-history-layers \{([^}]*)\}/m)?.[1] ?? "";
    expect(rule).toContain("inset: var(--vf-history-head) 0 var(--vf-history-reserve) 0;");
    expect(rule).toContain("contain: layout;");
    const view = source("history/HistoryRoomView.tsx");
    expect(view).toMatch(/"--vf-history-head": `\$\{HEAD_BAND_PX\}px`/u);
    expect(view).toContain("portalContainer={layers}");
  });

  it("keeps the transcript's top fade paint on the desk, never a frost, and leaves the sticky day heads the room's own frost (DK-15, R16; docket N3 (a))", () => {
    // DESIGN.md §8 "The covers over the desk" and its N3 (a) carve-out: under a
    // cover the transcript's top fade is paint, never a backdrop filter (its
    // recipe is the next row's, item 394); the sticky day heads keep the room's
    // host-surface frost (its 14px blur and its mask, room.css), so the override
    // names them nowhere. vitest loads no CSS; the rule is held here and the
    // computed style by smoke:canvas's COVER HISTORY row.
    const css = source("history/history-room-glass.css");
    const rules = css.replace(/\/\*[\s\S]*?\*\//gu, "");
    const block =
      /\.vf-history \.ah-frame\[data-ah-surface="host"\] \.tr-frost::before \{([^}]*)\}/u.exec(
        rules,
      )?.[1] ?? "";
    expect(block).toContain("backdrop-filter: none;");
    expect(block).toContain("-webkit-backdrop-filter: none;");
    expect(rules).not.toContain(".ah-day");
    expect(rules).not.toMatch(/backdrop-filter:\s*blur/);
    // in the room's own chunk: only the room's view imports it, after the room's sheet
    const view = source("history/HistoryRoomView.tsx");
    expect(view.indexOf('import "./history-room-glass.css";')).toBeGreaterThan(
      view.indexOf('import "@vibefield/rosetta-room/styles/room.css";'),
    );
    expect(source("history/HistoryOpening.tsx")).not.toContain("history-room-glass.css");
  });

  it("holds History's session acts to the session act's law: a row's capsule 22 with its glyph 15, ②'s New agent at 16 (SG-D2 (a))", () => {
    // DESIGN.md §13 "The session act" (SG-D2 (a), ruled 2026-12-01) and §8 "History", a session row, as amended. The
    // room sizes its act slot itself (every glyph 12, a row's word 10 in the tertiary ink), so the host's sheet over
    // the room sizes it, in the glass's scope and the room's chunk. vitest loads no CSS: the rules' text is held here,
    // and their look is for a person's eye.
    const rules = source("history/history-room-acts.css").replace(/\/\*[\s\S]*?\*\//gu, "");
    const blockOf = (selector: string): string => {
      const at = rules.indexOf(`${selector} {`);
      return at === -1 ? "" : rules.slice(at + selector.length + 2, rules.indexOf("}", at));
    };
    const scope = '.vf-history .ah-frame[data-ah-surface="host"]';
    const row = blockOf(`${scope} .ah-hostact[data-place="row"]`);
    expect(row).toContain("height: 22px;");
    expect(row).toContain("margin: -4px 0;");
    expect(row).toContain("color: var(--vf-text-secondary);");
    expect(row).toContain("font-size: 11px;");
    expect(blockOf(`${scope} .ah-hostact[data-place="row"] svg`)).toContain("width: 15px;");
    // HB-D3 (a), 2026-12-17: ④'s head holds no act of VibeField's (its foot does, history-foot.css), so no pill is sized
    expect(rules).not.toContain('[data-place="pill"]');
    expect(blockOf(`${scope} .ah-iconbtn.ah-hostact[data-act="new-agent"] svg`)).toContain(
      "width: 16px;",
    );
    // every rule in the glass's scope, and none under 15
    for (const sel of rules.match(/^[^\s{}][^{}]*(?=\{)/gmu) ?? []) {
      for (const one of sel.split(",")) expect(one.trim().startsWith(scope), one).toBe(true);
    }
    for (const px of rules.match(/(?<=(?:width|height): )\d+(?=px)/gu) ?? []) {
      expect(Number(px)).toBeGreaterThanOrEqual(15);
    }
    // in the room's own chunk: only the room's view imports it, after the room's sheet
    const view = source("history/HistoryRoomView.tsx");
    expect(view.indexOf('import "./history-room-acts.css";')).toBeGreaterThan(
      view.indexOf('import "@vibefield/rosetta-room/styles/room.css";'),
    );
    expect(source("history/HistoryOpening.tsx")).not.toContain("history-room-acts.css");
  });

  it("lays no slab on the glass: the Files rail's root row and a conversation's wait wear no ground (History QA, 2026-11-24)", () => {
    // DESIGN.md §8 "History is rosetta's room, on the cover's glass", "Its ground", as amended
    // 2026-11-24. The room painted two opaque grounds over the view's glass: the tree's root row
    // (the sheet's material, for a row that would stay while rows scroll under it, which in the
    // room's tree it does not) and the cover over the reading column while a session loads (the
    // cover's raw colour whole). Both are cleared in the room's glass sheet, in the fade's scope.
    // vitest loads no CSS: the rules' text is held here, and their look is for a person's eye.
    const rules = source("history/history-room-glass.css").replace(/\/\*[\s\S]*?\*\//gu, "");
    const blockOf = (selector: string): string => {
      const at = rules.indexOf(`${selector} {`);
      return at === -1 ? "" : rules.slice(at + selector.length + 2, rules.indexOf("}", at));
    };
    const scope = '.vf-history .ah-frame[data-ah-surface="host"]';
    expect(blockOf(`${scope} .ah-railtree[data-mille-theme]`).trim()).toBe(
      "--mille-sticky-root-bg: transparent;",
    );
    expect(blockOf(`${scope} .tr-loading`).trim()).toBe("background: none;");
    // never the sheet's material or the cover's raw colour as a ground in this sheet
    expect(rules).not.toContain("--vf-sheet-surface");
    expect(rules).not.toMatch(/background:\s*var\(--vf-chrome-solid\)/u);
  });

  it("draws the transcript's top fade on glass in the glass's own colour, the squares of 8 down to 0 over 96px (item 394)", () => {
    // DESIGN.md §8 "History is rosetta's room, on the cover's glass", "Its ground", as amended
    // 2026-11-13 (item 394). Until then the override painted the cover's raw colour whole under the
    // room's mask, 100% to 88% over the first 24px of the room's 64 and then one straight ramp: a
    // slab on the glass. The fade is the glass as it reads over the bare mat, at the squares of 8
    // down to 0 with a stop every 12px, so 64% at the head's hairline and nothing at 96px; and the
    // room's mask is cleared, so those stops are the whole feather. vitest loads no CSS: the rule's
    // text is held here, and its look is for a person's eye.
    const rules = source("history/history-room-glass.css").replace(/\/\*[\s\S]*?\*\//gu, "");
    const block =
      /\.vf-history \.ah-frame\[data-ah-surface="host"\] \.tr-frost::before \{([^}]*)\}/u.exec(
        rules,
      )?.[1] ?? "";

    // Its colour: the cover's tint at the strength the view's own ground wears (FC-D16), over the
    // mat's ground. The two sheets retype one figure, so this row holds them equal. Since HB-D1 (a)
    // (2026-12-17) it is said once on the room's frame in this view, where the conversation's foot's
    // fade reads it too.
    const view = source("history/history-room-view.css");
    const ground = /^\.vf-history \{([^}]*)\}/mu.exec(view)?.[1] ?? "";
    const cover = /var\(--vf-chrome-solid\) (\d+)%, transparent\)/u.exec(ground)?.[1];
    expect(cover).toBe("72");
    const frame =
      /\.vf-history \.ah-frame\[data-ah-surface="host"\] \{([^}]*)\}/u.exec(rules)?.[1] ?? "";
    expect(frame.trim()).toBe(
      `--vf-history-fade-glass: color-mix(in srgb, var(--vf-chrome-solid) ${cover}%, var(--vf-mat-ground));`,
    );
    expect(block).toContain("var(--vf-history-fade-glass)");
    // And that colour is the glass DESIGN.md states under History (§8 "The covers over the
    // desk", the rim): by day measured, (201, 209, 198), each channel within one; by night, since
    // item 583's ground (2026-11-20), the (35, 39, 42) the tokens compute, not yet measured.
    const tokens = readFileSync(join(PACKAGE_ROOT, "../design-kit/src/tokens.css"), "utf8");
    const share = Number(cover) / 100;
    const glassOverMat = (theme: ":root" | ".dark"): number[] => {
      const tint = parseColour(tokenValue(tokens, theme, "--vf-chrome-solid")).rgb;
      const mat = parseColour(tokenValue(tokens, theme, "--vf-mat-ground")).rgb;
      const mix = (at: 0 | 1 | 2): number => Math.round(tint[at] * share + mat[at] * (1 - share));
      return [mix(0), mix(1), mix(2)];
    };
    expect(glassOverMat(":root")).toEqual([201, 209, 197]);
    expect(glassOverMat(".dark")).toEqual([35, 39, 42]);

    // Its strength, head to foot: [percent of that colour, px under the head's hairline].
    const stop =
      /color-mix\(in srgb, var\(--vf-history-fade-glass\) (\d+)%, transparent\) (\d+)px,/gu;
    const stops = [...block.matchAll(stop)].map((at) => [Number(at[1]), Number(at[2])]);
    expect(stops).toEqual([8, 7, 6, 5, 4, 3, 2, 1].map((step) => [step * step, (8 - step) * 12]));
    expect(block).toMatch(/,\s*transparent 96px\s*\);/u);
    expect(block).toContain("height: 96px;");
    // The room's mask is cleared, both spellings: the stops above are the whole feather.
    expect(block).toContain("-webkit-mask-image: none;");
    expect(block).toMatch(/(?<!-webkit-)mask-image: none;/u);
    // And the cover's raw colour is never the fade's ground again.
    expect(block).not.toContain("background: var(--vf-chrome-solid);");
  });

  it("paints the conversation's foot's fade on glass in the glass's own colour: whole under the row's 34, the squares of 8 down to 0 at 92 (HB-D1 (a))", () => {
    // DESIGN.md §8 "History", the conversation's foot (HB-D1 (a), ruled 2026-12-17). The room stands its host's
    // foot over a fade of its own, frost on a host's surface (rosetta-room's R12); under a cover it is paint, as the
    // top fade is (DK-15): the glass's colour whole under the row (the act's 28 at 12 up, the piles' stickers at 14),
    // then the squares of 8 down to nothing, a stop every 8px. vitest loads no CSS: the rule's text is held here, and
    // its look is for a person's eye.
    const rules = source("history/history-room-glass.css").replace(/\/\*[\s\S]*?\*\//gu, "");
    const block =
      /\.vf-history \.ah-frame\[data-ah-surface="host"\] \.ah-sessionfoot__fade \{([^}]*)\}/u.exec(
        rules,
      )?.[1] ?? "";
    expect(block).toContain("height: 92px;");
    expect(block).toContain("backdrop-filter: none;");
    expect(block).toContain("-webkit-backdrop-filter: none;");
    expect(block).toContain("-webkit-mask-image: none;");
    expect(block).toMatch(/(?<!-webkit-)mask-image: none;/u);
    expect(block).toMatch(
      /to top,\s*var\(--vf-history-fade-glass\) 0px,\s*var\(--vf-history-fade-glass\) 34px,/u,
    );
    const stop =
      /color-mix\(in srgb, var\(--vf-history-fade-glass\) (\d+)%, transparent\) (\d+)px,/gu;
    const stops = [...block.matchAll(stop)].map((at) => [Number(at[1]), Number(at[2])]);
    expect(stops).toEqual(
      [7, 6, 5, 4, 3, 2].map((step) => [Math.round((step * step * 100) / 64), 34 + (8 - step) * 8]),
    );
    expect(block).toMatch(/,\s*transparent 92px\s*\);/u);
  });

  it("keeps History's fixture an ADAPTER — the package's fixture ports, never the room's markup (AR-8c)", () => {
    // The catalog stands in for what a host supplies — the room's four ports —
    // and takes them from the room package's own fixture entry; the view it
    // mounts is the shipping composition, and the room's markup and CSS are
    // the package's. Never the room's or the view's own classes, never a
    // stylesheet, never the product's doors or the host.
    const preview = source("design-system/HistoryPreview.tsx");
    const fixtures = source("design-system/history-fixtures.ts");
    expect(preview).toContain("HistoryRoomView");
    expect(preview).toMatch(/<Composer\s/u);
    expect(fixtures).toContain('from "@vibefield/rosetta-room/fixtures"');
    for (const file of [preview, fixtures]) {
      expect(file).not.toMatch(/className="(?:ah-|tr-|vf-history)/);
      expect(file).not.toContain("<style");
      expect(file).not.toContain("getHost");
      expect(file).not.toContain("useFielddClient");
      expect(file).not.toContain("historyPortsOver");
    }
    // The product composition is the room's ONLY mount: the view draws no
    // replica of a column, a panel or a state the package draws.
    const view = source("history/HistoryRoomView.tsx");
    expect(view).toMatch(/<HistoryRoom\s/u);
    expect(view).not.toMatch(/className="(?:ah-|tr-)/);
    // HG-2 (HG-D2, 2026-11-08): History's sample is the room itself — the package's own component over the
    // product's sample data, never a replica — and that data is the projects plate's too: one fixture fieldd, in
    // the room's chunk, never a second copy here. The consent plate mounts the shipping card over a fixture census.
    const sample = source("history/HistorySample.tsx");
    expect(sample).toMatch(/<HistoryRoom\s/u);
    expect(sample).not.toMatch(/className="(?:ah-|tr-)/);
    expect(fixtures).toContain('from "../history/history-sample"');
    expect(fixtures).not.toContain("function historyProjectsClient");
    expect(preview).toMatch(/<HistoryBeforeCard\s/u);
    // HR-V3 — the offer plate mounts the shipping row over the fixture agent
    expect(preview).toMatch(/<HistoryOfferCard\s/u);
  });

  it("keeps the import sign's plates an ADAPTER — the room's own reading over the package's simulated cold import, drawn by the shipping circle beside the shipping search button, never its markup (IM-1)", () => {
    // A host supplies the room's ports and what fieldd measures beside rosetta's status; the sign is what the
    // shipping room hands out (R11) over the package's own simulator, and the circle that draws it is the frame's.
    const plate = source("design-system/HistoryImportSignPreview.tsx");
    const fixtures = source("design-system/history-fixtures.ts");
    expect(plate).toMatch(/<HistoryRoomView\s/u);
    expect(plate).toMatch(/<HistoryImportSignView\s/u);
    expect(plate).toMatch(/<PeekButtonView\s/u);
    expect(fixtures).toContain("createColdImport(");
    expect(plate).not.toMatch(/className="(?:ah-|tr-|vf-history)/);
    expect(plate).not.toContain("<style");
    // the words are the room's: the plate writes no sign of its own
    expect(plate).not.toMatch(/\b(?:eyebrow|label|steps):/u);
  });

  it("keeps the Peek's fixture an ADAPTER — the shipping controller over a port drawn from the room's demo, never its markup (2026-10-08)", () => {
    // The catalog stands in for what the frame supplies — the Peek's port, the
    // open surface, the place a pick opens — and draws the plate's view by the
    // product's own recede rule. Never the Peek's classes, never a stylesheet,
    // never the product's doors or fieldd's client.
    const preview = source("design-system/PeekPreview.tsx");
    const fixtures = source("design-system/peek-fixtures.ts");
    // P2: Live now's plate — the same controller in Godview over the door the
    // monitor publishes, as a fixture holds it; never the live pane's terminals
    const live = source("design-system/peek-live-fixtures.ts");
    expect(preview).toContain("peekLiveFixtureDoor");
    expect(preview).not.toContain("LivePeekPane");
    expect(preview).toMatch(/<Peek\s/u);
    expect(preview).toMatch(/<HistoryRoomView\s/u);
    expect(preview).toContain("peekFixturePort");
    expect(preview).toContain("data-peek-recede");
    expect(fixtures).toContain('from "@vibefield/rosetta-room/fixtures"');
    for (const file of [preview, fixtures, live]) {
      expect(file).not.toMatch(/className="(?:vf-peek|ah-|tr-|vf-history)/);
      expect(file).not.toContain("<style");
      expect(file).not.toContain("getHost");
      expect(file).not.toContain("useFielddClient");
      expect(file).not.toContain("peekPortOver");
      expect(file).not.toContain("openHistoryAt");
    }
  });

  it("keeps the Plugins popup's fixture an ADAPTER — the shipping controller over a fixture port and snapshot, never its markup (MK-4a)", () => {
    // The catalog stands in for what the frame supplies — the popup's port, the plugins a desktop has, the
    // open surface (docs/UI_SYSTEM.md, Catalog fidelity). Never its classes, never a stylesheet, never
    // the product's doors, fieldd's client or the window's registry store.
    const preview = source("design-system/PluginsPreview.tsx");
    const fixtures = source("design-system/plugins-fixtures.ts");
    expect(preview).toMatch(/<Plugins\s/u);
    expect(preview).toContain("pluginsFixturePort");
    expect(preview).toContain("PLUGINS_FIXTURE_SNAPSHOT");
    for (const file of [preview, fixtures]) {
      expect(file).not.toMatch(/className="vf-plugins/);
      expect(file).not.toContain("<style");
      expect(file).not.toContain("getHost");
      expect(file).not.toContain("useFielddClient");
      expect(file).not.toContain("pluginsPortOver");
      expect(file).not.toContain("usePluginRegistrySnapshot");
    }
  });

  it("keeps the Browser's page plates an ADAPTER — the shipping host rows over a fixture main, never a copy of their words or markup (BP-S6)", () => {
    // The catalog stands in for main's door (`host.browserProfiles`) with an in-memory one, and hands it to the same
    // `hostRows` the frame hands the product's: the rows' words, their outcomes and their badges are the shipping
    // adapter's and view's, never retyped beside them.
    const preview = source("design-system/PluginsPreview.tsx");
    const fixtures = source("design-system/plugins-fixtures.ts");
    expect(preview).toContain("hostRows(");
    expect(preview).toContain("browserProfilesFixtureHost(");
    for (const file of [preview, fixtures]) {
      expect(file).not.toContain("BROWSER_ROW_WORDS");
      expect(file).not.toMatch(/Cleared: |Couldn't clear|There's already a profile/u);
      expect(file).not.toContain("vf-plugins-badge");
      expect(file).not.toContain("getHost");
    }
  });

  it("keeps the badge's list's plate an ADAPTER — the shipping list over a fixture door and a list that stands, never its markup, words or CSS (BP mend 2)", () => {
    // The catalog stands in for the host's `BROWSER_PROFILES` door (three profiles, the pane's own marked) and for the
    // window's one list (a store whose list stands open on its plate), and mounts the shipping `PaneProfileMenu` over
    // them: its rows read by the product's own `profileMenuRows`, placed by its own `placeProfileMenu` and said in its own
    // words. The plate binds none of the window's closers and takes no focus, as the Plugins plates bind no Esc.
    const preview = source("design-system/PaneProfileMenuPreview.tsx");
    expect(preview).toMatch(/<PaneProfileMenu\s/u);
    expect(preview).toContain("createProfileMenu(");
    expect(preview).toMatch(/bindWindow=\{false\}/u);
    expect(preview).toMatch(/takeFocus=\{false\}/u);
    expect(preview).not.toMatch(/className="vf-(?:profile-menu|menu)/u);
    expect(preview).not.toContain("<style");
    expect(preview).not.toContain("PROFILE_MENU_WORDS");
    expect(preview).not.toMatch(/Open this page in|New browser profile…|Browser settings…/u);
    // never the window's own list, its host or its switch
    for (const door of [
      /\bprofileMenu\(\)/u,
      /\bgetHost\b/u,
      /\bpeekHost\b/u,
      /\bbrowserProfilesDoor\b/u,
    ])
      expect(preview).not.toMatch(door);
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(/^\.vf-profile-menu/mu);
    expect(source("design-system/sections/ChromeSection.tsx")).toMatch(/<PaneProfileMenuPlate\s/u);
  });

  it("opens Plugins only through ChromeLayer's openPlugins — every door calls it, and no door holds a surface call (MK-4b)", () => {
    // VF-PM 2026-11-11 11:40:58Z, ruling 6 (MK-4a: no door) and 13:12:35Z, 3 (MK-4b: its doors). A call that hands
    // the frame's owner the `plugins` surface, or a state that starts on it, outside frame/plugins/ and the catalog
    // is a door's. There is exactly one, held both ways: it sits inside ChromeLayer's `openPlugins`, which the Me
    // menu's Plugins… and the palette's two acts reach, and the doors' own files hand the frame nothing.
    const sets = /(?:[Ss]urface\w*\(|<FrameSurface[^>]*>\()\s*"plugins"/u;
    const files = (readdirSync(join(PACKAGE_ROOT, "src"), { recursive: true }) as string[])
      .map((name) => name.split("\\").join("/"))
      .filter((name) => /\.tsx?$/u.test(name))
      .filter((name) => !name.startsWith("frame/plugins/") && !name.startsWith("design-system/"));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((name) => sets.test(source(name)))).toEqual(["field/ChromeLayer.tsx"]);
    const chrome = source("field/ChromeLayer.tsx");
    const lines = chrome.split("\n");
    const hits = lines.flatMap((line, index) => (sets.test(line) ? [index] : []));
    expect(hits).toHaveLength(1);
    // the one line stands between `openPlugins`'s opening and its close
    const opens = lines.findIndex((line) => line.includes("const openPlugins = useCallback("));
    const closes = lines.findIndex((line, index) => index > opens && /^ {2}\);$/u.test(line));
    expect(opens).toBeGreaterThan(-1);
    expect(hits[0]).toBeGreaterThan(opens);
    expect(hits[0]).toBeLessThan(closes);
    // every door reaches it; MK-S7 (2026-12-16): the popup is one page, so a door names no tab — the Me menu's row and
    // the palette's two acts open it plainly, and the pegboard's More in Plugins… (MK-4d) names the pack it picks, which
    // only it hands
    expect(chrome).toMatch(/onOpenPlugins=\{openPluginsPlain\}/u);
    expect(chrome).toMatch(/case "plugins":\s*openPlugins\(\)/u);
    expect(chrome).toMatch(/openPack=\{pluginsPack\}/u);
    expect(chrome).toMatch(/<Pegboard\s[^>]*onMorePlugins=\{openPluginsFromBoard\}/u);
    // BD-4 (2026-12-05; BD-D9 (a)): and the board's search's words, which the popup opens searching (`openQuery`)
    expect(chrome).toMatch(
      /\(at: BoardPluginsAt\) => openPlugins\(at\.pack \?\? null, null, at\.words \?\? ""\)/u,
    );
    expect(chrome).toMatch(/openQuery=\{pluginsQuery\}/u);
    // BP mend 2 (2026-11-28): the badge's Browser settings… — the desk's way in is the door the frame publishes
    // (frame/plugin-page-door.ts), which opens through `openPlugins` on the page it names, from Installed, and hands the
    // popup that page; the desk names no surface and spells no plugin's id (CanvasStage asks the registry whose kind
    // the pane is), and the door's own file hands the frame nothing
    expect(chrome).toMatch(
      /publishPluginPageDoor\(\(plugin: string\) => openPlugins\(null, plugin\)\)/u,
    );
    expect(chrome).toMatch(/openPage=\{pluginsPage\}/u);
    const stage = source("field/CanvasStage.tsx");
    expect(stage).toContain("openPage: openPluginPage");
    expect(stage).toContain("ownerOf: (type) => registry.ownerOf(type)");
    expect(stage).not.toContain("vibefield.browser-pane");
    expect(source("frame/plugin-page-door.ts")).not.toContain("onSurfaceChange(");
    for (const name of ["account/MeMenu.tsx", "frame/palette-acts.ts", "hud/CommandPalette.tsx"]) {
      expect(source(name), name).not.toContain("onSurfaceChange(");
      expect(source(name), name).not.toMatch(sets);
    }
    expect(source("design-system/PluginsPreview.tsx")).toMatch(sets);
  });

  it("lets the Me menu take only the doors' words and the row's count from frame/plugins/ (MK-4b)", () => {
    // VF-PM 2026-11-11 13:12:35Z, 4: account → frame is not a new direction (account/use-link-door.ts:3–5), and
    // the Me menu takes two modules of the popup's and nothing else: never its controller, its view or its port.
    const taken = [
      ...source("account/MeMenu.tsx").matchAll(/from "(\.\.\/frame\/plugins\/[^"]+)"/gu),
    ]
      .map((match) => match[1])
      .sort();
    expect(taken).toEqual(["../frame/plugins/plugins-count", "../frame/plugins/plugins-words"]);
  });

  it("lets the pegboard take only the doors' words from frame/plugins/ (MK-4d)", () => {
    // The pill says PLUGINS_DOOR's words, as the Me menu's row does; the frame opens the popup (`openPlugins`), so
    // the pegboard takes no controller, view, port or count of the popup's.
    const taken = readdirSync(join(PACKAGE_ROOT, "src", "field", "desk", "pegboard"))
      .filter((name) => /\.tsx?$/u.test(name))
      .flatMap((name) =>
        [
          ...source(`field/desk/pegboard/${name}`).matchAll(
            /from "((?:\.\.\/)+frame\/plugins\/[^"]+)"/gu,
          ),
        ].map((match) => `${name}: ${match[1]}`),
      );
    expect(taken).toEqual(["PegboardView.tsx: ../../../frame/plugins/plugins-words"]);
  });

  it("lets the popup take only the mounted desk and the host's one maker from the desk, in Put one on the desk's file (MK-S2)", () => {
    // MK-S2 (2026-12-16; §8 "In packs", "The act"): Put one on the desk lays one in the middle of the desk you see, picked,
    // through the host's one maker (`makeHere`), on the desk the window has mounted (`currentDesk`). That one file is the
    // popup's whole reach into the desk: never the board's anchor, its facts, its door or its controller (MK-4d's Show
    // them on the pegboard and the board's names went with the tabs).
    const fromDesk = /from "((?:\.\.\/)+field\/[^"]+)"/gu;
    const taken: string[] = [];
    for (const name of readdirSync(join(PACKAGE_ROOT, "src", "frame", "plugins"))) {
      if (!/\.tsx?$/u.test(name)) continue;
      for (const match of source(`frame/plugins/${name}`).matchAll(fromDesk)) {
        taken.push(`${name}: ${match[1]}`);
      }
    }
    expect(taken.sort()).toEqual([
      "plugins-lay.ts: ../../field/desk/desk-door",
      "plugins-lay.ts: ../../field/desk/homes/host-make",
    ]);
    expect(source("frame/plugins/plugins-lay.ts")).toMatch(
      /import \{ currentDesk, type MountedDesk \} from "\.\.\/\.\.\/field\/desk\/desk-door";/u,
    );
  });

  it('pins every line outside Plugins\' own files that names "plugins" — a new one is read before it lands (MK-4a)', () => {
    // VF-PM 2026-11-11 12:29:46Z: the regex above misses a toggle, a chord's row or a kind, so every line of src
    // outside frame/plugins/ and design-system/ that holds the literal "plugins" is pinned here by file. Each is
    // Settings' own page, Agents' own list, the frame's surface and modal rule, or one of MK-4b's doors: the
    // palette's run kind, act and two runs, ChromeLayer's surface call and case, and the Me menu's row key (VF-PM
    // 13:03:43Z: the table grows only by MK-4b's own lines). A new line anywhere is a red that makes someone read
    // it. The pegboard's More in Plugins… (MK-4d) adds none: it reaches the popup through ChromeLayer's
    // `openPlugins`, by its `openPluginsFromBoard` (item 433, with the board's category). The field's
    // second line says the popup is open over Canvas (`pluginsOverCanvas`: the desk's wind rests, M5).
    const PINNED: Readonly<Record<string, number>> = {
      "account/MeMenu.tsx": 1,
      "field.tsx": 2,
      "field/ChromeLayer.tsx": 2,
      "frame/frame-surface.ts": 1,
      "frame/palette-acts.ts": 4,
      "panels/SettingsDialog.tsx": 3,
      "panels/SettingsPanel.tsx": 1,
      "panels/agents/ExtensionsView.tsx": 4,
      "panels/agents/ProfilesSection.tsx": 2,
      "panels/agents/browse-model.ts": 2,
      "panels/agents/extensions-model.ts": 13,
    };
    const lines: Record<string, number> = {};
    for (const name of (readdirSync(join(PACKAGE_ROOT, "src"), { recursive: true }) as string[])
      .map((entry) => entry.split("\\").join("/"))
      .filter((entry) => /\.tsx?$/u.test(entry))
      .filter(
        (entry) => !entry.startsWith("frame/plugins/") && !entry.startsWith("design-system/"),
      )) {
      const count = source(name)
        .split("\n")
        .filter((line) => line.includes('"plugins"')).length;
      if (count > 0) lines[name] = count;
    }
    expect(lines).toEqual(PINNED);
  });

  it("recedes the field under the Peek and the New spark sheet and holds it out of reach — at rest no transform, so no stacking context (2026-10-08; SP-1c)", () => {
    // DESIGN.md §6: the view AND the frame recede to 0.98 about 50% 46% over
    // 420ms on the island curve while the Peek stands, or the New spark sheet
    // (§8, SP-1c); each one's scrim is drawn on the document's body, outside
    // the field. A resting transform would bury the head under the drag strip
    // (BootRoot, 2026-07-22).
    const field = source("field.tsx");
    // DV-4: the Devices map, the frame's third popup, is the same kind of modal
    expect(field).toContain(
      [
        "const modal =",
        '    surface === "search" ||',
        '    surface === "new-spark" ||',
        '    surface === "plugins" ||',
        '    surface === "devices";',
      ].join("\n"),
    );
    expect(field).toContain(
      '<div className="field-recede" data-peek-recede={modal && covered ? "true" : "false"}>',
    );
    expect(field).toContain("inert={modal}");
    // What recedes is what you see — the still and the chrome, the cover with
    // it — and never the desk's own box (DK-15): the keyed scene comes BEFORE
    // the recede's box and outside it; the still and the chrome inside it; the
    // field's wrapper carries no recede of its own.
    const wrap = field.slice(field.indexOf('className="field-wrap"'));
    const at = (needle: string): number => wrap.indexOf(needle);
    expect(wrap.slice(0, at('className="field-scene"'))).not.toContain("data-peek-recede");
    expect(at('className="field-scene"')).toBeGreaterThan(-1);
    expect(at('className="field-scene"')).toBeLessThan(at('className="field-recede"'));
    expect(at("<CoverStill")).toBeGreaterThan(at('className="field-recede"'));
    expect(at("<ChromeLayer")).toBeGreaterThan(at("<CoverStill"));
    // At rest the box is only a box: no transform, z-index, opacity, filter,
    // isolation, containment or will-change — so no stacking context, and the
    // chrome stacks as the field's own children did — and it takes no pointer
    // while its children take theirs back at NO specificity (a child's own
    // `pointer-events` still rules).
    const base = source("styles/base.css");
    const box = base.match(/^\.field-recede \{([^}]*)\}/m)?.[1] ?? "";
    expect(box).toContain("position: absolute;");
    expect(box).toContain("inset: 0;");
    expect(box).toContain("pointer-events: none;");
    expect(box).not.toMatch(/transform|z-index|opacity|filter|isolation|contain|will-change/);
    expect(base).toMatch(/^:where\(\.field-recede\) > \* \{\s*pointer-events: auto;\s*\}/m);
    const css = source("frame/peek.css");
    const resting = css.match(/^\[data-peek-recede\] \{([^}]*)\}/m)?.[1] ?? "";
    expect(resting).toContain("transform-origin: 50% 46%;");
    expect(resting).toContain("transition: transform 420ms var(--vf-ease-island);");
    expect(resting).not.toMatch(/transform:/);
    const receding = css.match(/^\[data-peek-recede="true"\] \{([^}]*)\}/m)?.[1] ?? "";
    expect(receding).toContain("transform: scale(0.98);");
    // the scrim and the popup: the search tokens, the popup's corners and ring
    expect(css).toContain("background: var(--vf-search-scrim);");
    expect(css).toContain("backdrop-filter: blur(18px) saturate(0.9);");
    expect(css).toContain("var(--vf-shadow-search)");
    expect(css).toContain("animation: vf-peek-pop 260ms var(--vf-ease-island);");
    const peek = source("frame/Peek.tsx");
    expect(peek).toContain("container === undefined ? document.body : container");
  });

  it("never shrinks the canvas under a sheet or a popup: the desk and the frame keep their size, and the wind rests (DESIGN.md §6 M5, 2026-12-16)", () => {
    // The desk is printed edge to edge, so any scale on its box shows the window's ground as a pale edge. Until
    // 2026-12-16 the pill's sheet, Settings, Plugins (MK-4d) and the Devices map (DV-4) eased it to 0.98.
    const field = source("field.tsx");
    expect(field).toContain(
      'const pluginsOverCanvas = (surface === "plugins" || surface === "devices") && !covered;',
    );
    expect(field).toContain(
      "const sheetOpen = (shelf !== null && !covered) || chrome.showSettings || pluginsOverCanvas;",
    );
    expect(field).toContain("underSheet={sheetOpen && !covered}");
    expect(field).not.toContain("data-popup-recede");
    // the scales the scene may wear: its rest, and the loading's, under the full-window veil
    const base = source("styles/base.css").replace(/\/\*[\s\S]*?\*\//gu, "");
    const scales = [...base.matchAll(/([^{}]*)\{([^{}]*)\}/gu)]
      .filter(([, head = ""]) => head.includes(".field-scene"))
      .flatMap(([, head = "", body = ""]) =>
        [...body.matchAll(/transform: ([^;]+);/gu)].map(([, value]) => [head.trim(), value]),
      );
    expect(scales).toEqual([
      [".field-scene", "scale(1)"],
      ['.field-scene[data-sheet-open="false"][data-doc-loading="true"]', "scale(0.992)"],
    ]);
    // nothing hands the frame's box another recede than the Peek's own, which a cover alone allows (above)
    expect(base).not.toMatch(/\.field-recede \{[^}]*transform/u);
    expect(source("frame/peek.css")).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\[data-peek-recede="true"\] \{\s*transform: none;/u,
    );
  });

  it("keeps the head's fixture an ADAPTER — the doors' facts, never the head's markup (FR-3)", () => {
    // The catalog stands in for what a host supplies — the document manager,
    // the head's canvas door (the path, the zoom) and the frame's one owner of
    // the open surface — and mounts the shipping head over them: the view on
    // fixture props for the plates, the real controller for the playground.
    const fixture = source("design-system/HeadPreview.tsx");
    expect(fixture).toContain("HeadView");
    expect(fixture).toMatch(/<Head\s/u);
    expect(fixture).not.toMatch(/className="vf-(?:head|menu)/);
    expect(fixture).not.toContain("<style");
    // …and never the engine a host would hold, or the host itself.
    expect(fixture).not.toContain("canvasHead");
    expect(fixture).not.toContain("createCanvasEngine");
    expect(fixture).not.toContain("getHost");
    // The palette's fixture draws the product's own table of the frame's acts.
    const palette = source("design-system/CommandPalettePreview.tsx");
    expect(palette).toContain("CommandPaletteView");
    expect(palette).toContain("frameActGroups");
    expect(palette).not.toMatch(/className="vf-(?:palette|menu|command-palette)/);
  });

  it("keeps Godview's head the monitor's own — the catalog mounts the monitor, never the head's markup or CSS (GV-D1)", () => {
    // The head is the monitor host's chrome: `GodviewMonitor` mounts the
    // shipping `GodviewHeadView` in its slot, and the catalog shows it by
    // mounting the monitor on its fixture doors (`GodviewPreview`). No catalog
    // module writes one of the head's classes, imports its view to rebuild it,
    // or restyles it; the one thing the catalog stages is its own button for
    // the System control panel, which the product reaches from the palette.
    const monitor = source("godview/GodviewMonitor.tsx");
    expect(monitor).toMatch(/const MonitorHead = memo\(GodviewHeadView\);/);
    expect(monitor).toMatch(
      /<div className="vf-stories-slot">\s*<ChromeBoundary name="Monitor views">\s*<MonitorHead\s/u,
    );
    expect(monitor).not.toContain("InstrumentBar");
    expect(monitor).not.toContain("BarControl");
    expect(source("godview/GodviewHeadView.tsx")).toContain('import "./godview-head.css";');
    // System control left with the bar for the palette: the frame runs it
    // through the door the overlay publishes, never a prop through the frame.
    expect(source("field/ChromeLayer.tsx")).toMatch(
      /case "system-control":\s*runSystemControl\(\);/,
    );
    expect(source("godview/GodviewOverlay.tsx")).toContain("publishSystemControlDoor(");
    expect(monitor).not.toContain("tuningOpen");
    expect(monitor).not.toContain("onToggleTuning");
    const preview = source("design-system/GodviewPreview.tsx");
    expect(preview).toMatch(/<GodviewMonitor\s/u);
    expect(preview).not.toContain("GodviewHeadView");
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(/vf-stor(?:y|ies)/);
    const walk = (relativeDir: string): string[] =>
      readdirSync(join(PACKAGE_ROOT, "src", relativeDir), { withFileTypes: true }).flatMap(
        (entry) =>
          entry.isDirectory()
            ? walk(`${relativeDir}/${entry.name}`)
            : /\.tsx?$/.test(entry.name)
              ? [`${relativeDir}/${entry.name}`]
              : [],
      );
    for (const module of walk("design-system")) {
      expect(source(module), module).not.toMatch(/vf-stor(?:y|ies)/);
      expect(source(module), module).not.toMatch(/from "[^"]*\/GodviewHeadView"/);
    }
  });

  it("stands Settings → History's and Settings → Sparks' plates on the shipping views over fixture readings — never their markup or CSS (HR-V4)", () => {
    // HR-V4 (2026-11-28): each page is its shipping view over its shipping model of a fixture reading
    // (`account-fixtures.ts`: `index.bulks` and `compose.sparks.history` in the seams' shapes); no plate draws a page
    // class of its own, and no catalog sheet styles one
    const sparks = source("design-system/SparksSettingsPreview.tsx");
    expect(sparks).toMatch(/<SparksSettingsView\s/u);
    expect(sparks).toContain('from "../panels/SparksSettings"');
    expect(sparks).toContain("sparksPageOf(");
    expect(sparks).not.toMatch(/vf-sparks-settings/u);
    const surfaces = source("design-system/sections/SurfacesSection.tsx");
    expect(surfaces).toMatch(/<HistorySettingsView\s/u);
    expect(surfaces).toContain("historySettingsOf(");
    expect(surfaces).toMatch(/<SparksSettingsPreview\s/u);
    expect(surfaces).not.toMatch(/vf-(?:history|sparks)-settings/u);
    // the Settings → History fixture lives with the catalog's fixtures, not inline in a section
    expect(surfaces).not.toContain("IndexBulksResult.parse(");
    expect(source("design-system/account-fixtures.ts")).toContain(
      "export const FIXTURE_HISTORY_BULKS = IndexBulksResult.parse(",
    );
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(/^\.vf-(?:history|sparks)-settings/mu);
  });

  it("stands Settings → Storage's plates on the shipping views over fixture readings — never their markup or CSS (2026-12-19)", () => {
    // DESIGN.md §8 "Settings → Storage": the page and each part's page are their shipping views over the shipping
    // model of fixture readings in the contract's shapes (`storage-settings-fixture.ts`); no plate draws a page class
    // of its own, and no catalog sheet styles one
    const preview = source("design-system/StorageSettingsPreview.tsx");
    expect(preview).toMatch(/<StoragePageView\s/u);
    expect(preview).toMatch(/<StoragePartPageView\s/u);
    expect(preview).toContain('from "../panels/storage/StoragePage"');
    expect(preview).toContain("storageModelOf(");
    expect(preview).toContain("tileRowsOf(");
    expect(preview).not.toMatch(/vf-storage/u);
    const surfaces = source("design-system/sections/SurfacesSection.tsx");
    expect(surfaces).toMatch(/<StorageSettingsPreview\s/u);
    expect(surfaces).not.toMatch(/vf-storage/u);
    expect(source("design-system/storage-settings-fixture.ts")).toContain(
      "export const STORAGE_SETTINGS_FIXTURE = StorageUsageResult.parse(",
    );
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(/^\.vf-storage/mu);
    // and nothing outside the Settings chunk reaches the page: the low drive's notice clears through the frame's own
    // `storage-clear.ts`, never through panels/storage
    expect(source("frame/storage-notice.ts")).not.toMatch(/panels\/storage/u);
    expect(source("frame/storage-clear.ts")).not.toMatch(/panels\//u);
  });

  it("stands the vault's sheets' plates on the shipping views over the shipping readings of main's answers — never their markup or CSS (track VS)", () => {
    // Track VS (2026-12-19): each step of Move your vault and Export your data is its shipping view, its face read by
    // the shipping readings (`*FaceOf`) from main's answers as the contract parses them; no plate draws a sheet class
    // of its own, and no catalog sheet styles one
    const preview = source("design-system/VaultSheetsPreview.tsx");
    for (const view of ["MoveSheetView", "ExportSheetView"]) {
      expect(preview).toMatch(new RegExp(`<${view}\\s`, "u"));
      expect(preview).toContain(`from "../panels/vault-sheets/${view}"`);
    }
    expect(preview).not.toMatch(/vf-vault-sheet/u);
    const fixtures = source("design-system/vault-sheets-fixtures.ts");
    for (const reading of ["moveFaceOf(", "exportFaceOf(", "VaultResult.parse("])
      expect(fixtures).toContain(reading);
    expect(fixtures).not.toMatch(/vf-vault-sheet/u);
    expect(source("design-system/sections/SurfacesSection.tsx")).toMatch(/<VaultSheetsSpecimen\s/u);
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(/^\.vf-vault-sheet/mu);
  });

  it("stands the profiles column's plates on the shipping view and the controller's own reading — never its markup or CSS (UM-3)", () => {
    // The catalog stands in for what the stage's controller keeps (what is open, pinned, pointed
    // at) and mounts the shipping column view over the Agent Profiles fixtures, its circles read
    // by the controller's own reading. Never a column class, never a column rule; every stage's
    // column reads the profile tabs' door's usage from the same fixture's rows (R23b's count holds).
    const preview = source("design-system/ProfilesColumnPreview.tsx");
    expect(preview).toMatch(/<ProfilesColumnView\s/u);
    expect(preview).toContain('from "../godview/profiles-column/ProfilesColumn"');
    expect(preview).toContain("columnCircles(");
    expect(preview).toContain("FIXTURE_PROFILES_CONTEXT");
    expect(preview).not.toMatch(/vf-(?:profiles|bands)(?:\b|-)/u);
    // a plan's tier (DESIGN.md §8 "A plan's tier") reaches the plates as fixture data alone; the
    // badge is the shipping view's, never a catalog copy of its markup, on the column's plates or
    // Settings'
    for (const plate of [preview, source("design-system/ProfilesSettingsPreview.tsx")]) {
      expect(plate).not.toMatch(/vf-plan-tier|PlanTierMark|tierMarks/u);
    }
    expect(source("design-system/profiles-fixtures.ts")).toMatch(/\btier: \{ label: "/u);
    expect(source("godview/profiles-column/ProfilesColumn.tsx")).toMatch(
      /useMemo<ColumnCircle\[\]>\(\s*\(\) => columnCircles\(/u,
    );
    expect(source("design-system/sections/GodviewSection.tsx")).toMatch(
      /<ProfilesColumnPreview theme=\{theme\} \/>/u,
    );
    expect(source("design-system/godview-profiles-fixtures.ts")).toContain(
      "FIXTURE_PROFILES_CONTEXT.usage",
    );
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(/^\.vf-(?:profiles|bands)(?:\b|-)/mu);
  });

  it("stands the pane header's plates on the shipping buttons, cards and star — never their markup or CSS (PF-23, PF-24, SA-9)", () => {
    // The catalog stands in for what fieldd answers and lays out the deck the panes stand in. The
    // frame, the buttons, the cards, the star and the store between them are the product's, and so
    // is the way from an agent's row to a pane's words, and to the spark whose star it wears; an
    // answer goes through the contract's own parse.
    const preview = source("design-system/PaneHeaderPreview.tsx");
    for (const mounted of [
      "<PaneFrame",
      "<HeaderButtons",
      "<HeaderCards",
      "<PaneSparkView",
      "paneSparkOf(",
      "createPaneHeader(",
      "paneFrameAgents(",
      "paneFrameClocks(",
    ]) {
      expect(preview).toContain(mounted);
    }
    const fixtures = source("design-system/pane-header-fixtures.ts");
    for (const answer of ["AgentModelsResult", "AgentContextResult", "AgentSpendResult"]) {
      expect(fixtures).toContain(`${answer}.parse(`);
    }
    expect(preview).not.toMatch(
      /vf-(?:(?:header|context|spend|effort)-|pane-spark|spark-star)|<style/u,
    );
    expect(source("design-system/sections/GodviewSection.tsx")).toMatch(
      /<PaneHeaderPreview theme=\{theme\} \/>/u,
    );
    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(
      /\.vf-(?:(?:header|context|spend|effort)-|pane-spark|spark-star)/u,
    );
  });

  it("keeps the package circle's fixture an ADAPTER — fixture titles in the head's own words, never the circle's markup (HN-8, PL-D2)", () => {
    // The catalog stands in for what a host supplies — the window's view, the deck's state and
    // the head's reading of the catalog (the titles whose source is unavailable) — and mounts the
    // shipping circle over them, in the words the head says. Never the circle's classes, never a
    // stylesheet, never the reading's own door or the host.
    const fixture = source("design-system/PackageCirclePreview.tsx");
    expect(fixture).toMatch(/<PackageCircleView\s/u);
    expect(fixture).toContain("artifactsDotWords(");
    expect(fixture).not.toMatch(/className="vf-package/);
    expect(fixture).not.toContain("<style");
    expect(fixture).not.toContain("getHost");
    expect(fixture).not.toContain("useFielddClient");
    expect(fixture).not.toContain("useArtifactsDot");
    expect(fixture).not.toContain("setArtifactCatalog");
    // …and its plates MOUNTED on the page, not merely defined
    expect(catalogPageSources()).toMatch(/<PackageCirclePlate\s/u);
  });

  it("keeps the sparks' row's fixture an ADAPTER — who is pinned and whose chat stands, never the row's markup or the chat's glass (SA-6, SA-7)", () => {
    // The catalog stands in for what the window's own row reads — the sparks' list, their pins and which chat stands —
    // and mounts the shipping row over it, as wide as its own sum says, and the shipping glass with the shipping chat in
    // it. The list is one, Chat's own plate's: no star's face or status is made up here, so the star in the row and the
    // one in its chat are one spark's. Never their classes, never a stylesheet, and never the window's stores, so a plate
    // opens no chat of the window's and says no width to the page's document.
    const fixture = source("design-system/SparksRowPreview.tsx");
    expect(fixture).toMatch(/<SparksRowView\s/u);
    expect(fixture).toMatch(/<SmallChatShell\s/u);
    expect(fixture).toMatch(/<SmallChatPreview\s/u);
    expect(fixture).toContain("shownInChat(");
    expect(fixture).not.toMatch(/\b(?:seed: \d|status: "|name: ")/u);
    expect(fixture).toContain("sparksRowWidth(");
    expect(fixture).not.toMatch(/className="vf-(?:sparks?-|small-chat)/);
    expect(fixture).not.toContain("<style");
    expect(fixture).not.toContain("getHost");
    expect(fixture).not.toContain("useFielddClient");
    expect(fixture).not.toMatch(/sparks-feed|small-chat|spark-chat-door|publishSparksRowWidth/);
    expect(catalogPageSources()).toMatch(/<SparksRowPlate\s/u);
  });

  it("keeps the corner's fixture an ADAPTER — the account's and the theme's facts, never the menu's markup (FR-4)", () => {
    // The catalog stands in for what a host supplies — the account and the
    // theme's owner (main's) — and mounts the shipping Me menu and Settings →
    // Appearance over them. Never the menu's own classes, never the owner.
    const fixture = source("design-system/CornerPreview.tsx");
    expect(fixture).toContain("MeMenuView");
    expect(fixture).toContain("AppearanceSectionView");
    expect(fixture).not.toMatch(/className="vf-(?:me|ui-segmented)/);
    expect(fixture).not.toContain("<style");
    expect(fixture).not.toContain("getHost");
    expect(fixture).not.toContain("useAppTheme");
    expect(fixture).not.toContain("setAppTheme");
  });

  it("keeps the update corner's fixture an ADAPTER — main's projections through the shipping row, never the menu's markup (AU-2)", () => {
    // The catalog stands in for what the controller holds — the row's flow inside one open, main's question, a
    // refusal's line — and mounts the shipping Me menu over the shipping words: the row by `meUpdateRow`, the dot by
    // `updateWaits`. Never the menu's own classes, never the host's doors, never the controller.
    const fixture = source("design-system/UpdateCornerPreview.tsx");
    expect(fixture).toContain("MeMenuView");
    expect(fixture).toContain("meUpdateRow");
    expect(fixture).toContain("updateWaits");
    expect(fixture).not.toMatch(/className="vf-me/u);
    expect(fixture).not.toContain("<style");
    expect(fixture).not.toContain("getHost");
    expect(fixture).not.toContain("useUpdateRestart");
    expect(fixture).not.toMatch(/<MeMenu\s/u);
    const words = source("design-system/updates-settings-fixtures.ts");
    expect(words).toContain("updateCornerFixture");
  });

  it("keeps the update card's fixture an ADAPTER — main's projections, answers and doctor lines, never the card's markup (WP12d L3c-ii)", () => {
    // The catalog stands in for main: the `desktopState.update` projections, the doors' answers (the consent's words,
    // a refusal's) and the doctor's lines. The specimens mount the shipping views over them — never the card's own
    // classes, never its controller, never the host's doors.
    const fixture = source("design-system/updates-settings-fixtures.ts");
    expect(fixture).toContain("UpdateView");
    expect(fixture).toContain("UpdateConsentWords");
    expect(fixture).not.toMatch(/className=|<[A-Za-z]/u);
    expect(fixture).not.toContain("vf-profiles-confirm");
    expect(fixture).not.toContain("getHost");
    // the panel's TYPES only (the flow and the doctor's state): no view, no controller
    expect(fixture).toContain(
      'import type { UpdatesDoctorState, UpdatesFlow } from "../panels/UpdatesSection";',
    );
    expect(fixture).not.toMatch(/import \{[^}]*\} from "\.\.\/panels\/UpdatesSection"/u);
    const page = source("design-system/sections/SurfacesSection.tsx");
    expect(page).toMatch(
      /<UpdatesSectionView key=\{state\} now=\{UPDATES_FIXTURE_NOW\} \{\.\.\.updatesFixture\(state\)\} \/>/u,
    );
    expect(page).not.toMatch(/<UpdatesSection\s/u);
    expect(page).not.toMatch(/<UpdatesDoctorSection\s/u);
    // AU-3 (AU-D8 A) — the page of its own, in the shipping dialog; Your devices over the SHIPPING rows' builder,
    // never its controller (the roster is fieldd's, and the catalog has none)
    expect(page).toMatch(/activePage="updates"/u);
    expect(fixture).toContain("updateDeviceRows(");
    expect(fixture).not.toMatch(/import \{[^}]*\} from "\.\.\/panels\/UpdatesDevicesSection"/u);
    expect(page).not.toMatch(/<UpdatesDevicesSection\s/u);
  });

  it("keeps Live's plate on its fixture adapter, at the shelf's width — never the Hub's markup (HN-8)", () => {
    // The catalog stands in for what a host supplies — the product client,
    // through `frame/apps/design-system.tsx` — and gives Live the width the Apps
    // sheet gives its shelf, on Live's own island (the shipping `ShelfLiveIsland`
    // since A3, 2026-12-03), a container where its own stylesheet answers with
    // its tile form (PL-D3). The drawer that held it until HN-8 left with the
    // edges.
    const page = source("design-system/sections/SurfacesSection.tsx");
    expect(page).toMatch(/<ShelfLiveIsland>\s*<LiveAppsPreview state=\{state\} \/>/u);
    expect(page).not.toMatch(/className="vf-(?:artifact|side-panel|shelf)/u);
    expect(page).not.toContain("useVisiblePluginSurfaces");
    expect(source("design-system/styles/scenes.css")).toMatch(
      /\.vf-ds-shelf-stage \{[^}]*544px\);[^}]*padding: 12px 16px;[^}]*container-type: inline-size;/u,
    );
  });

  it("keeps the shelf's islands' plate on its own fixture adapter, at the shelf's width — the shipping MadeApps, never its markup (MA-4a; A3)", () => {
    // The catalog stands in for what a host supplies — the client's answers, the clock and the
    // image transport (`frame/apps/design-system.tsx`, beside the shipping groups) and, since A3, the apps a
    // later door hands the shelf — and stages the islands where the Hub's plate stands, at the width the Apps
    // sheet gives its shelf. Never the shelf's classes, never a stylesheet, never the window's client.
    const adapter = source("frame/apps/design-system.tsx");
    expect(adapter).toMatch(/<MadeApps\s/u);
    expect(adapter).toContain("madeAppsPreviewClient(state)");
    expect(adapter).not.toMatch(/className="vf-(?:apps|shelf)/u);
    expect(adapter).not.toContain("<style");
    expect(adapter).not.toContain("useFielddClient");
    expect(adapter).not.toContain("getHost");
    // …and its plate MOUNTED on the page, in the shelf's stage, not merely defined
    const page = source("design-system/sections/SurfacesSection.tsx");
    expect(page).toContain('from "../../frame/apps/design-system"');
    expect(page).toMatch(
      /<div className="vf-ds-shelf-stage">\s*<MadeAppsPreview state=\{state\} \/>/u,
    );
    expect(page).not.toMatch(/className="vf-apps/u);
    expect(page).not.toMatch(/<MadeApps\s/u);
  });

  it("keeps the edge tray, its catalog plates and its suite gone (HN-8) — Artifacts' doors are the head's", () => {
    // The edges left the frame (PL-D1…PL-D3; DESIGN.md §8 "Edge trays", retired; §10): no
    // notch, no sliver, no drawer. The tray's module, the catalog's plates of it and its suite
    // are gone; nothing imports or styles it; ChromeLayer mounts none and the attention stack
    // steps aside for no drawer; and the hud-flight direction only the tray wore went with it.
    expect(existsSync(join(PACKAGE_ROOT, "src", "hud", "edge-tray"))).toBe(false);
    expect(existsSync(join(PACKAGE_ROOT, "src", "design-system", "EdgesPreview.tsx"))).toBe(false);
    expect(readdirSync(join(PACKAGE_ROOT, "test"))).not.toContain("edge-tray.test.tsx");
    const walk = (dir: string): string[] =>
      readdirSync(join(PACKAGE_ROOT, "src", dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? walk(join(dir, entry.name))
          : /\.(?:css|tsx?)$/u.test(entry.name)
            ? [join(dir, entry.name)]
            : [],
      );
    for (const file of walk(".")) {
      const text = source(file);
      expect(text, file).not.toMatch(/from "[./]*(?:hud\/)?edge-tray\//u);
      expect(text, file).not.toMatch(/\.vf-edge-tray[\w-]*[^\n{]*\{/u);
      expect(text, file).not.toMatch(/className="[^"]*vf-edge-tray/u);
    }
    const chrome = source("field/ChromeLayer.tsx");
    expect(chrome).not.toMatch(/<ArtifactsTray\s/u);
    expect(chrome).not.toContain("calc(152px + 1rem)");
    expect(source("styles/base.css")).not.toContain('[data-hud-flight="right"]');
  });

  it("keeps the hand's fixture an ADAPTER — the product's own model over fixture cards, never the hand's markup (HN)", () => {
    // The catalog stands in for what a host supplies — the cards (a picture it
    // draws itself), the pointer, the clock, the window — and mounts the
    // shipping fan and faces, placed by the product's own model. Never the
    // hand's own classes, never a stylesheet, never the store, the host or the
    // controller (`<Cards` — never `CardsView`).
    const fixture = source("design-system/CardsPreview.tsx");
    expect(fixture).toMatch(/<CardsView\s/u);
    expect(fixture).toMatch(/<CardFace\s/u);
    // the CALLS, not the names (an import alone would satisfy a name)
    for (const model of ["reachLift(", "reachedIndex(", "textCardOf(", "termCardOf("])
      expect(fixture).toContain(model);
    expect(fixture).toMatch(/raised \? layoutRaised : layoutCards/u);
    // SP-1d: the reach in Chat is the product's own, never its 20 copied
    expect(fixture).toMatch(/reach=\{[^}]*CHAT_REACH/u);
    expect(fixture).not.toMatch(/(?:lift|band): \d/u);
    expect(fixture).not.toMatch(/className="[^"]*vf-cards?(?:-|\b)/u);
    expect(fixture).not.toContain("<style");
    for (const door of [/\bgetHost\b/u, /\bcardsStore\b/u, /\buseCards\b/u, /<Cards\s/u])
      expect(fixture).not.toMatch(door);
    // item 403 (§5 "the press"): the plates wear the press's print by the shipping hook, handed the page's theme as a
    // host hands the product its own — never the theme's owner — and mounted with the hand's plates
    expect(fixture).toContain("usePrintedStockFor(dark)");
    expect(fixture).not.toMatch(/\buse(?:App)?Theme\b/u);
    expect(source("design-system/sections/ChromeSection.tsx")).toMatch(
      /<CardsPress dark=\{dark\} \/>\s*<div className="vf-ds-cards-plates">/u,
    );
  });

  it("keeps the selection bar's fixture an ADAPTER — the product's own model over fixture selections, never the bar's markup (DK-11)", () => {
    // The catalog stands in for what a host supplies — the desk's anchor (a box on the plate) and the selection's
    // facts — and mounts the shipping bar over them, its cells and rows read by the product's own model. Never the
    // bar's own classes, never a stylesheet, never the desk's doors or the host.
    const fixture = source("design-system/SelectionBarPreview.tsx");
    expect(fixture).toContain("SelectionBarView");
    // the CALLS, not the names (an import alone would satisfy a name) — DK-12: the tools in hand's too; IK: the words
    // bar's, its cells read from fixture words acts by the product's own `wordsCells`
    // (V5b: and the words' More's rows by its own `wordsMenuGroups`)
    for (const model of [
      "barCells(",
      "menuGroups(",
      "choiceGroups(",
      "handCells(",
      "handMenu(",
      "wordsCells(",
      "wordsMenuGroups(",
    ])
      expect(fixture).toContain(model);
    expect(fixture).not.toMatch(/className="vf-bar/);
    expect(fixture).not.toContain("<style");
    // the doors a host holds, and the controller (`<SelectionBar` — never `SelectionBarView`)
    for (const door of [/\bgetHost\b/, /\bcurrentDesk\b/, /\bpublishDesk\b/, /<SelectionBar\s/]) {
      expect(fixture).not.toMatch(door);
    }
  });

  it("keeps the pegboard's fixture an ADAPTER — the product's model over a fixture tray, never its markup (DK-13)", () => {
    // The board is the desk's (drawn on the GPU); the catalog stands a plain board in where it lies and mounts the
    // shipping chrome over a fixture anchor, placed and filled by the product's own model — never the pegboard's own
    // classes, never a stylesheet, never the desk's doors or the controller.
    const fixture = source("design-system/PegboardPreview.tsx");
    expect(fixture).toMatch(/<PegboardView\s/u);
    // BD-2: the header band placed by the product's own model
    for (const model of ["placeBand(", "filterOptions("]) expect(fixture).toContain(model);
    expect(fixture).not.toMatch(/className="vf-pegboard/u);
    expect(fixture).not.toContain("<style");
    for (const door of [/\bgetHost\b/u, /\bcurrentDesk\b/u, /\bpublishDesk\b/u, /<Pegboard\s/u])
      expect(fixture).not.toMatch(door);
  });

  it("keeps the peers' fixture an ADAPTER — the product's model over fixture peers, never their markup (DK-16)", () => {
    // The arrows and chips are the shipping views; the catalog stands in what a host supplies — a camera and the room's
    // names — and places them by the product's own model. Never the peers' own classes, never a stylesheet, never the
    // desk's doors, the presence session or the controller.
    const fixture = source("design-system/PeersPreview.tsx");
    expect(fixture).toMatch(/<PeersLayerView\s/u);
    expect(fixture).toMatch(/<PeerCursorView\s/u);
    for (const model of ["arrowBoxAt(", "peerLabel("]) expect(fixture).toContain(model);
    expect(fixture).not.toMatch(/className="vf-peer/u);
    expect(fixture).not.toContain("<style");
    for (const door of [
      /\bgetHost\b/u,
      /\bcurrentDesk\b/u,
      /\busePresencePeers\b/u,
      /<PeersOnTheMat\s/u,
    ])
      expect(fixture).not.toMatch(door);
  });

  it("keeps the at-work mark's fixture an ADAPTER — the product's model and placements over fixture rows, never its markup (item 550)", () => {
    // The strokes, stickers, chips and names are the shipping view; the catalog stands in what the desk supplies — an
    // object's frame through a fixture camera, the rows the feed would carry, the statuses Chat's list would hold —
    // and marks and places them by the product's own model, placements and words. Its live plate lays the fixture on a
    // desk of its own (`DeskPreview`) through the shipping keeper and pass, its board the fixture's (GP-6e,
    // 2026-12-04). Never the mark's own classes, never a stylesheet, never the product desk's doors, the store the
    // applier feeds, Chat's list or the controller.
    const fixture = source("design-system/AtWorkPreview.tsx");
    expect(fixture).toMatch(/<AtWorkView\s/u);
    for (const model of [
      "stepAtWork(",
      "screenFrameOf(",
      "atWorkShapeOf(",
      "atWorkPlacementsOf(",
      "atWorkNamesOf(",
      "atWorkChipOf(",
      "createAtWorkLayer(",
      "createAtWorkDesk(",
      "atWorkHostPass",
      "<DeskPreview",
    ])
      expect(fixture).toContain(model);
    expect(fixture).not.toMatch(/className="vf-atwork/u);
    expect(fixture).not.toContain("<style");
    for (const door of [
      /\bgetHost\b/u,
      /\bcurrentDesk\b/u,
      /\bpublishDesk\b/u,
      /\buseAtWorkBoard\b/u,
      /\batWorkStore\b/u,
      /\bsparkEntryNow\b/u,
      /\buseSparksReading\b/u,
      /\bsubscribeDesk\b/u,
      /<AtWorkOnTheMat\s/u,
    ])
      expect(fixture).not.toMatch(door);
  });

  it("keeps the live-surface fixture an ADAPTER — a host, never a painter (DT-2b-2)", () => {
    // The temptation for a widget whose pixels need a privileged producer is to
    // draw convincing ones. The catalog is held to supplying what a HOST
    // supplies — a transport, a pool, a ticket, frames — and to owning no
    // painting: a second canvas here would be a replica of the shipping view,
    // drifting from it the moment either changed.
    const section = source("design-system/sections/LiveSurfacesSection.tsx");
    expect(section).toContain("LiveSurfaceView");
    expect(section).not.toContain("<canvas");
    // A CALL, not a mention: the section's own prose names the view's
    // `drawImage` path, and a bare substring match would forbid explaining it.
    expect(section).not.toMatch(/drawImage\s*\(/);
    expect(section).not.toContain("<style");
    // The ACQUIRER releases (03·A C-3): a section mounts and unmounts, and a
    // claim it forgot would hold an attachment for the life of the tab.
    expect(section).toMatch(/\.release\(\)/);
    expect(section).toMatch(/\.dispose\(\)/);
    // And the fixture host stays OUT of the catalog tree on purpose: it needs
    // the real `@vibefield/live-surfaces` transport (the attachment class has
    // private fields, so no structural fake can reach `LiveSurfacePresentation`),
    // which the cross-package door rule below forbids inside design-system/.
    expect(source("surfaces/fixture/fixture-surface-host.ts")).toContain(
      "LiveSurfaceRendererTransport",
    );
  });

  it("keeps cross-package catalog composition on design-system doors", () => {
    // The catalog composes another workspace package only through its stated
    // doors — the design-kit foundation, contracts types, or the package's own
    // `/design-system` fixture-adapter entry (docs/UI_SYSTEM.md
    // §Catalog fidelity). Any other internal path would let
    // the catalog quietly grow a private copy of a package's seam, which is the
    // replica rule's failure mode arriving through the import graph.
    // The `@vibefield` npm scope is shared since RL5 (RD-5a, 2026-10-14): rosetta's
    // published packages (and puppeteer's, when they go exact) are siblings under
    // it, not workspace packages, so this rule does not read them — the catalog's
    // History plates take the room's own fixtures, as they did as `@rosetta/room`.
    const publishedSibling = (specifier: string): boolean =>
      /^@vibefield\/(?:rosetta|puppeteer)-/.test(specifier);
    const allowedDoor = (specifier: string): boolean =>
      specifier === "@vibefield/contracts" ||
      specifier === "@vibefield/design-kit" ||
      specifier.startsWith("@vibefield/design-kit/") ||
      /^@vibefield\/[^/]+\/design-system$/.test(specifier);
    const offenders: string[] = [];
    const visit = (relativeDir: string): void => {
      for (const entry of readdirSync(join(PACKAGE_ROOT, "src", relativeDir), {
        withFileTypes: true,
      })) {
        const relativePath = `${relativeDir}/${entry.name}`;
        if (entry.isDirectory()) {
          visit(relativePath);
        } else if (/\.tsx?$/.test(entry.name)) {
          for (const match of source(relativePath).matchAll(/from\s+"(@vibefield\/[^"]+)"/g)) {
            const specifier = match[1] ?? "";
            if (publishedSibling(specifier)) continue;
            if (!allowedDoor(specifier)) offenders.push(`${relativePath} → ${specifier}`);
          }
        }
      }
    };
    visit("design-system");
    expect(offenders).toEqual([]);
  });

  it("mounts production views instead of the retired catalog replicas", () => {
    const page = catalogPageSources();
    const onboarding = source("design-system/OnboardingPreview.tsx");
    const swarmBodies = source("design-system/SwarmBodiesPreview.tsx");
    const groundWorkbench = source("design-system/CanvasGroundWorkbench.tsx");
    const groundPreview = source("design-system/DeskPreview.tsx");
    const paneFrame = source("design-system/PaneFramePreview.tsx");
    const paneHeader = source("design-system/PaneHeaderPreview.tsx");
    const paneLauncher = source("design-system/PaneLauncherPreview.tsx");
    const switchScene = source("design-system/SwitchPreview.tsx");
    const viewFrame = source("design-system/ViewFramePreview.tsx");
    const line = source("design-system/ComposerLinePreview.tsx");
    const head = source("design-system/HeadPreview.tsx");
    const palette = source("design-system/CommandPalettePreview.tsx");
    const corner = source("design-system/CornerPreview.tsx");
    const updateCorner = source("design-system/UpdateCornerPreview.tsx");
    const cards = source("design-system/CardsPreview.tsx");
    const history = source("design-system/HistoryPreview.tsx");
    const bar = source("design-system/SelectionBarPreview.tsx");
    const pegboard = source("design-system/PegboardPreview.tsx");
    const peers = source("design-system/PeersPreview.tsx");
    const atWork = source("design-system/AtWorkPreview.tsx");
    const peek = source("design-system/PeekPreview.tsx");
    const profileMenu = source("design-system/PaneProfileMenuPreview.tsx");
    const catalog = `${profileMenu}\n${atWork}\n${peers}\n${pegboard}\n${bar}\n${history}\n${peek}\n${corner}\n${updateCorner}\n${cards}\n${page}\n${onboarding}\n${swarmBodies}\n${groundWorkbench}\n${groundPreview}\n${paneFrame}\n${paneHeader}\n${paneLauncher}\n${switchScene}\n${viewFrame}\n${line}\n${head}\n${palette}`;
    for (const productionView of [
      "LiveAppsPreview",
      "CommandPalettePreview",
      "CommandPaletteView",
      "GodviewPreview",
      "LoadingVeilView",
      "SettingsDialog",
      "MeMenuView",
      "SwitchSceneView",
      "FacePicker",
      "UserFaceView",
      // DK-13 — the scenes' board: the pegboard's chrome over the desk's drawer's stand-in (the old
      // Objects sheet, `WidgetTrayFrame`, deleted with its island's state — R21)
      "StageBoard",
      "OnboardingConnectPaneView",
      "OnboardingDerivingPaneView",
      "OnboardingFieldPaneView",
      "OnboardingSettingUpPaneView",
      "OnboardingUsersPaneView",
      "OnboardingWelcomeBackPaneView",
      "OnboardingWelcomePaneView",
      "WizardShellView",
      // FG-6 — the first run's glass stands on the field's own layer, over its still
      "FieldLayer",
      "SwarmBodiesPreview",
      "swarmMonitorView",
      "CanvasGroundWorkbench",
      // the ground specimen mounts the desk through the field's own layer (DK-3)
      "DeskPreview",
      "fieldDeskLayer",
      // DK-3 — when the desk can't draw: the stage's card and the status line's banner
      "DeskUnavailableView",
      "StatusLineView",
      // CP-3 — an agent's notify on the line, said through the window's own notice, never a copy of its words
      "needsNoticeStatus",
      "LiveSurfaceView",
      "PaneFramePreview",
      "PaneFrameChrome",
      // PF-23, PF-24 — the pane header's three buttons and the card each opens
      "PaneHeaderPreview",
      "HeaderButtons",
      "HeaderCards",
      "PaneLauncherPreview",
      "PaneLauncherChrome",
      // One Frame FR-1 — the view frame: the track, the cover, History's room
      "ViewFramePreview",
      "ViewsTrackView",
      "ViewCoverView",
      // AR-8c — History: the shipping view over the room package's fixtures,
      // in every state the host owns, and the line's Resume live for a choice
      "HistoryPreview",
      "HistoryRoomView",
      "HistoryResumePlate",
      // …and its search, the frame's Peek (2026-10-08): the shipping
      // controller over a fixture port drawn from the same room demo
      "PeekPlate",
      "Peek",
      // …and the two faces before the room, as they ship (2026-10-04)
      "HistoryOpeningState",
      "HistoryOpenFailedState",
      // One Frame FR-2, LN-D1 — the line: its view, the plates (the snapshot's
      // states among them), and the live line on its real controller with
      // fixture doors
      "ComposerLinePlate",
      "ComposerLineView",
      // One Frame FR-3 — the head: its view, a plate per state, and the live
      // head on its real controller over fixture doors (the file pill, the
      // breadcrumbs and the − % + pill retired into it)
      "HeadPlate",
      "HeadView",
      "HeadLive",
      // One Frame FR-4 — the corner: the Me menu above the line with Theme, a
      // plate per Theme it holds, and Settings → Appearance, the same setting
      "CornerPlate",
      "AppearancePlate",
      "AppearanceSectionView",
      // HN — the hand: the shipping fan and faces over fixture cards, a plate per
      // state and the six faces (the left edge's clipboard retired into it)
      "CardsPlate",
      "CardsView",
      "CardFacesPlate",
      "CardFace",
      // DK-11 — the desk's selection bar over fixture selections, and grown into its menu
      "SelectionBarPlate",
      "SelectionBarView",
      // BP mend 2 — the badge's list (a pane's browser profile) over a fixture door, standing open on its plate
      "PaneProfileMenuPlate",
      "PaneProfileMenu",
      "profileMenuFixtureDoor",
      // DK-12 — the same bar as the tools in hand, over the four specimens' fixture hands
      "HandPlate",
      // IK — the same bar over the selected words, its words' row and a choice act's row of choices
      "WordsPlate",
      // DK-13 — the pegboard's chrome over a fixture tray, placed by the product's own model
      "PegboardPlate",
      "PegboardView",
      "placeBand",
      "filterOptions",
      // DK-16 — the peers on the mat over fixture peers, placed by the product's own model
      "PeersPlate",
      "PeersLayerView",
      "PeerCursorView",
      "arrowBoxAt",
      "peerLabel",
      // item 550 — at work on the mat over fixture rows, marked and placed by the product's own model
      "AtWorkPlate",
      "AtWorkLivePlate",
      "AtWorkView",
      "atWorkShapeOf",
      "atWorkPlacementsOf",
      "atWorkChipOf",
      // WP12d (L3c-ii) — Settings › General's update card and Settings › Diagnostics' updater block, over fixtures;
      // AU-3 — the card became Settings → Updates, Your devices under it
      "UpdatesSectionView",
      "UpdatesDoctorView",
      "UpdatesDevicesView",
      // AU-2 — the corner's update: the face's dot and the open menu's row, over the shipping words
      "UpdateFacePlate",
      "UpdateMenuPlate",
      "meUpdateRow",
    ]) {
      expect(catalog).toContain(productionView);
    }
    // …and the line's and the head's own controllers, live on fixture doors —
    // the elements, not the views' names they prefix.
    expect(catalog).toMatch(/<Composer\s/u);
    expect(catalog).toMatch(/<Head\s/u);
    // …and the corner's plates MOUNTED on the page, not merely defined (FR-4).
    // (The edges' plates retired with the edges at HN-8; the Hub's plate is
    // the shelf's, above.)
    expect(page).toMatch(/<CornerPlate\s/u);
    expect(page).toMatch(/<AppearancePlate\s/u);
    // …and the hand's plates and faces (HN)
    expect(page).toMatch(/<CardsPlate\s/u);
    expect(page).toMatch(/<CardFacesPlate\s/u);
    // …and the selection bar's plates mounted (DK-11), its words bar's (IK), and the pegboard's (DK-13).
    expect(page).toMatch(/<SelectionBarPlate\s/u);
    // …and the badge's list's (BP mend 2)
    expect(page).toMatch(/<PaneProfileMenuPlate\s/u);
    expect(page).toMatch(/<WordsPlate\s/u);
    expect(page).toMatch(/<PegboardPlate\s/u);
    // …and the peers' plates (DK-16)
    expect(page).toMatch(/<PeersPlate\s/u);
    // …and the at-work plates, the DOM form's and the GL layer's live one (item 550)
    expect(page).toMatch(/<AtWorkPlate\s/u);
    expect(page).toMatch(/<AtWorkLivePlate\s/u);
    // …and the line's plates (LN-D1), the line's own view on each
    expect(page).toMatch(/<ComposerLinePlate\s/u);
    // …and the update card and the updater block mounted in the shipping dialog (WP12d L3c-ii)
    expect(page).toMatch(/<UpdatesSectionView\s/u);
    expect(page).toMatch(/<UpdatesDoctorView\s/u);
    expect(page).toMatch(/<UpdatesDevicesView\s/u);
    // …and the corner's update, the face and the open menu (AU-2)
    expect(page).toMatch(/<UpdateFacePlate\s/u);
    expect(page).toMatch(/<UpdateMenuPlate\s/u);
    // …and the board risen behind the line in both scenes that raise Objects (the playground, the view frame's stage)
    expect(page).toMatch(/<StageBoard\s/u);
    expect(viewFrame).toMatch(/<StageBoard\s/u);
    // …and History's plates mounted on the page in each state the host owns
    // (AR-8c): the room, a choice with Resume live, unavailable, before its past
    // (HR-V3, 2026-11-28: History has no gate, so the plate is no longer a
    // consent; the glass stands while no session is listed, HR-D9), the offer and
    // the update row at the room's head.
    expect(page).toMatch(/<HistoryPreview state="room"/u);
    expect(page).toMatch(/<HistoryResumePlate\s/u);
    // …and a choice that runs here, the line's create saying Jump to (P3)
    expect(page).toMatch(/<HistoryResumePlate live\s/u);
    expect(page).toMatch(/<PeekPlate state="closed"/u);
    expect(page).toMatch(/<PeekPlate state="open"/u);
    expect(page).toMatch(/<HistoryPreview state="unavailable"/u);
    expect(page).toMatch(/<HistoryPreview state="before"/u);
    expect(page).toMatch(/<HistoryPreview state="offer"/u);
    expect(page).toMatch(/<HistoryPreview state="update"/u);
    // …and the faces before the room (2026-10-04): opening, could not open.
    expect(page).toMatch(/<HistoryOpeningState\s*\/>/u);
    expect(page).toMatch(/<HistoryOpenFailedState\s/u);

    // The Settings specimen's Appearance page was a replica the product never
    // had (a system-appearance switch, an interface scale); it is the shipping
    // view now (FR-4).
    expect(page).not.toContain("Use system appearance");
    expect(page).not.toContain("Interface scale");
    for (const retiredReplica of [
      "vf-ds-artifact-panel",
      "vf-ds-file-island",
      "vf-ds-godview-stage",
      "vf-ds-palette-results",
      "vf-ds-settings-demo",
      "vf-ds-tray-island",
    ]) {
      expect(page).not.toContain(retiredReplica);
    }
  });

  it("keeps visual experimentation in Studio and the product appearance stable", () => {
    const boot = source("boot/BootRoot.tsx");
    const field = source("field.tsx");
    const stage = source("field/CanvasStage.tsx");
    const workbench = source("design-system/CanvasGroundWorkbench.tsx");

    expect(boot).not.toContain("VisualTweak");
    expect(boot).not.toContain("dev-tweaks");
    expect(field).not.toContain("VisualTweak");
    expect(field).toContain("effectiveProductAppearance");
    expect(field).toContain("productAppearanceCssVariables(effectiveAppearance, dark)");
    // DK-3 (the host swap): the stage mounts ICE's desk with the field's own layer,
    // and the appearance document's GRID half no longer reaches it — the desk's
    // grid is the layer's (the mat, rulers at 60; DESIGN.md §2.1's erratum), so the
    // 0.11 magnet projection the field once handed the ground has no consumer.
    expect(stage).toMatch(/<Desk\s+engine=\{ce\}\s+layer=\{layer\}/u);
    expect(stage).toContain("fieldDeskLayer(");
    // DK-16: the room's other people are the desk's child — in its own box, under its engine — while it draws;
    // item 550: and before them, who is at work on the board's objects
    expect(stage).toMatch(
      /<Desk[^>]*>\s*<AtWorkOnTheMat\s+drawing=\{drawing\}\s+docId=\{docId\}\s*\/>\s*<PeersOnTheMat\s+drawing=\{drawing\}\s*\/>\s*<\/Desk>/u,
    );
    expect(field).not.toContain("canvasGridConfig(");
    expect(workbench).toContain("ProductAppearance");
    expect(workbench).not.toContain("useState");
  });

  it("keeps the Vitals plates an ADAPTER — the shipping view over fixture readings, never its markup or CSS (track VT)", () => {
    const preview = source("design-system/VitalsPreview.tsx");
    expect(preview).toContain('import { VitalsView } from "../vitals/VitalsView";');
    expect(preview).toContain("<VitalsView");
    // the plate sizes the view; it draws nothing of the view's own
    expect(preview).not.toContain("vf-vitals__");
    expect(preview).not.toContain("<svg");
    for (const sheet of ["scenes.css", "catalog-shell.css", "foundations.css", "tweaks.css"]) {
      expect(source(`design-system/styles/${sheet}`), sheet).not.toMatch(/\.vf-vitals\b/);
    }
    // the fixture is readings, made by arithmetic: no clock and no randomness, so a plate is the same every run
    const fixtures = source("design-system/vitals-fixtures.ts");
    expect(fixtures).not.toMatch(/Date\.now|Math\.random|new Date\(\)/);
    // the window is not the product: its entry mounts no desk and imports none of the product's rooms
    const mount = source("vitals/mount.tsx");
    for (const line of mount.split("\n").filter((entry) => entry.startsWith("import "))) {
      expect(line, line).toMatch(
        /react-dom\/client|design-kit\/tokens\.css|"\.\/vitals|"\.\/Vitals"/,
      );
    }
  });

  it("keeps static component styling out of embedded style tags", () => {
    for (const component of [
      "boot/BootRoot.tsx",
      "hud/CommandPalette.tsx",
      "frame/cards/Cards.tsx",
      "frame/cards/CardsView.tsx",
      "frame/cards/CardFace.tsx",
      "hud/LoadingVeil.tsx",
      "boot/onboarding/wizard-ui.tsx",
      "godview/GodviewMonitor.tsx",
      "godview/GodviewHeadView.tsx",
      "frame/ViewFrame.tsx",
      "frame/ViewsTrack.tsx",
      "frame/ViewCover.tsx",
      "history/HistoryRoomView.tsx",
      "history/HistoryView.tsx",
      "frame/Peek.tsx",
      "frame/PeekView.tsx",
      "frame/PackageCircle.tsx",
      "frame/PackageCircleView.tsx",
      // SA-2 — the star that takes a press
      "frame/SparkStarButton.tsx",
      // SA-6 — the pinned sparks at the head's right end
      "frame/sparks/SparksAnywhere.tsx",
      "frame/sparks/SparksRowView.tsx",
      // SA-7 — the glass a spark's chat stands in, hung from it
      "frame/sparks/SmallChatShell.tsx",
      "frame/cards/CarriedCardLayer.tsx",
      "frame/Composer.tsx",
      "frame/ComposerLine.tsx",
      "frame/Head.tsx",
      "frame/HeadView.tsx",
      "account/MeMenu.tsx",
      "panels/AppearanceSection.tsx",
      "panels/UpdatesSection.tsx",
      "panels/UpdatesDevicesSection.tsx",
      "field/desk/bar/SelectionBar.tsx",
      "field/desk/bar/SelectionBarView.tsx",
      "field/desk/bar/KindGlyph.tsx",
      "frame/StatusLine.tsx",
      "field/desk/pegboard/Pegboard.tsx",
      "field/desk/pegboard/PegboardView.tsx",
      "field/desk/peers/PeersOnTheMat.tsx",
      "field/desk/peers/PeersView.tsx",
      // item 550 — at work on the mat
      "field/desk/at-work/AtWorkOnTheMat.tsx",
      "field/desk/at-work/AtWorkView.tsx",
      // SP-1b — Chat
      "chat/ChatView.tsx",
      "chat/ChatPanelView.tsx",
      // SA-7 — a spark's thread under its head
      "chat/spark-thread.tsx",
      "chat/ThreadBodyView.tsx",
      // SA-7 — a spark's chat over any view
      "chat/SmallChatView.tsx",
      // SP-1d — the thread (its pane and the pane's view retired at TH-1)
      "chat/ThreadItemsView.tsx",
      // TH-1 — the thread's flow
      "chat/ThreadFlowView.tsx",
      // HR-V5 — the thread in the shared view, and what VibeField draws in its places
      "chat/ThreadConversation.tsx",
      "chat/thread-slots.tsx",
      "chat/thread-chunk.tsx",
      // CP-3 — the needs-you card
      "chat/NeedsCardView.tsx",
      // track ES — the night, and the one starter it shares with the hello
      "chat/ChatEmptyView.tsx",
      "chat/ChatStarter.tsx",
      // SP-1e2 — the crew card
      "chat/CrewCardView.tsx",
      // SA-14 — a spark's name in a head, and its profile
      "chat/SparkName.tsx",
      "chat/SparkProfileCard.tsx",
      // SP-1d — Chat's composer
      "chat/ChatComposer.tsx",
      "chat/ChatComposerView.tsx",
      // SP-1c — the New spark sheet
      "chat/NewSparkSheet.tsx",
      "chat/NewSparkSheetView.tsx",
      // UM-3 — Godview's profiles column
      "godview/profiles-column/BandsCircle.tsx",
      "godview/profiles-column/ProfilesColumn.tsx",
      "godview/profiles-column/ProfilesColumnView.tsx",
      "godview/profiles-column/ProfilePopoverView.tsx",
      // the effort control, which the pane header's card and the New spark sheet share
      "components/effort-control/EffortControl.tsx",
      "components/effort-control/EffortDots.tsx",
      "components/effort-control/EffortWord.tsx",
      "godview/pane-header/ContextCard.tsx",
      "godview/pane-header/HeaderBubble.tsx",
      "godview/pane-header/HeaderButtons.tsx",
      "godview/pane-header/HeaderCards.tsx",
      "godview/pane-header/HeaderWay.tsx",
      "godview/pane-header/ModelCard.tsx",
      "godview/pane-header/SpendCard.tsx",
      "godview/pane-header/SpendPicture.tsx",
      "godview/pane-header/WindowBar.tsx",
      // SA-9 — the spark that started a pane's agent
      "godview/pane-spark/PaneSpark.tsx",
      // track VT — the Vitals window
      "vitals/Vitals.tsx",
      "vitals/VitalsView.tsx",
    ]) {
      expect(source(component)).not.toContain("<style");
    }
  });

  it("keeps colocated production CSS on semantic tokens", () => {
    for (const stylesheet of [
      "account/FacePicker.css",
      "account/MeMenu.css",
      "account/door/door.css",
      "boot/boot.css",
      "boot/onboarding/wizard-ui.css",
      "setup/setup-sheet.css",
      "setup/history-consent.css",
      // HR-V3 — History's card before its past (was its consent slot) and History's head, the offer row
      "history/history-card.css",
      "history/history-offer.css",
      "hud/CommandPalette.css",
      "frame/cards/card.css",
      "frame/cards/cards.css",
      "frame/cards/inspect/inspect.css",
      "frame/cards/paper-card.css",
      "godview/pane-card/pane-card.css",
      "hud/LoadingVeil.css",
      "hud/PluginSurfaceSlot.css",
      "panels/devices.css",
      "panels/settings.css",
      // HR-V4 — the question box Settings → History and Settings → Sparks share, and Settings → Sparks' own sheet
      "panels/settings-ask.css",
      "panels/sparks-settings.css",
      // Settings → Storage and its parts' pages (DESIGN.md §8, 2026-12-19)
      "panels/storage/storage-page.css",
      // track VS — the vault's sheets: Move your vault, Export your data
      "panels/vault-sheets/vault-sheets.css",
      "panels/terminal/terminal-settings.css",
      "godview/deck-zoom.css",
      "godview/godview-head.css",
      "frame/view-frame.css",
      "history/history-room-view.css",
      "history/history-room-glass.css",
      // SG-D2 (a) — the session act's sizes over the room's act slot
      "history/history-room-acts.css",
      "field/desk/cover-still.css",
      "frame/composer.css",
      "frame/head.css",
      "frame/menu.css",
      "frame/status-line.css",
      "frame/peek.css",
      "frame/package-circle.css",
      "frame/spark-star.css",
      "frame/sparks/sparks-row.css",
      "frame/sparks/small-chat-shell.css",
      "frame/cards/carried.css",
      "field/desk/bar/selection-bar.css",
      "field/desk/pegboard/pegboard.css",
      "field/desk/peers/peers.css",
      "field/desk/at-work/at-work.css",
      "chat/chat.css",
      // track ES: the night (`ChatEmptyView`) and the one starter it shares with the hello (`ChatStarter`)
      "chat/chat-empty.css",
      "chat/chat-starter.css",
      "chat/thread-flow.css",
      // HR-V5: the thread in the shared view, its slots' state and the view's tokens
      "chat/thread-slots.css",
      "chat/thread-conversation.css",
      "chat/chat-composer.css",
      "chat/new-spark-sheet.css",
      "chat/needs-card.css",
      "chat/crew-card.css",
      // SA-14: a spark's name in a head, and the profile under it
      "chat/spark-profile.css",
      // SA-7: a spark's chat over any view
      "chat/small-chat.css",
      "godview/profiles-column/profiles-column.css",
      "components/effort-control/effort-control.css",
      "godview/pane-header/context-card.css",
      "godview/pane-header/model-card.css",
      "godview/pane-header/pane-header.css",
      "godview/pane-header/spend-card.css",
      // SA-9 — the spark that started a pane's agent
      "godview/pane-spark/pane-spark.css",
      // track VT — the Vitals window
      "vitals/vitals.css",
    ]) {
      expect(source(stylesheet), stylesheet).not.toMatch(/#[\da-f]{3,8}\b/i);
    }
  });

  it("keeps the at-work mark's code and stylesheet free of colour literals of any spelling — its inks are tokens' and the toolkit's (item 550)", () => {
    // DESIGN.md first (§2.9's neutral pearl, §2.10's starlight, §5's casts), projected into tokens.css, read from the
    // root (`readAtWorkInks`, `atWorkShaderColours`) once per theme; a project's ink is the view SDK's (`oklchToHex`
    // over Godview's deal). Any spelling means what it means for the Setup Assistant (item 136): no hex, no colour
    // function, and in the stylesheet no named black or white. The shader's own spelling of a colour (WGSL
    // `vec3f(…)` floats) is held by its module's row, test/at-work-shader.test.ts (the press's precedent, item 403).
    const atWork = join(PACKAGE_ROOT, "src", "field", "desk", "at-work");
    const files = readdirSync(atWork).filter((name) => /\.(?:ts|tsx|css)$/u.test(name));
    expect(files).toEqual(
      expect.arrayContaining([
        "at-work.css",
        "at-work-ink.ts",
        "at-work-layer.ts",
        "at-work-shader.ts",
        "AtWorkView.tsx",
      ]),
    );
    const offenders: string[] = [];
    for (const name of files) {
      source(`field/desk/at-work/${name}`)
        .split("\n")
        .forEach((line, index) => {
          const named =
            name.endsWith(".css") &&
            /:\s*[^;]*\b(?:black|white)\b/i.test(line.replace(/url\([^)]*\)/g, "url()"));
          if (COLOUR_LITERAL.test(line) || named) offenders.push(`${name}:${index + 1}`);
        });
    }
    expect(offenders).toEqual([]);
    expect(source("field/desk/at-work/AtWorkOnTheMat.tsx")).toContain("rootToken");
  });

  it("keeps the press's code free of hex — every colour it prints with is a token's, read from the root (item 403)", () => {
    // VF-PM's ruling (2026-11-14, 04:09Z): the press's hex leaves its code for tokens, not an exception — DESIGN.md
    // first (§5 "the press", "Its colours are tokens"), projected into tokens.css, and read from the root when it
    // prints. Its relief's and its mask's channels are data the shader reads, never a colour anyone sees, and are
    // spelled without hex too.
    const press = join(PACKAGE_ROOT, "src", "frame", "cards", "press");
    const modules = readdirSync(press).filter((name) => name.endsWith(".ts"));
    expect(modules).toContain("press-colours.ts");
    const offenders: string[] = [];
    for (const name of modules) {
      const text = source(`frame/cards/press/${name}`);
      text.split("\n").forEach((line, index) => {
        if (/#[\da-f]{3,8}\b/i.test(line)) offenders.push(`${name}:${index + 1}`);
      });
    }
    expect(offenders).toEqual([]);
    expect(source("frame/cards/press/press-colours.ts")).toContain(
      "getComputedStyle(document.documentElement)",
    );
  });

  it("holds the plugins' own styles to the kit's tokens: every --vf- name a token, read bare, and no colour literal outside one (item 564)", () => {
    // The browser pane and the simulator ship as official plugins (2026-11-19). Their dialogs and the address editor
    // write CSS in template strings that no row read: R10 holds what a plugin imports, never how it draws. So every
    // source file under plugins/*/src is read line by line (DESIGN.md §2 and §5; docs/UI_SYSTEM.md, tokens first): a
    // `--vf-` name is one tokens.css declares, and it is read bare, never `var(--vf-x, fallback)`. A plugin's DOM mounts
    // in the app's document under the kit's root, where every token stands, and a fallback could only be one theme's
    // value. And no line holds a colour literal of UA-7's spelling. The lines that do are COUNTED, each file's count
    // exact, never skipped: a kind's material is its own recipe in its palette, each colour naming its source (DESIGN.md
    // §5.1: none a DESIGN.md token yet), and a kind prints a look's ink as `rgb(…)` where it draws words.
    const allow = new Map<string, number>([
      // the pane's glass, frost, film and mirrored room (§5.1; BROWSER.md Q-10); and a browser profile's badge, its name's
      // near-white and the four lights of §2.11 the pane's shader takes as its dress (BP-S5a, 2026-11-27)
      ["browser-pane/src/theme.ts", 21],
      // a failed page's words, in the look's `notice` ink
      ["browser-pane/src/kind.ts", 1],
      // WO-5 (2026-11-27): that ink in the covered pane's committed readout's key (make-head-still.ts)
      ["browser-pane/src/head-still.gen.ts", 1],
      // the pad's paper, its sheet and its pens; the desk's highlighters and the pencil's wash its words take (IK, 2026-11-25)
      ["essential/src/comment-pad/theme.ts", 17],
      // the map's paper and the desk's pencil of the marks drawn on it (WW-1, 2026-12-06); its inks are the host's pens. And
      // its branches' hues, worked out in OKLCH (colours.ts), printed as CSS for the bar's Colour settings (OM-D6, 2026-12-16)
      ["mind-map/src/theme.ts", 3],
      // the phone's finishes, every colour a number of §5.1 "The phone's materials" (its own design.test.ts)
      ["simulator/src/theme.ts", 101],
      // a face's words, in the look's `words` ink, and that ink in each committed still's key (make-face-words.ts)
      ["simulator/src/face.ts", 1],
      // (WO-5, 2026-11-27: and the covered phone's readout's, a seventh)
      ["simulator/src/face-words.gen.ts", 7],
    ]);
    const tokens = readFileSync(join(PACKAGE_ROOT, "../design-kit/src/tokens.css"), "utf8");
    const declared = new Set([...tokens.matchAll(/(--vf-[\w-]+)\s*:/g)].map((match) => match[1]));
    const found = new Map<string, number>();
    const offenders: string[] = [];
    for (const file of pluginSourceFiles()) {
      readFileSync(join(REPO_ROOT, "plugins", file), "utf8")
        .split("\n")
        .forEach((line, index) => {
          const at = `${file}:${index + 1}`;
          for (const [, name = ""] of line.matchAll(/(--vf-[\w-]+)/g)) {
            if (!declared.has(name)) offenders.push(`${at} ${name} is no token`);
          }
          for (const [, name = ""] of line.matchAll(/var\(\s*(--vf-[\w-]+)\s*,/g)) {
            offenders.push(`${at} ${name} has a fallback`);
          }
          if (COLOUR_LITERAL.test(line)) {
            if (allow.has(file)) found.set(file, (found.get(file) ?? 0) + 1);
            else offenders.push(`${at} a colour literal`);
          }
        });
    }
    expect(offenders).toEqual([]);
    expect(Object.fromEntries(found)).toEqual(Object.fromEntries(allow));
  });

  it("gives the chrome slot its rule — the profiles column stands at the stage's top left (AR-5b; UM-3)", () => {
    // The review's blocker (AR-5b): the slot's class had a comment and no rule, so the
    // column laid out in flow — below the clipped swarm, across the list. UM-D21: the slot
    // holds the profiles column, a 52-wide pill that hugs its circles at x 13, y 64 (the
    // head's reserve plus 8), and the claims strip starts at 79 beside it (13 + 52 + 14).
    const godview = source("godview/godview.css");
    const rule = godview.match(/^\.vf-monitor-chrome \{([^}]*)\}/m)?.[1] ?? "";
    expect(rule).toContain("position: absolute");
    expect(rule).toContain("top: calc(var(--vf-godview-head-reserve) + 8px)");
    expect(rule).toContain("left: 13px");
    expect(rule).toContain("width: 52px");
    // no fixed height: the pill hugs its circles. (UM-R-F, c6: `\b` matched between `max-` and `height:`, so the
    // guard reads a `height:` that no `-` or letter leads.)
    expect(rule).not.toMatch(/(?<![-\w])height:/u);
    // UM-R-F (c6; DESIGN.md §8 "The pill"): a column, and its room ends at the field's foot. With no deck edge the
    // stage is the deck's rest tall, so the foot is the field's gap above its own; on a stage whose deck edge moves,
    // in flow the stage already ends at the field's foot; and on the stage lent the swarm, the field's foot itself.
    expect(rule).toContain("display: flex");
    expect(rule).toContain("flex-direction: column");
    expect(rule).toContain(
      "max-height: calc(100% - var(--vf-godview-head-reserve) - 8px - var(--vf-godview-deck-field-gap));",
    );
    expect(godview).toMatch(
      /^\.vf-godview\[data-godview-deck-edge\] \.vf-monitor-chrome \{\s*max-height: calc\(100% - var\(--vf-godview-head-reserve\) - 8px\);/mu,
    );
    expect(godview).toMatch(
      /\[data-stage-allocation="full"\]\s*> \.vf-monitor-chrome \{\s*max-height: calc\(var\(--vf-godview-field-foot\) - var\(--vf-godview-head-reserve\) - 8px\);/u,
    );
    // UM-R-F's review (F3): with the terminals away the swarm's field wall stands at the panes' foot, so the room ends
    // there too, not at the rest line
    expect(godview).toMatch(
      /^\.vf-godview\[data-godview-deck-edge\]\[data-godview-deck="away"\]\s+\.vf-monitor-chrome-layer\[data-stage-allocation="full"\]\s*> \.vf-monitor-chrome \{\s*max-height: calc\(100% - var\(--vf-godview-panes-foot\) - var\(--vf-godview-head-reserve\) - 8px\);/mu,
    );
    expect(godview).toMatch(
      /^\.vf-godview\[data-godview-deck="away"\] \.vf-godview-field-wall \{\s*top: calc\(100% - var\(--vf-godview-panes-foot\)\);/mu,
    );
    // UM-R-F's review (F4): in flow, the terminals away and arrived, the stage runs to the window's foot, so the room
    // ends the panes' 8 above it; inside the cover the stage already stops at the covers' reserve. The swarm's away
    // rule names one selector more than the cover's, so it comes after it and wins on a full stage.
    expect(godview).toMatch(
      /^\.vf-godview\[data-godview-deck-edge\]\[data-godview-deck="away"\]:not\(\[data-godview-deck-motion\]\)\s+\.vf-monitor-chrome \{\s*max-height: calc\(100% - var\(--vf-godview-head-reserve\) - 8px - var\(--vf-godview-panes-foot\)\);/mu,
    );
    expect(godview).toMatch(
      /^\.vf-cover\s+\.vf-godview\[data-godview-deck-edge\]\[data-godview-deck="away"\]:not\(\[data-godview-deck-motion\]\)\s+\.vf-monitor-chrome \{\s*max-height: calc\(100% - var\(--vf-godview-head-reserve\) - 8px\);/mu,
    );
    const coverAway = godview.indexOf(
      '\n.vf-cover\n  .vf-godview[data-godview-deck-edge][data-godview-deck="away"]',
    );
    const swarmAway = godview.indexOf(
      '\n.vf-godview[data-godview-deck-edge][data-godview-deck="away"] .vf-monitor-chrome-layer',
    );
    expect(coverAway).toBeGreaterThan(-1);
    expect(swarmAway).toBeGreaterThan(coverAway);
    expect(godview).toMatch(/^\.vf-monitor-claims \{[^}]*left: 79px/m);
    // the review: at one z-index the strip, later in the DOM, painted its chips (a Retry and the approval line among
    // them, both taking clicks) over the popover's head and the cards beside the add — the column stands one over it
    expect(rule).toContain("z-index: 8");
    expect(godview).toMatch(/^\.vf-monitor-claims \{[^}]*z-index: 7;/m);
    // the slot mounts VibeField's column, behind its own boundary; puppeteer-views' usage column left the path
    const monitor = source("godview/GodviewMonitor.tsx");
    expect(monitor).toMatch(
      /<div ref=\{chromeRef\} className="vf-monitor-chrome">\s*<ChromeBoundary name="Profiles" retryKey=\{profilesRetryKey\}>\s*<ProfilesColumn\s/u,
    );
    expect(monitor).not.toContain("UsageColumn");
  });

  it("gives the work column's slot its rule — the profiles column's twin at the stage's top right, its room rule for rule (WL-1)", () => {
    // DESIGN.md §8 "Godview's work column" (2026-11-23): 13 from the stage's right edge, 52 wide at y 64, the same
    // room as the profiles slot in every state, measured and steered around as it is, behind its own boundary
    const godview = source("godview/godview.css");
    const rule = godview.match(/^\.vf-monitor-work \{([^}]*)\}/m)?.[1] ?? "";
    expect(rule).toContain("position: absolute");
    expect(rule).toContain("top: calc(var(--vf-godview-head-reserve) + 8px)");
    expect(rule).toContain("right: 13px");
    expect(rule).not.toContain("left:");
    expect(rule).toContain("width: 52px");
    expect(rule).toContain("z-index: 8");
    expect(rule).not.toMatch(/(?<![-\w])height:/u);
    // every room the profiles slot has, the work slot has: the same max-height under the same state, in the same order
    const rules = [...godview.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{([^}]*)\}/gu)];
    const rooms = (slot: string): string[] =>
      rules.flatMap(([, selector = "", body = ""]) => {
        const said = selector.replace(/\s+/gu, " ").trim();
        const room = /max-height: ([^;]+);/u.exec(body)?.[1];
        // the slot is the selector's last class; the chrome layer before it stays as said
        return said.endsWith(`.${slot}`) && room !== undefined
          ? [`${said.slice(0, -slot.length)}SLOT → ${room}`]
          : [];
      });
    expect(rooms("vf-monitor-chrome").length).toBe(6);
    expect(rooms("vf-monitor-work")).toEqual(rooms("vf-monitor-chrome"));
    // a view in flow ends at the pill's edge while the column stands; the swarm steers around it instead
    expect(godview).toMatch(
      /\.vf-godview:has\(\.vf-monitor-work > \.vf-work-column\)\s+\.vf-godview-monitor-stage:not\(\s*\[data-stage-allocation="full"\]\s*\)\s+> \.vf-monitor-view-slot \{[^}]*inset: 0 calc\(13px \+ 52px\) 0 0;/u,
    );
    const monitor = source("godview/GodviewMonitor.tsx");
    expect(monitor).toMatch(
      /<div ref=\{workRef\} className="vf-monitor-work">\s*<ChromeBoundary name="Work">\s*<WorkColumn\s/u,
    );
  });

  it("stands the stage's chrome over the CRT layers, as the head does (DESIGN.md §8 'Where the chrome stands')", () => {
    // Asked 2026-11-16: "do not overlay the scanline pattern and the vagette on top of this, it should be same level
    // as all other chrome uis". The CRT layers are 30 and come first in the root; the chrome layer and the cards
    // layer stand at that 30 after them, so over them, and under the head's 31.
    const godview = source("godview/godview.css");
    const columnCss = source("godview/profiles-column/profiles-column.css");
    expect(godview).toMatch(
      /^\.vf-godview-scanlines,\n\.vf-godview-vignette \{[^}]*z-index: 30;/mu,
    );
    const layer = godview.match(/^\.vf-monitor-chrome-layer \{([^}]*)\}/m)?.[1] ?? "";
    expect(layer).toContain("z-index: 30;");
    expect(layer).toContain("pointer-events: none;");
    expect(layer).toContain("overflow: hidden;");
    expect(columnCss).toMatch(/\n\.vf-monitor-cards \{[^}]*z-index: 30;/u);
    expect(source("godview/godview-head.css")).toMatch(/\.vf-stories-slot \{[^}]*z-index: 31;/u);
    // the scanlines and the vignette come first in the root, the chrome layer after the stage, then the cards
    const stage = source("godview/GodviewStage.tsx");
    expect(stage.indexOf('className="vf-godview-vignette"')).toBeLessThan(
      stage.indexOf("{monitor}"),
    );
    const monitor = source("godview/GodviewMonitor.tsx");
    const sectionEnd = monitor.indexOf("</section>");
    const chromeLayer = monitor.indexOf('className="vf-monitor-chrome-layer"');
    const chromeSlot = monitor.indexOf('className="vf-monitor-chrome"');
    const claims = monitor.indexOf('className="vf-monitor-claims"');
    const cards = monitor.indexOf('className="vf-monitor-cards"');
    expect(sectionEnd).toBeGreaterThan(-1);
    expect(chromeLayer).toBeGreaterThan(sectionEnd);
    expect(chromeSlot).toBeGreaterThan(chromeLayer);
    expect(claims).toBeGreaterThan(chromeSlot);
    expect(cards).toBeGreaterThan(claims);
    // a raised deck still covers the chrome: the layer ends at the deck's top edge
    expect(godview).toMatch(
      /^\.vf-godview\[data-godview-deck-edge\]:not\(\[data-godview-deck="away"\]\) \.vf-monitor-chrome-layer \{\s*clip-path: inset\(\s*0 0 max\(0px, calc\(100% - var\(--vf-godview-deck-rest\) - var\(--vf-godview-deck-shift, 0px\)\)\) 0\s*\);/mu,
    );
    // under a maximized deck it fades with the stage and then takes no pointer; under the curtain it is hidden
    expect(godview).toMatch(
      /^\.vf-godview\[data-godview-deck="maximized"\] \.vf-monitor-chrome-layer \{[^}]*opacity: 0;[^}]*visibility: hidden;/mu,
    );
    expect(godview).toMatch(
      /^\.vf-godview\[data-godview-curtain\] \.vf-monitor-chrome-layer,\n\.vf-godview\[data-godview-curtain\] \.vf-monitor-cards \{\s*visibility: hidden;/mu,
    );
  });

  it("ends the CRT layers at the deck's top edge, so the terminals wear neither (DESIGN.md §8 'The deck wears neither the scanlines nor the vignette')", () => {
    // TL-2, 2026-11-17. The scanlines and the vignette are the monitor's: where the sheet stands they take the
    // chrome layer's own clip, whole while the terminals are away and under the curtain, which wears them.
    const godview = source("godview/godview.css");
    const crt = String.raw`:is\(\.vf-godview-scanlines, \.vf-godview-vignette\)`;
    expect(godview).toMatch(
      new RegExp(
        String.raw`^\.vf-godview\[data-godview-deck-edge\]:not\(\[data-godview-deck="away"\], \[data-godview-curtain\]\)\s+${crt} \{\s*clip-path: inset\(\s*0 0 max\(0px, calc\(100% - var\(--vf-godview-deck-rest\) - var\(--vf-godview-deck-shift, 0px\)\)\) 0\s*\);`,
        "mu",
      ),
    );
    // under a maximized deck they go with the stage, 260ms, and are then not drawn
    expect(godview).toMatch(
      new RegExp(
        String.raw`^\.vf-godview\[data-godview-deck="maximized"\]:not\(\[data-godview-curtain\]\)\s+${crt} \{[^}]*opacity: 0;[^}]*visibility: hidden;[^}]*opacity 260ms ease`,
        "mu",
      ),
    );
    // and they are still the root's, at 30: nothing moved them under the sheet's 10
    expect(godview).toMatch(
      /^\.vf-godview-scanlines,\n\.vf-godview-vignette \{[^}]*z-index: 30;/mu,
    );
  });

  it("keeps the pane frame's own styling in the views package, never in a host's (GT-6)", () => {
    // The frame — the badge, the readout, the verbs, the meter — is the
    // record's drawing and ships in `@vibefield/puppeteer-views`. A `.vf-pane-*`
    // rule written here would be VibeField's second reading of one record, and
    // two readings of a record is how they drift (the AR-5b chrome-rule
    // precedent, applied to the deck). The host keeps what a host owns: the
    // deck's ground, the access chip's colours, and the exit face on
    // GHOSTTEA's own badge element.
    const godview = source("godview/godview.css");
    // A RULE, not a mention (the same carve-out its two neighbours make): the
    // prose above these rules names the selectors to say who owns them, and a
    // bare substring would forbid explaining the ownership it is enforcing.
    expect(godview).not.toMatch(/\.vf-pane-[\w-]*[^\n{]*\{/);
    // The two the host used to draw for itself, now the package's: the line and
    // the glow on the selected pane, and the divider between two resting ones.
    // A RULE, not a mention: the prose above these lines names both selectors
    // to say who owns them, and a bare substring would forbid explaining it.
    expect(godview).not.toMatch(/\[data-pane-accent\]::before[^\n{]*\{/);
    expect(godview).not.toMatch(/\.ghostty-split-divider[^\n{]*\{/);

    const catalogCss = [
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(catalogCss).not.toMatch(/\.vf-pane-[\w-]*[^\n{]*\{/);

    // And the catalog's fixture is an ADAPTER: the shipping chrome over
    // fixture facts, with no markup and no stylesheet of its own.
    const preview = source("design-system/PaneFramePreview.tsx");
    expect(preview).toContain("PaneFrameChrome");
    expect(preview).toContain("paneFrameAgentFacts");
    expect(preview).not.toContain("<style");
    expect(preview).not.toMatch(/className="vf-pane-/);
    // GT-6 review: the specimens mount the PORTAL, not only the markup half —
    // a pane element, a real width, and the package's own observer deciding
    // what that width means. The narrow tier is the case that bites: a fixture
    // writing `data-vf-narrow` by hand shows a state nothing computed, and the
    // smoke selects on that same attribute.
    expect(preview).toMatch(/<PaneFrame\s/);
    expect(preview).not.toContain('"data-vf-narrow"');
  });

  it("keeps the Lip's specimen an ADAPTER: the shipping stage holding shipping frames, never the wrapper's markup or rules (round 3)", () => {
    // The wrapper — the Lip, the groove in its pill, the well — is drawn by
    // `GodviewStage` and `godview.css` alone. The specimen hands that stage a
    // deck fixture, as the overlay hands it the deck: panes wearing the views
    // package's frame, on the terminal's ground at the viewer's opacity.
    const section = source("design-system/sections/GodviewSection.tsx");
    expect(section).toContain("Deck — the Lip: the groove and the well");
    expect(section).toMatch(/<GodviewPreview\s[^>]*deck=\{<PaneFrameDeck\s/);
    // GV-D6: the terminals away are the same stage handed that state — never a
    // picture of a monitor without a deck
    expect(section).toContain("Deck — away: the monitor alone");
    expect(section).toContain("Deck — maximized: the bar as the title bar");
    expect(section).toMatch(/<GodviewPreview\s[^>]*deckState="maximized"/);
    expect(section).toMatch(/<GodviewPreview\s[^>]*deckState="away"/);
    // W7: a launch opens away, and the stage's own specimen says up explicitly
    // so it shows the deck and its Lip, never by a default
    expect(section).toMatch(/<GodviewPreview\s[^>]*systemControl[^>]*deckState="up"/);
    expect(source("design-system/GodviewPreview.tsx")).toMatch(/<GodviewStage\s/);
    const fixture = source("design-system/PaneFramePreview.tsx");
    expect(fixture).toMatch(/export function PaneFrameDeck\(/);
    expect(fixture).toContain("DEFAULT_DECK_APPEARANCE.opacity");
    // no catalog module spells a class of the wrapper's, and no catalog sheet a rule for one
    const modules = readdirSync(join(PACKAGE_ROOT, "src", "design-system"), { recursive: true })
      .map(String)
      .filter((name) => /\.(?:tsx?|css)$/.test(name));
    expect(modules.length).toBeGreaterThan(20);
    for (const name of modules) {
      expect(source(`design-system/${name}`), name).not.toMatch(
        /vf-godview-(?:deck-(?:lip|grip|groove|well)|terminal-deck)/,
      );
    }
  });

  it("keeps the empty pane launcher's styling in the views package, and its specimen an ADAPTER (QL-1)", () => {
    // The launcher — the field, the legend, the list — is the design's drawing
    // and ships in `@vibefield/puppeteer-views` with its own stylesheet, entering
    // through the manifest after the frame's. A host rule for it would be a
    // second reading of one design.
    const manifest = source("styles.css");
    expect(manifest).toContain('@import "@vibefield/puppeteer-views/styles/pane-launcher.css";');
    expect(manifest.indexOf("pane-launcher.css")).toBeGreaterThan(
      manifest.indexOf("deck-frame.css"),
    );
    const hostCss = [
      source("godview/godview.css"),
      source("design-system/styles/catalog-shell.css"),
      source("design-system/styles/foundations.css"),
      source("design-system/styles/scenes.css"),
      source("design-system/styles/tweaks.css"),
    ].join("\n");
    expect(hostCss).not.toMatch(/\.vf-pane-launcher[\w-]*[^\n{]*\{/);
    // What the host DOES own: the clearing's colour, which is the deck sheet's
    // own paint (pass 3 §22), set as a token on the sheet.
    expect(source("godview/godview.css")).toMatch(
      /^\.vf-godview-terminal-deck \{[^}]*--vf-pane-launcher-ground:/m,
    );
    // …never thinner than DESIGN.md §2.7's floor, whatever the stage's glass:
    // the prompt the launcher stands on must not read through its rows
    expect(source("godview/godview.css")).toMatch(
      /--vf-pane-launcher-ground: color-mix\([^;]*max\(var\(--vf-godview-stage-opacity, 100%\), var\(--vf-godview-launcher-clearing-floor\)\)/,
    );

    // The specimen supplies what a host supplies — a pane, the ground, door
    // answers — and mounts the shipping chrome over the shipping projection.
    const preview = source("design-system/PaneLauncherPreview.tsx");
    expect(preview).toContain("PaneLauncherChrome");
    expect(preview).toContain("launcherAgents");
    expect(preview).toContain("buildLauncherResults");
    expect(preview).not.toContain("<style");
    expect(preview).not.toMatch(/className="vf-pane-launcher/);
  });

  it("keeps the swarm's own styling and its physics in the views package, never in godview.css (AR-5, MV-5)", () => {
    // The swarm, its bodies and its type are the package's (RFC 005, drawn by
    // WebGPU), and since MV-5 so is its physics THREAD: the view brings its own
    // worker through the SDK's helper (MV-D7) and reports where it runs. No
    // swarm stylesheet or driver is colocated here any more, and godview.css
    // owns none of the swarm's selectors: a rule for a body drawn upstream
    // would be a replica.
    const godview = source("godview/godview.css");
    expect(godview).not.toMatch(/^\.vf-monitor-bubble/m);
    expect(godview).not.toMatch(/vf-monitor-swarm/);
    expect(existsSync(join(PACKAGE_ROOT, "src", "godview", "views"))).toBe(false);
  });
  it("keeps the segmented control's thumb and keys the kit's (R19, DK-13)", () => {
    // The primitive owns the anatomy — the thumb element, ids distinct from labels, ← → Home End — so no
    // composition grows a thumb of its own and no catalog replica draws one; a composition may only CUT the
    // kit's (the pegboard's filters, cut for the wood).
    const kitDir = join(PACKAGE_ROOT, "../design-kit/src");
    const primitives = readFileSync(join(kitDir, "primitives.tsx"), "utf8");
    const primitivesCss = readFileSync(join(kitDir, "primitives.css"), "utf8");
    expect(primitives).toContain('className="vf-ui-segmented-thumb"');
    expect(primitives).toContain("export function segmentForKey(");
    expect(primitives).toContain("export interface SegmentedOption<T extends string>");
    expect(primitivesCss).toMatch(
      /^\.vf-ui-segmented-thumb \{[^}]*transform 300ms var\(--vf-ease-island\)/m,
    );
    // reduced motion: the thumb does not travel — it stands under the new choice at once (M6)
    expect(primitivesCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.vf-ui-segmented-thumb \{\s*transition: none;/su,
    );
    const cuts = new Set([join("field", "desk", "pegboard", "pegboard.css")]);
    const walk = (dir: string): string[] =>
      readdirSync(join(PACKAGE_ROOT, "src", dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? walk(join(dir, entry.name))
          : /\.(?:css|tsx?)$/u.test(entry.name)
            ? [join(dir, entry.name)]
            : [],
      );
    for (const file of walk(".")) {
      const text = source(file);
      if (cuts.has(file)) continue;
      // a RULE, not a mention: prose may name the class to say who owns it
      expect(text, file).not.toMatch(/\.vf-ui-segmented-thumb[^\n{]*\{/u);
      expect(text, file).not.toMatch(/className="[^"]*vf-ui-segmented-thumb/u);
    }
  });
  it("raises the pegboard behind the line — no recede, no backdrop, the bar hidden under it (DK-13, R14, addendum 47)", () => {
    const chrome = source("field/ChromeLayer.tsx");
    const field = source("field.tsx");
    const css = source("field/desk/pegboard/pegboard.css");
    // the pegboard's chrome over the desk, after the bar in the document (Tab: the band's field, filters and More in
    // Plugins, then the board, BD-2); since MK-4d it is told whether a view covers the desk (MK-E14) and handed the
    // popup's door
    // (since item 433 the board's own door, which opens Discover on the board's category)
    expect(chrome).toMatch(
      /<Pegboard\s+surface=\{surface\}\s+onSurfaceChange=\{onSurfaceChange\}\s+covered=\{covered\}\s+onMorePlugins=\{openPluginsFromBoard\}\s*\/>/u,
    );
    expect(chrome.indexOf("<Pegboard")).toBeGreaterThan(chrome.indexOf("<SelectionBar"));
    // the selection bar hides while the board is out; the selection persists under it
    expect(chrome).toMatch(/hidden=\{covered \|\| boardOut \|\| docsOpen \|\| showSettings\}/u);
    // the stage neither rests nor dims for Objects: only the pill's sheet on Canvas — the
    // owner's one reading of the shelf it shows, the head's and the circle's (HN-8) — Settings
    // and, since MK-4d, Plugins over Canvas are a sheet open over it
    expect(field).toContain("const shelf = useShownShelf(surface, view);");
    expect(field).toContain(
      "const sheetOpen = (shelf !== null && !covered) || chrome.showSettings || pluginsOverCanvas;",
    );
    expect(field).not.toMatch(/surface === "objects"/u);
    // chrome does not dim by night: the anchor's night is never read, nor the night's dimming
    expect(source("field/desk/pegboard/Pegboard.tsx")).not.toMatch(/\.night\b/u);
    expect(css).not.toContain("backdrop-dim");
    // reduced motion: the ring does not travel
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.vf-pegboard-ring \{\s*transition: opacity 60ms ease-out;/su,
    );
  });
  it("carves the header band into the wood — the filters' words, their brass bar, More in Plugins and the field, in the wood's inks (BD-2; BD-D5, BD-D6 (a))", () => {
    const css = source("field/desk/pegboard/pegboard.css");
    // the band: the field, the filters in the middle column (on the board's centre line while both ends have room), More
    expect(css).toMatch(
      /\.vf-pegboard-band \{[^}]*grid-template-columns: minmax\(max-content, 1fr\) minmax\(0, max-content\) minmax\(max-content, 1fr\);\s*column-gap: 30px;/su,
    );
    // the carving: the cut's wall in shade up and left, the lamp's wall down and right, on every word and glyph
    expect(css).toMatch(
      /text-shadow:\s*-0\.5px -0\.5px 0 var\(--vf-board-cut\),\s*0\.5px 0\.5px 0 var\(--vf-board-lip\);/su,
    );
    expect(css).toMatch(
      /filter: drop-shadow\(-0\.5px -0\.5px 0 var\(--vf-board-cut\)\)\s+drop-shadow\(0\.5px 0\.5px 0 var\(--vf-board-lip\)\);/u,
    );
    // the filters: the kit's track carved away, 13/600 tracked 0.15 and 30 apart, half filled at rest, filled whole
    // chosen, the fills crossing over 240 ms on the drawer's curve
    expect(css).toMatch(
      /\.vf-pegboard-track\.vf-ui-segmented \{[^}]*gap: 30px;[^}]*background: none;/su,
    );
    expect(css).toMatch(
      /\.vf-pegboard-track\.vf-ui-segmented button \{[^}]*color: var\(--vf-board-ink-half\);[^}]*font-size: 13px;[^}]*font-weight: 600;[^}]*letter-spacing: 0\.15px;[^}]*transition: color 240ms var\(--vf-ease-drawer\);/su,
    );
    expect(css).toMatch(
      /\.vf-pegboard-track\.vf-ui-segmented button\[aria-pressed="true"\] \{[^}]*color: var\(--vf-board-ink\);[^}]*background: transparent;[^}]*box-shadow: none;/su,
    );
    // the kit's thumb cut to the brass bar: 2 tall, corners 1, 10 under the centre line, sliding 240 ms on the drawer's
    // curve — and at once under reduced motion, the fills too
    expect(css).toMatch(
      /\.vf-pegboard-track \.vf-ui-segmented-thumb \{[^}]*max-height: 2px;[^}]*margin-top: 26px;[^}]*border-radius: 1px;[^}]*background: var\(--vf-board-brass\);[^}]*transform 240ms var\(--vf-ease-drawer\)/su,
    );
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.vf-pegboard-track \.vf-ui-segmented-thumb,\s*\.vf-pegboard-track\.vf-ui-segmented button \{\s*transition: none;/su,
    );
    // More in Plugins: at the band's right end, 12.5/600 filled whole, its glyph 7 from its words, no glass — and an
    // empty search's offer drawn as it is (BD-4)
    expect(css).toMatch(/\.vf-pegboard-more \{\s*justify-self: end;\s*\}/u);
    expect(css).toMatch(
      /\.vf-pegboard-more,\s*\.vf-pegboard-offer \{[^}]*gap: 7px;[^}]*color: var\(--vf-board-ink\);[^}]*background: transparent;[^}]*font-size: 12\.5px;[^}]*font-weight: 600;/su,
    );
    expect(css).not.toMatch(/\.vf-pegboard-more,\s*\.vf-pegboard-offer \{[^}]*backdrop-filter/su);
    // an empty search's sentence: 13/600 half filled on a 16 line, the offer 10 under that line (its centre 34 under
    // the sentence's); carved as the band's words are
    expect(css).toMatch(
      /\.vf-pegboard-empty \{[^}]*flex-direction: column;[^}]*align-items: center;[^}]*gap: 10px;/su,
    );
    expect(css).toMatch(
      /\.vf-pegboard-empty-said \{[^}]*color: var\(--vf-board-ink-half\);[^}]*font: 600 13px \/ 16px var\(--vf-font-sans\);/su,
    );
    expect(css).toMatch(/\.vf-pegboard-empty-said,\s*\.vf-pegboard-offer \{\s*text-shadow:/su);
    // the field: Search filled whole at rest; in use the slot routed under it (248 × 32 from 12 left, corners 16), the
    // words 13/600, the placeholder half filled, the caret in the names' bone
    expect(css).toMatch(
      /\.vf-pegboard-slot \{[^}]*left: -12px;[^}]*width: 248px;[^}]*height: 32px;[^}]*border-radius: 16px;[^}]*background: var\(--vf-board-slot\);[^}]*inset 1px 1px 0 var\(--vf-board-slot-lip\),\s*inset -2px -2px 0 var\(--vf-board-slot-wall\);/su,
    );
    expect(css).toMatch(/caret-color: var\(--vf-board-caret\);/u);
    // in use the field's box reaches the slot's end, so the band's 30 is kept from the slot
    expect(css).toMatch(/\.vf-pegboard-field\[data-in-use="true"\] \{\s*width: 236px;\s*\}/u);
    expect(css).toMatch(
      /\.vf-pegboard-field\[data-in-use="true"\] \.vf-pegboard-field-input::placeholder \{\s*color: var\(--vf-board-ink-half\);/u,
    );
    // never the old glass: no sunk track, no glass pill at the foot
    expect(css).not.toContain("color-mix(in srgb, var(--vf-chrome-solid) 55%, transparent)");
    expect(css).not.toContain("vf-pegboard-more-place");
  });
  it("stands the name chip on the line's glass, and reads its pointer from the window's own events, never ICE's canvas (BD-5; BD-D4 (d))", () => {
    const css = source("field/desk/pegboard/pegboard.css");
    // 24 tall, padded 0 10, corners 12, the chrome's solid at 92 % over a 24 blur, the strong hairline, the island's
    // shadow and the top light; 500 12 in the primary ink; showing over 90ms
    expect(css).toMatch(
      /\.vf-pegboard-chip \{[^}]*height: 24px;[^}]*padding: 0 10px;[^}]*border-radius: 12px;[^}]*color: var\(--vf-text-primary\);[^}]*background: color-mix\(in srgb, var\(--vf-chrome-solid\) 92%, transparent\);[^}]*backdrop-filter: blur\(24px\);[^}]*0 0 0 1px var\(--vf-hairline-strong\),\s*var\(--vf-shadow-island\),\s*inset 0 1px 0 var\(--vf-glass-top-light\);[^}]*font: 500 12px \/ 1 var\(--vf-font-sans\);[^}]*transition: opacity 90ms ease-out;/su,
    );
    const controller = source("field/desk/pegboard/Pegboard.tsx");
    expect(controller).toContain(
      'window.addEventListener("pointermove", move, { capture: true, passive: true });',
    );
    expect(controller).not.toMatch(/canvas\S*\.addEventListener/u);
  });
  it("keeps the old Objects sheet, its tray island's state, its tile list and its preview silhouettes gone (DK-13, R21) — the pegboard replaced them", () => {
    const exists = (relativePath: string): boolean => {
      try {
        source(relativePath);
        return true;
      } catch {
        return false;
      }
    };
    for (const gone of ["hud/WidgetTray.tsx", "hud/WidgetTray.css", "hud/tray-catalog.ts"])
      expect(exists(gone), gone).toBe(false);
    // …and the sheet's tile list's own test with it
    expect(readdirSync(join(PACKAGE_ROOT, "test"))).not.toContain("tray-catalog.test.ts");
    // …and design-kit's preview silhouettes — the registry the sheet's tiles and the SDK's /ui door read (DK-8: never
    // written since the widget rows' `preview` retired): no module, no barrel export, no SDK re-export
    const kit = (file: string): string =>
      readFileSync(join(PACKAGE_ROOT, "../design-kit/src", file), "utf8");
    expect(readdirSync(join(PACKAGE_ROOT, "../design-kit/src"))).not.toContain("preview.ts");
    expect(kit("index.ts")).not.toMatch(/from "\.\/preview"/u);
    const sdkUi = readFileSync(join(PACKAGE_ROOT, "../plugin-sdk/src/ui.ts"), "utf8");
    expect(sdkUi).not.toMatch(/^\s*previewBackground,$/mu);
    const walk = (dir: string): string[] =>
      readdirSync(join(PACKAGE_ROOT, "src", dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? walk(join(dir, entry.name))
          : /\.(?:css|tsx?)$/u.test(entry.name)
            ? [join(dir, entry.name)]
            : [],
      );
    for (const file of walk(".")) {
      const text = source(file);
      // no reader left: no import of the sheet, no mount of its frame, none of its selectors
      expect(text, file).not.toMatch(/from "[./]*(?:hud\/)?(?:WidgetTray|tray-catalog)"/u);
      expect(text, file).not.toMatch(/<WidgetTray(?:Frame)?\s/u);
      expect(text, file).not.toMatch(/\.vf-widget-tray[\w-]*[^\n{]*\{/u);
      expect(text, file).not.toMatch(/className="[^"]*vf-widget-tray/u);
    }
  });
});
