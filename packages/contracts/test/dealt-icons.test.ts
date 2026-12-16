import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { IndexApp, IndexAppsResult, IndexArtifactPageResponse } from "../src/agent-index";
import { AppTarget, appTargetKey } from "../src/app-target";
import {
  ARTIFACT_PREVIEW_ROUTE,
  ArtifactCatalogEntry,
  ArtifactView,
  artifactDealtIconUrl,
} from "../src/artifacts";
import {
  ArtifactIconDealPageRefusal,
  ArtifactIconDealParams,
  ArtifactIconDealResult,
} from "../src/dealt-icon-door";
import {
  AppIconWord,
  appIconWord,
  DEALT_ICON_GLYPHS,
  DEALT_ICON_PALETTES,
  DEALT_ICON_PATTERNS,
  DealtIcon,
  DealtIconDeal,
  DealtIconGlyph,
  type DealtIconSize,
  dealtIconGlyphOf,
  dealtIconPath,
  dealtIconSizeFor,
  dealtIconVariant,
  ShellIconsDrawParams,
  ShellIconsDrawResult,
} from "../src/dealt-icons";
import { ErrorData } from "../src/errors";
import { METHODS } from "../src/methods";
import { SETTINGS_DOC_SECTIONS } from "../src/plugin-distribution";
import { DEALT_ICON, LAYOUT, MADE_APP_OPEN } from "../src/registries";
import { SHELL_CLIENT_PROVIDER_METHODS, SHELL_INTERNAL_PROVIDER_METHODS } from "../src/shell";

// AP-2 (2026-12-03; AP-D2 (a) and AP-D3 (a) of Apps and Pages; the lead's ruling 1, 2026-12-04) — the dealt icon: the
// deck's words, the icon on both rows (an app's, served; a page's, dealt only when installed), an app's picture's
// address, the target a deal is keyed by, the deal the settings document keeps, the deal door and the shell's
// drawing door. *Amended 2026-12-04 (the person's ruling of that day; AP-7a):* an app's alone. No page row carries an
// icon, the door refuses a page, and the glyph's word is the app's own publish's (`AppIconWord`).

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

describe("the deck's words", () => {
  it("seven patterns and 28 palettes, each spelled as one path segment", () => {
    expect(DEALT_ICON_PATTERNS).toHaveLength(7);
    expect(DEALT_ICON_PALETTES).toHaveLength(28);
    expect(new Set(DEALT_ICON_PALETTES).size).toBe(28);
    for (const word of [...DEALT_ICON_PATTERNS, ...DEALT_ICON_PALETTES]) {
      expect(word).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    }
  });

  it("a glyph is a §13 name's spelling and nothing else", () => {
    for (const ok of ["globe", "type-text", "clear-marks", "a1"]) {
      expect(DealtIconGlyph.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["", "Globe", "../x", "a.b", "a--b", "-a", "a-", `a${"b".repeat(32)}`]) {
      expect(DealtIconGlyph.safeParse(bad).success).toBe(false);
    }
  });
});

describe("an app's icon (ArtifactView.icon, its origin's claim)", () => {
  it("rides the catalog entry to the view, and a word this build cannot read costs the icon alone", () => {
    const view = ArtifactView.parse(fixture("artifact-view.dealt-icon"));
    expect(view.icon).toEqual({
      pattern: "wormhole",
      palette: "saturn-blue",
      servedBy: view.originDeviceId,
    });
    const { artifactKey: _k, originDeviceName: _n, originOnline: _o, ...entry } = view;
    expect(ArtifactCatalogEntry.parse(entry).icon).toEqual(view.icon);
    const unread = ArtifactView.parse({ ...view, icon: { pattern: "spiral", palette: "prism" } });
    expect(unread.icon).toBeUndefined();
    expect(unread.title).toBe(view.title);
    expect(ArtifactView.parse(fixture("artifact-view.valid")).icon).toBeUndefined();
  });
});

// AP-7a (2026-12-04; the person's ruling of that day: a page gets no icon) — no page row carries one, and nothing of
// rosetta's `publication.icon` is read.
describe("a page wears no icon (AP-7a)", () => {
  it("IndexApp declares no icon and no icon word; an older home's `icon` rides through unread", () => {
    expect(Object.keys(IndexApp.shape)).not.toContain("icon");
    expect(Object.keys(IndexApp.shape)).not.toContain("iconWord");
    const answer = IndexAppsResult.parse(fixture("index-apps.valid"));
    const row = answer.rows[0] as Record<string, unknown>;
    const older = IndexApp.parse({ ...row, icon: { pattern: "night", palette: "prism" } });
    expect(older.title, "an older home's page row still reads").toBe(row["title"]);
  });

  it("rosetta's 0.1.13 `publication.icon` is not declared on the mirror, so nothing types a read of it", () => {
    const page = IndexArtifactPageResponse.parse(fixture("index-artifacts-response.rosetta-30"));
    expect(Object.keys(page.entries[0]?.publication ?? {})).not.toContain("icon");
    const shape = IndexArtifactPageResponse.shape.entries.element.shape.publication.shape;
    expect(Object.keys(shape)).not.toContain("icon");
  });

  it("an unknown field rides through a dealt icon (the tolerant reader)", () => {
    expect(DealtIcon.parse({ pattern: "print", palette: "pearl", later: 1 })).toEqual({
      pattern: "print",
      palette: "pearl",
      later: 1,
    });
  });
});

// AP-7a (2026-12-04; the person's ruling: the app gets its icon during the publish) — the icon word an APP's publish
// names, and the glyph it names (AP-2's rule, unchanged).
describe("an app's icon word and the glyph it names", () => {
  it("keeps a word by rosetta's own rule: trimmed, lower-cased, at most 40, ASCII letters, digits, hyphens, spaces", () => {
    const cases: Array<[unknown, string | undefined]> = [
      ["code", "code"],
      ["  Map Pin  ", "map pin"],
      ["type-text", "type-text"],
      ["-", "-"],
      [`${"a".repeat(39)} b`, "a".repeat(39)],
      ["x".repeat(41), "x".repeat(40)],
      ["map pin!", undefined],
      ["café", undefined],
      ["tab\there", undefined],
      ["   ", undefined],
      ["", undefined],
      [null, undefined],
      [undefined, undefined],
      [42, undefined],
    ];
    expect(DEALT_ICON.WORD_CHARS).toBe(40);
    for (const [raw, kept] of cases) {
      expect(appIconWord(raw), JSON.stringify(raw)).toBe(kept);
      if (kept !== undefined) {
        expect(AppIconWord.safeParse(kept).success, kept).toBe(true);
        // the rule is idempotent: a kept word comes out as it was kept
        expect(appIconWord(kept), kept).toBe(kept);
      }
    }
    for (const unkept of ["Code", " code", "code ", "map pin!", "x".repeat(41), ""]) {
      expect(AppIconWord.safeParse(unkept).success, unkept).toBe(false);
    }
  });

  it("names a §13 glyph only when the set holds one of that name; any other word leaves the picture alone", () => {
    expect(DEALT_ICON_GLYPHS).toHaveLength(86);
    for (const name of DEALT_ICON_GLYPHS) {
      expect(DealtIconGlyph.safeParse(name).success, name).toBe(true);
      expect(dealtIconGlyphOf(name), name).toBe(name);
    }
    expect(dealtIconGlyphOf("code")).toBe("code");
    expect(dealtIconGlyphOf("type text"), "a space is the name's hyphen").toBe("type-text");
    expect(dealtIconGlyphOf("clear  marks"), "a run of spaces is one").toBe("clear-marks");
    // the Artifact tool's own examples that §13 does not hold, and words no glyph is named
    for (const word of ["chart", "calendar", "recipe", "map", "map pin", "-", "codes", "co de"]) {
      expect(dealtIconGlyphOf(word), word).toBeUndefined();
    }
    expect(dealtIconGlyphOf(undefined)).toBeUndefined();
  });
});

describe("an app's picture's address", () => {
  interface Case {
    url?: string;
    originDeviceId: string;
    icon?: { pattern: string; palette: string; glyph?: string; servedBy?: string };
    px: number;
    expect: string | null;
  }
  const vector = fixture("dealt-icon-url.vector") as {
    engine: number;
    sizes: number[];
    cases: Case[];
    sizeFor: [number, number][];
  };

  it("pins the engine and the served sizes", () => {
    expect(vector.engine).toBe(DEALT_ICON.ENGINE);
    expect(vector.sizes).toEqual([...DEALT_ICON.SIZES]);
  });

  it("derives every case of the vector, and nothing from a row, base or size it refuses", () => {
    for (const c of vector.cases) {
      const icon = c.icon === undefined ? undefined : DealtIcon.parse(c.icon);
      const row = { ...c, icon };
      expect(artifactDealtIconUrl(row, c.px as DealtIconSize) ?? null, JSON.stringify(c)).toBe(
        c.expect,
      );
    }
  });

  it("is under the app's preview route, beside its thumbnail", () => {
    const view = ArtifactView.parse(fixture("artifact-view.dealt-icon"));
    expect(view.thumbnailUrl).toContain(`${ARTIFACT_PREVIEW_ROUTE}/`);
    expect(artifactDealtIconUrl(view, 256)).toBe(
      `${view.url}${ARTIFACT_PREVIEW_ROUTE}/${dealtIconPath(view.icon as DealtIcon, 256)}`,
    );
    expect(
      dealtIconPath({ pattern: "night", palette: "prism" }, 100 as DealtIconSize),
    ).toBeUndefined();
  });

  it("picks the smallest served size at or above what is shown", () => {
    for (const [pixels, size] of vector.sizeFor) expect(dealtIconSizeFor(pixels)).toBe(size);
  });

  it("a variant is one path segment: the pattern, the palette, and the glyph when worn", () => {
    expect(dealtIconVariant({ pattern: "warp", palette: "comet" })).toBe("warp.comet");
    expect(dealtIconVariant({ pattern: "warp", palette: "comet", glyph: "type-text" })).toBe(
      "warp.comet.type-text",
    );
  });
});

describe("the target a deal is keyed by (AppTarget, PB-1's union)", () => {
  it("is an app by its artifactId or a page by its appId, and nothing else", () => {
    const page = AppTarget.parse({ kind: "page", appId: "a".repeat(64) });
    const app = AppTarget.parse({ kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" });
    expect(appTargetKey(page)).toBe(`page:${"a".repeat(64)}`);
    expect(appTargetKey(app)).toBe("app:01ARZ3NDEKTSV4RRFFQ69G5FAV");
    for (const bad of [
      { kind: "app", appId: "a".repeat(64) },
      { kind: "page", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
      { kind: "page", appId: "not-hex" },
      { kind: "folder", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
    ]) {
      expect(AppTarget.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("the deal the settings document keeps", () => {
  it("parses the fixture and lives in its own section, named for both kinds", () => {
    expect(DealtIconDeal.parse(fixture("dealt-icon-deal.valid"))).toMatchObject({
      pattern: "print",
      palette: "oxblood",
    });
    expect(SETTINGS_DOC_SECTIONS.DEALT_ICONS).toBe("dealtIcons");
    expect(DealtIconDeal.safeParse({ pattern: "print", palette: "oxblood" }).success).toBe(false);
  });
});

describe("artifact.icon.deal — deal this thing now", () => {
  it("is apps.use, LOCAL and idempotent", () => {
    expect(METHODS.find((m) => m.method === "artifact.icon.deal")).toEqual({
      surface: "product",
      method: "artifact.icon.deal",
      scope: "apps.use",
      idempotent: true,
      locality: "local",
    });
  });

  it("reads a target of either kind and answers an app's face", () => {
    expect(ArtifactIconDealParams.parse(fixture("artifact-icon-deal-params.app")).target.kind).toBe(
      "app",
    );
    // a page target is read, so the door can refuse it in its own word (AP-7a)
    expect(
      ArtifactIconDealParams.parse(fixture("artifact-icon-deal-params.page")).target.kind,
    ).toBe("page");
    expect(ArtifactIconDealParams.safeParse({ appId: "a".repeat(64) }).success).toBe(false);
    expect(ArtifactIconDealResult.parse(fixture("artifact-icon-deal.valid")).icon).toEqual({
      pattern: "contour",
      palette: "afterglow",
    });
  });

  it("refuses a page in its own word: PRECONDITION_FAILED, never retryable (AP-7a)", () => {
    const refusal = ErrorData.parse(fixture("error-data.icon-deal-page"));
    expect(refusal.kind).toBe("PRECONDITION_FAILED");
    expect(refusal.retryable).toBe(false);
    expect(ArtifactIconDealPageRefusal.parse(refusal.details)).toMatchObject({
      service: MADE_APP_OPEN.SERVICE,
      reason: DEALT_ICON.REASON_PAGE,
    });
    expect(DEALT_ICON.REASON_PAGE).toBe("page-no-icon");
    expect(
      ArtifactIconDealPageRefusal.safeParse({ service: "apps", reason: "icons-unreadable" })
        .success,
    ).toBe(false);
  });
});

describe("shell.icons.draw", () => {
  it("is an internal method, never a client's", () => {
    expect(SHELL_INTERNAL_PROVIDER_METHODS).toContain("shell.icons.draw");
    expect(SHELL_CLIENT_PROVIDER_METHODS as readonly string[]).not.toContain("shell.icons.draw");
  });

  it("parses its fixtures, and refuses a set it does not know", () => {
    expect(ShellIconsDrawParams.parse(fixture("shell-icons-draw-params.valid"))).toMatchObject({
      set: "served",
    });
    expect(ShellIconsDrawResult.parse(fixture("shell-icons-draw-result.valid")).files).toBe(4);
    expect(
      ShellIconsDrawParams.safeParse({ face: { pattern: "night", palette: "prism" }, set: "all" })
        .success,
    ).toBe(false);
  });

  it("main writes into a folder of its own, never a served one", () => {
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).toEqual(["artifacts", "dealt-icons"]);
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).not.toEqual(LAYOUT.ARTIFACT_PREVIEWS_DIR);
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).not.toEqual(LAYOUT.ARTIFACT_MADE_PREVIEWS_DIR);
  });
});
