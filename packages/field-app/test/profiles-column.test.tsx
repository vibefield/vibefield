// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AgentAccountUsageEntry, AgentProfileSet } from "@vibefield/contracts";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FIXTURE_DEMO,
  FIXTURE_NATIVE,
  FIXTURE_PROFILES_CONTEXT,
  FIXTURE_PROFILES_CONTEXT_TIERS,
  FIXTURE_PROFILES_NOW,
  FIXTURE_STUDIO,
  FIXTURE_WORK,
} from "../src/design-system/profiles-fixtures";
import { monitorHoldsKeys } from "../src/godview/monitor/launcher-keys";
import { headingInto } from "../src/godview/profiles-column/aim";
import { BandsCircle, BandsKey } from "../src/godview/profiles-column/BandsCircle";
import {
  ProfilePopoverView,
  readWords,
  refreshIds,
  veiledAccount,
} from "../src/godview/profiles-column/ProfilePopoverView";
import {
  ProfilesColumn,
  type ProfilesColumnProps,
} from "../src/godview/profiles-column/ProfilesColumn";
import {
  ADD_TARGET,
  type ColumnCircle,
  ProfilesColumnView,
  type ProfilesColumnViewProps,
} from "../src/godview/profiles-column/ProfilesColumnView";
import { resetWords } from "../src/panels/agents/profiles-model";
import { PROFILES_WORDS } from "../src/setup/profiles-words";
import { bandsGeometry, bandsKeyOf } from "../src/usage/bands";
import {
  type MetersOptions,
  type NoMeterReason,
  type PlanMeter,
  type ProfileMeters,
  planMeters,
} from "../src/usage/meters";

// UM-3 (2b; DESIGN.md §8 "The Bands circle" and "Godview's profiles column", §9 "The meters' words"): the column's
// three views, controller-free, so the catalog mounts the shipping faces. Every number is the model's
// (`src/usage/meters.ts`, `src/usage/bands.ts`): these rows pin what the views SAY and which acts they hand back, and
// that they draw the geometry they are given — never a second reading of it.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));
const CSS = readFileSync(
  join(HERE, "..", "src", "godview", "profiles-column", "profiles-column.css"),
  "utf8",
);

const NOW = FIXTURE_PROFILES_NOW;
const READINGS: readonly AgentAccountUsageEntry[] = FIXTURE_PROFILES_CONTEXT.usage;
const INSTALLED: ReadonlySet<string> = new Set(
  FIXTURE_PROFILES_CONTEXT.installs.map((install) => install.provider),
);

function metersOf(
  set: AgentProfileSet,
  rows: readonly AgentAccountUsageEntry[] = READINGS,
  options: MetersOptions = {},
): ProfileMeters {
  return planMeters(set, rows, NOW, { installed: INSTALLED, ...options });
}

/** The fixture's readings with one row changed: the row of the sign-in that names `set`'s first plan. */
function withNamer(
  set: AgentProfileSet,
  change: (row: AgentAccountUsageEntry) => AgentAccountUsageEntry,
): AgentAccountUsageEntry[] {
  const namer = set.plans?.[0]?.namedBy;
  const persona = set.personas.find((each) => each.profileId === namer);
  return READINGS.map((row) =>
    row.provider === persona?.provider &&
    (row.profileId === namer || (row.profileId === undefined && persona.kind === "native-default"))
      ? change(row)
      : row,
  );
}

/** every window of every reading at 100%: hot by Settings' rule */
const HOT = READINGS.map((row) => ({
  ...row,
  metrics: row.metrics.map((metric) => ({ ...metric, usedPercent: 100 })),
}));

let root: Root | null = null;
let host: HTMLElement | null = null;
let layer: HTMLElement | null = null;

/** The cards layer as `GodviewMonitor` stands it: a sibling of the stage, outside the column's own DOM. */
function cardLayer(): HTMLElement {
  layer = document.createElement("div");
  layer.className = "vf-monitor-cards";
  document.body.appendChild(layer);
  return layer;
}

function mount(element: ReactElement): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  layer?.remove();
  layer = null;
  vi.restoreAllMocks();
});

const thisMac = (): ColumnCircle => ({ set: FIXTURE_NATIVE, meters: metersOf(FIXTURE_NATIVE) });
const work = (): ColumnCircle => ({ set: FIXTURE_WORK, meters: metersOf(FIXTURE_WORK) });

function column(over: Partial<ProfilesColumnViewProps> = {}): ProfilesColumnViewProps {
  return {
    circles: [thisMac()],
    lens: false,
    chosen: null,
    open: null,
    pinned: false,
    focus: null,
    read: "",
    addOpen: false,
    canAdd: true,
    canOpen: true,
    canRetry: true,
    chosenPlanFamily: null,
    onChoosePlan: vi.fn(),
    onPoint: vi.fn(),
    onCircle: vi.fn(),
    onClose: vi.fn(),
    onFocusPlan: vi.fn(),
    onAdd: vi.fn(),
    onOpenProfile: vi.fn(),
    onRetry: vi.fn(),
    ...over,
  };
}

/** The stage controller as the monitor mounts it, its clock pinned so no interval starts. */
function controller(over: Partial<ProfilesColumnProps> = {}): ProfilesColumnProps {
  return {
    sets: [FIXTURE_NATIVE, FIXTURE_WORK],
    rows: READINGS,
    usageUnavailable: false,
    chosen: null,
    onChoose: vi.fn(),
    chosenPlanFamily: null,
    onChoosePlan: vi.fn(),
    now: NOW,
    ...over,
  };
}

const tightest = (meters: ProfileMeters): number =>
  Math.round(meters.tightest?.tightest.line.usedPercent ?? Number.NaN);

/* ── the Bands circle ─────────────────────────────────────────────────────── */

describe("the Bands circle (UM-D16): the model's geometry drawn, never re-derived", () => {
  it("draws each arc and notch the geometry holds, said as an image in bandsLabel's words when labelled", () => {
    const meters = metersOf(FIXTURE_NATIVE);
    const geometry = bandsGeometry(212, meters.entries, { hit: true });
    const page = mount(<BandsCircle geometry={geometry} labelled />);
    const image = page.querySelector('[role="img"]');
    expect(image?.getAttribute("aria-label")).toBe(geometry.label);
    expect(geometry.label.startsWith("Usage: ")).toBe(true);
    const arcs = geometry.plans.flatMap((plan) => plan.arcs);
    expect(page.querySelectorAll("path[data-part]")).toHaveLength(arcs.length);
    expect(page.querySelectorAll('line[data-part="notch"]')).toHaveLength(
      geometry.plans.flatMap((plan) => plan.notches).length,
    );
    expect(page.querySelectorAll("path[data-hit]")).toHaveLength(geometry.plans.length);
  });

  it("names the window its figure reads in the popover's middle, where the agent's mark stood (2026-11-16)", () => {
    // Asked: the icon in the middle "is too redundant … this 99% is the 7d meter, so display 7D there"
    const meters = metersOf(FIXTURE_NATIVE);
    const plain = bandsGeometry(212, meters.entries, { hit: true });
    const named = bandsGeometry(212, meters.entries, { hit: true, centreWindow: true });
    // every other circle's middle is as it was: the deciding plan's mark
    expect(plain.centre.items.some((item) => item.kind === "mark")).toBe(true);
    expect(named.centre.items.some((item) => item.kind === "mark")).toBe(false);
    const textsOf = (geometry: typeof plain) =>
      geometry.centre.items.flatMap((item) => (item.kind === "text" ? [item] : []));
    const words = textsOf(named);
    const figure = textsOf(plain).find((item) => item.role === "figure")?.text;
    expect(words[0]?.role).toBe("sub");
    expect(words[1]).toMatchObject({ role: "figure", text: figure });
    // the label is the C1 label of the window that figure reads: the deciding plan's tightest
    const deciding = meters.entries.find(
      (entry) =>
        entry.kind === "reading" &&
        String(Math.round(entry.tightest.line.usedPercent)) === figure &&
        entry.tightest.line.label === words[0]?.text,
    );
    expect(deciding).toBeDefined();
    // the window is said once: no "of 7 days" line under the figure
    expect(words.some((item) => item.text.startsWith("of "))).toBe(false);
    // and the popover asks for it
    const popover = readFileSync(
      join(HERE, "..", "src", "godview", "profiles-column", "ProfilePopoverView.tsx"),
      "utf8",
    );
    expect(popover).toContain("centreWindow: true");
  });

  it("stands each row's mark level with its title at the row's top (2026-11-16)", () => {
    const rule = /\n\.vf-profiles-pop-row-mark \{[^}]*\}/u.exec(CSS)?.[0] ?? "";
    expect(rule).toContain("align-self: start;");
    expect(rule).toContain("height: 16px;");
    expect(CSS).toMatch(
      /\n\.vf-profiles-pop-row\[data-kind="needs-you"\] > \.vf-profiles-pop-row-head \{\s*grid-column: 2;/u,
    );
  });

  it("is its control's picture when unlabelled: nothing in it is said", () => {
    const geometry = bandsGeometry(40, metersOf(FIXTURE_NATIVE).entries, {
      centre: "glyph",
      hotDot: true,
    });
    const page = mount(<BandsCircle geometry={geometry} profile={FIXTURE_NATIVE} />);
    expect(page.querySelector('[role="img"]')).toBeNull();
    expect(page.querySelector(".vf-bands")?.getAttribute("aria-hidden")).toBe("true");
    expect(page.querySelector(".vf-bands-glyph")).not.toBeNull();
  });

  it("keeps the profile's glyph in the dashed circle while the usage cannot be read", () => {
    const meters = metersOf(FIXTURE_WORK, [], { usage: "unavailable" });
    const geometry = bandsGeometry(40, meters.entries, { centre: "glyph", hotDot: true });
    expect(geometry.empty).toBeDefined();
    const page = mount(<BandsCircle geometry={geometry} profile={FIXTURE_WORK} />);
    const ring = page.querySelector('circle[data-part="empty"]');
    expect(ring?.getAttribute("stroke-dasharray")).toBe("2 3");
    expect(page.querySelector(".vf-bands-glyph")).not.toBeNull();
    expect(page.querySelector('[data-part="hot-dot"]')).toBeNull();
  });

  it("wears the hot dot in --vf-orange, ringed in the ground it stands on, while a plan runs hot", () => {
    const meters = metersOf(FIXTURE_NATIVE, HOT);
    expect(meters.hot).toBe(true);
    const geometry = bandsGeometry(40, meters.entries, { centre: "glyph", hotDot: true });
    const page = mount(<BandsCircle geometry={geometry} profile={FIXTURE_NATIVE} />);
    const dot = page.querySelector<SVGElement>('[data-part="hot-dot"]');
    expect(dot?.style.fill).toBe("var(--vf-orange)");
    expect(dot?.style.stroke).toBe("var(--vf-bands-ground)");
  });

  it("paints tones through the stage's tokens, never a literal colour", () => {
    const meters = metersOf(FIXTURE_NATIVE, HOT);
    const geometry = bandsGeometry(212, meters.entries, { hit: true });
    const page = mount(<BandsCircle geometry={geometry} labelled />);
    const paints = [...page.querySelectorAll<SVGElement>("[data-part]")]
      .flatMap((node) => [node.style.stroke, node.style.fill])
      .filter((paint) => paint !== "" && paint !== "none" && paint !== "transparent");
    expect(paints.length).toBeGreaterThan(0);
    for (const paint of paints) {
      expect(paint, paint).toMatch(/var\(--vf-/);
      expect(paint, paint).not.toMatch(/#[\da-f]{3,8}\b/i);
    }
  });

  it("breathes a first read on the breath's class, its one loop", () => {
    const meters = metersOf(FIXTURE_NATIVE, []);
    expect(meters.entries.some((entry) => entry.kind === "first-read")).toBe(true);
    const geometry = bandsGeometry(40, meters.entries, { centre: "glyph" });
    const page = mount(<BandsCircle geometry={geometry} profile={FIXTURE_NATIVE} />);
    expect(page.querySelectorAll(".vf-bands-breath").length).toBeGreaterThan(0);
    expect(page.querySelectorAll(".vf-bands-breath")).toHaveLength(
      page.querySelectorAll('[data-part="breath"]').length,
    );
  });

  it("hands the plan a pointer is on at the open size, and lets it go", () => {
    const meters = metersOf(FIXTURE_NATIVE);
    const geometry = bandsGeometry(212, meters.entries, { hit: true });
    const onFocusPlan = vi.fn();
    const page = mount(<BandsCircle geometry={geometry} labelled onFocusPlan={onFocusPlan} />);
    const first = geometry.plans[0];
    const hit = page.querySelector(`path[data-hit="${first?.key}"]`);
    act(() => {
      hit?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
    expect(onFocusPlan).toHaveBeenLastCalledWith(first?.key);
    act(() => {
      hit?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
    });
    expect(onFocusPlan).toHaveBeenLastCalledWith(null);
  });

  it("says only the bands its circle draws, the hairline by its group's own word, said as the key (UM-6, UM-D31)", () => {
    const page = mount(
      <BandsKey
        items={[
          { band: "inner", words: "5 hours" },
          { band: "outer", words: "7 days" },
          { band: "hairline", words: "Opus" },
        ]}
      />,
    );
    const key = page.querySelector(".vf-profiles-key");
    expect(key?.textContent).toBe("5 hours7 daysOpus");
    expect(key?.getAttribute("aria-label")).toBe(
      "Inside, 5 hours; outside, 7 days; a hairline, Opus",
    );
    // a budget lights both bands, said as both
    const credits = mount(<BandsKey items={[{ band: "budget", words: "credits" }]} />);
    expect(credits.querySelector(".vf-profiles-key")?.getAttribute("aria-label")).toBe(
      "Both bands, credits",
    );
    // nothing to name: no key
    expect(mount(<BandsKey items={[]} />).querySelector(".vf-profiles-key")).toBeNull();
  });

  it("keeps the key on one line: no wrap, the last word giving way (UM-6; asked 2026-11-24)", () => {
    const rule = /\n\.vf-profiles-key \{[^}]*\}/u.exec(CSS)?.[0] ?? "";
    expect(rule).toContain("flex-wrap: nowrap;");
    expect(rule).toContain("white-space: nowrap;");
    expect(CSS).toContain("\n.vf-profiles-key-item:last-child {\n  flex: 0 1 auto;\n}");
    expect(/\n\.vf-profiles-key-word \{[^}]*text-overflow: ellipsis;/u.test(CSS)).toBe(true);
  });
});

/* ── the column ───────────────────────────────────────────────────────────── */

describe("the profiles column (UM-D21, UM-D19, UM-D22): said as DESIGN.md §9 says it", () => {
  it("with one profile is This Mac: a plain button that opens its popover, not pressable, and the add under it", () => {
    const circle = thisMac();
    const page = mount(<ProfilesColumnView {...column({ circles: [circle] })} />);
    const group = page.querySelector('.vf-profiles-column[role="group"]');
    expect(group?.getAttribute("aria-label")).toBe("Agent profiles");
    const buttons = [...page.querySelectorAll<HTMLButtonElement>(".vf-profiles-circle")];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute("aria-label")).toBe(
      `This Mac, tightest ${tightest(circle.meters)}%`,
    );
    expect(buttons[0]?.hasAttribute("aria-pressed")).toBe(false);
    const add = page.querySelector<HTMLButtonElement>(".vf-profiles-add");
    expect(add?.getAttribute("aria-label")).toBe("Add a profile…");
    expect(group?.lastElementChild?.contains(add ?? null)).toBe(true);
  });

  it("with several, each circle is the lens: a toggle pressed on the chosen profile, said with its lens words", () => {
    const circles = [thisMac(), work()];
    const page = mount(<ProfilesColumnView {...column({ circles, lens: true, chosen: "work" })} />);
    const [mac, chosen] = [...page.querySelectorAll<HTMLButtonElement>(".vf-profiles-circle")];
    expect(mac?.getAttribute("aria-pressed")).toBe("false");
    expect(mac?.getAttribute("aria-label")).toBe(
      `This Mac, tightest ${tightest(circles[0]?.meters as ProfileMeters)}%, click to show only its sessions`,
    );
    expect(chosen?.getAttribute("aria-pressed")).toBe("true");
    expect(chosen?.getAttribute("aria-label")).toBe(
      `Work, tightest ${tightest(circles[1]?.meters as ProfileMeters)}%, showing only its sessions`,
    );
  });

  it("says a circle with nothing on it in the Bands circle's own words: its usage unavailable, or no meters (§8 'Honest states')", () => {
    // the review: the dashed circle was said by its name alone ("Work"), its honest state unsaid
    const unread = (set: AgentProfileSet): ColumnCircle => ({
      set,
      meters: metersOf(set, [], { usage: "unavailable" }),
    });
    const said = (props: ProfilesColumnViewProps): (string | null)[] =>
      [...mount(<ProfilesColumnView {...props} />).querySelectorAll(".vf-profiles-circle")].map(
        (circle) => circle.getAttribute("aria-label"),
      );
    expect(said(column({ circles: [unread(FIXTURE_WORK)] }))).toEqual(["Work: usage unavailable"]);
    // a profile with no plans has no meters whether or not the usage can be read
    expect(
      said(column({ circles: [unread(FIXTURE_WORK), unread(FIXTURE_DEMO)], lens: true })),
    ).toEqual([
      "Work: usage unavailable, click to show only its sessions",
      "Client demo, no meters, click to show only its sessions",
    ]);
  });

  it("hands its acts back: a circle's click, the pointer on a circle and off it, the add", () => {
    const props = column({ circles: [thisMac(), work()], lens: true });
    const page = mount(<ProfilesColumnView {...props} />);
    const item = page.querySelector<HTMLElement>('.vf-profiles-item[data-profile="work"]');
    act(() => {
      item?.querySelector<HTMLButtonElement>(".vf-profiles-circle")?.click();
    });
    expect(props.onCircle).toHaveBeenCalledWith("work");
    act(() => {
      item?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
    expect(props.onPoint).toHaveBeenLastCalledWith("work");
    act(() => {
      page.querySelector<HTMLButtonElement>(".vf-profiles-add")?.click();
    });
    expect(props.onAdd).toHaveBeenCalledOnce();
  });

  it("draws the add disabled while Settings is open (nothing to open)", () => {
    const props = column({ canAdd: false });
    const page = mount(<ProfilesColumnView {...props} />);
    const add = page.querySelector<HTMLButtonElement>(".vf-profiles-add");
    expect(add?.disabled).toBe(true);
    act(() => add?.click());
    expect(props.onAdd).not.toHaveBeenCalled();
  });

  it("points the add at its card: AO-5's offer and fact, and where it opens", () => {
    const page = mount(<ProfilesColumnView {...column({ addOpen: true })} />);
    const card = page.querySelector(".vf-profiles-addcard");
    expect(card?.textContent).toBe(
      `${PROFILES_WORDS.add}${PROFILES_WORDS.offer} ${PROFILES_WORDS.fact}Opens Settings → Agent Profiles on New profile…`,
    );
    expect(
      mount(<ProfilesColumnView {...column()} />).querySelector(".vf-profiles-addcard"),
    ).toBeNull();
  });

  it("stands the limit moment in the add's card's place (UM-D23)", () => {
    const page = mount(
      <ProfilesColumnView {...column({ addOpen: true, moment: <p data-moment="">limit</p> })} />,
    );
    const slot = page.querySelector(".vf-profiles-add-item > .vf-profiles-moment");
    expect(slot?.querySelector("[data-moment]")).toBeTruthy();
    // the moment's card hides the add's card while it stands (it says nothing when it is not due). UM-R1 moved the
    // card to a portaled stand, so the rule reads the moment from the root and hides the stand wherever it stands
    expect(CSS).toMatch(
      /\.vf-godview:has\(\.vf-profiles-add-item > \.vf-profiles-moment > \*\)\s+\.vf-profiles-stand\[data-card="add"\] \{\s*display: none;/u,
    );
  });

  it("pointing at the limit card is not pointing at the add (UM-R4)", () => {
    const props = column({ moment: <p data-moment="">limit</p> });
    const page = mount(<ProfilesColumnView {...props} />);
    const slot = page.querySelector(".vf-profiles-add-item > .vf-profiles-moment");
    expect(slot).not.toBeNull();
    act(() => {
      slot
        ?.querySelector("[data-moment]")
        ?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
    expect(props.onPoint).not.toHaveBeenCalledWith(ADD_TARGET);
    // the add itself still is
    act(() => {
      page
        .querySelector(".vf-profiles-add")
        ?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
    expect(props.onPoint).toHaveBeenLastCalledWith(ADD_TARGET);
  });

  it("opens the popover of the profile it is told, and only that one", () => {
    const page = mount(
      <ProfilesColumnView
        {...column({ circles: [thisMac(), work()], lens: true, open: "work" })}
      />,
    );
    const pops = page.querySelectorAll(".vf-profiles-pop");
    expect(pops).toHaveLength(1);
    expect(
      page.querySelector('.vf-profiles-item[data-profile="work"] .vf-profiles-pop'),
    ).not.toBeNull();
    expect(
      page
        .querySelector('.vf-profiles-item[data-profile="work"] .vf-profiles-circle')
        ?.hasAttribute("data-open"),
    ).toBe(true);
  });
});

/* ── the popover ──────────────────────────────────────────────────────────── */

describe("the popover (DESIGN.md §8 'Godview's profiles column')", () => {
  function popover(
    circle: ColumnCircle,
    over: Partial<Parameters<typeof ProfilePopoverView>[0]> = {},
  ): Parameters<typeof ProfilePopoverView>[0] {
    return {
      circle,
      lens: false,
      chosen: false,
      focus: null,
      read: "Read a minute ago",
      canOpen: true,
      canRetry: true,
      chosenPlanFamily: null,
      onChoosePlan: vi.fn(),
      onClose: vi.fn(),
      onFocusPlan: vi.fn(),
      onOpenProfile: vi.fn(),
      onRetry: vi.fn(),
      ...over,
    };
  }

  it("heads with the profile's name, the default tag only among several, the reading's age and its ×", () => {
    const props = popover(thisMac(), { lens: true });
    const page = mount(<ProfilePopoverView {...props} />);
    const pop = page.querySelector('.vf-profiles-pop[role="dialog"]');
    expect(pop?.getAttribute("aria-label")).toBe("This Mac");
    expect(page.querySelector(".vf-profiles-pop-name")?.textContent).toBe("This Mac");
    expect(page.querySelector(".vf-profiles-pop-tag")?.textContent).toBe("default");
    expect(page.querySelector(".vf-profiles-pop-age")?.textContent).toBe("Read a minute ago");
    act(() => {
      page.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click();
    });
    expect(props.onClose).toHaveBeenCalledOnce();
    const alone = mount(<ProfilePopoverView {...popover(thisMac())} />);
    expect(alone.querySelector(".vf-profiles-pop-tag")).toBeNull();
  });

  it("draws the circle at 212 with its arcs answering the pointer, and the bands key under it", () => {
    const page = mount(<ProfilePopoverView {...popover(thisMac())} />);
    const circle = page.querySelector<HTMLElement>(".vf-profiles-pop .vf-bands");
    expect(circle?.style.width).toBe("212px");
    expect(circle?.getAttribute("role")).toBe("img");
    expect(page.querySelectorAll("path[data-hit]").length).toBeGreaterThan(0);
    expect(page.querySelector(".vf-profiles-key")).not.toBeNull();
  });

  it("lists one row per plan on the circle in its order: the title and Settings' C1 line for EVERY window", () => {
    const circle = thisMac();
    const page = mount(<ProfilePopoverView {...popover(circle)} />);
    const shown = circle.meters.entries.filter((entry) => entry.kind !== "no-meter");
    const rows = [...page.querySelectorAll<HTMLElement>(".vf-profiles-pop-row")];
    expect(rows.map((row) => row.dataset.plan)).toEqual(shown.map((entry) => entry.key));
    expect(rows.map((row) => row.querySelector(".vf-profiles-pop-row-title")?.textContent)).toEqual(
      shown.map((entry) => entry.title),
    );
    // 2026-11-16 (asked: "show all the meters of this agent, not just showing one"): every reading's row draws a
    // line per window, in the reading's order, and its lines say their own words, so its head says none
    const readings = shown.filter((entry) => entry.kind === "reading");
    expect(readings.some((entry) => entry.windows.length > 1)).toBe(true);
    for (const reading of readings) {
      const row = rows.find((each) => each.dataset.plan === reading.key);
      const items = [...(row?.querySelectorAll('.vf-profiles-usage [role="listitem"]') ?? [])];
      expect(items).toHaveLength(reading.windows.length);
      expect(
        items.map((item) => item.querySelector(".vf-profiles-usage-label")?.textContent),
      ).toEqual(reading.windows.map((window) => window.line.label));
      expect(row?.querySelector(".vf-profiles-pop-row-right")).toBeNull();
    }
  });

  it("says each plan's sign-in beside its title, veiled: never the address whole (2026-11-16)", () => {
    // made-up addresses only (example.com forms): one letter kept each side, three dots whatever the length
    expect(veiledAccount("kim@work.example · Northlight")).toBe("k•••@w•••.example");
    expect(veiledAccount("pat.doe@example.com")).toBe("p•••@e•••.com");
    expect(veiledAccount("averyverylongname@sub.example.org")).toBe("a•••@s•••.org");
    // a short local part says no more than a long one
    expect(veiledAccount("a@example.com")).toBe("a•••@e•••.com");
    // no "@": a handle, its first letter alone
    expect(veiledAccount("kimdev")).toBe("k•••");
    // odd input: no dot in the domain, an empty domain, an "@" first, spaces around, nothing
    expect(veiledAccount("x@localhost")).toBe("x•••@l•••");
    expect(veiledAccount("kim@")).toBe("k•••@");
    expect(veiledAccount("@example.com")).toBe("@•••");
    expect(veiledAccount("  pat@example.com  ")).toBe("p•••@e•••.com");
    expect(veiledAccount(undefined)).toBeUndefined();
    expect(veiledAccount("")).toBeUndefined();
    expect(veiledAccount(" · Northlight")).toBeUndefined();
    const circle = thisMac();
    const page = mount(<ProfilePopoverView {...popover(circle)} />);
    const named = circle.meters.entries.filter(
      (entry) => entry.kind !== "no-meter" && entry.plan?.account !== undefined,
    );
    expect(named.length).toBeGreaterThan(0);
    for (const entry of named) {
      const said = page.querySelector(
        `.vf-profiles-pop-row[data-plan="${entry.key}"] .vf-profiles-pop-row-account`,
      );
      expect(said?.textContent).toBe(veiledAccount(entry.plan?.account));
      // nothing of the row holds the address whole: no attribute, title, tooltip or test id
      const who = entry.plan?.account?.split(" · ")[0] ?? "";
      expect(who.length).toBeGreaterThan(1);
      const row = page.querySelector(`.vf-profiles-pop-row[data-plan="${entry.key}"]`);
      expect(row?.outerHTML).not.toContain(who);
    }
  });

  it("draws a plan's tier after its title: a badge, an empty capsule or nothing", () => {
    // Studio's tiers are made up (profiles-fixtures.ts): no agent sends one yet
    const studio: ColumnCircle = {
      set: FIXTURE_STUDIO,
      meters: metersOf(FIXTURE_STUDIO, FIXTURE_PROFILES_CONTEXT_TIERS.usage),
    };
    const page = mount(<ProfilePopoverView {...popover(studio)} />);
    const row = (plan: string): HTMLElement | null =>
      page.querySelector<HTMLElement>(`.vf-profiles-pop-row[data-plan="plan:${plan}"]`);
    const mark = (plan: string): Element | null | undefined =>
      row(plan)?.querySelector(".vf-profiles-pop-row-head > .vf-plan-tier");
    // every plan is a reading, so each has its row
    expect(studio.meters.entries.every((entry) => entry.kind === "reading")).toBe(true);
    // a label, as given, the 8-character one whole: right after the title, its words said once
    // for a reader, then the veiled sign-in
    const order = [
      "vf-profiles-pop-row-title",
      "sr-only",
      "vf-plan-tier",
      "vf-profiles-pop-row-account",
    ];
    for (const [plan, label] of [
      ["anthropic", "20x"],
      ["openai", "200"],
      ["xai", "Business"],
    ] as const) {
      expect(mark(plan)?.textContent, plan).toBe(label);
      expect(mark(plan)?.hasAttribute("data-unread"), plan).toBe(false);
      expect(mark(plan)?.getAttribute("aria-hidden"), plan).toBe("true");
      const head = [...(row(plan)?.querySelector(".vf-profiles-pop-row-head")?.children ?? [])];
      expect(
        head.map((part) => part.className),
        plan,
      ).toEqual(order);
      expect(head[1]?.textContent, plan).toBe(` ${label}`);
    }
    // the title stays the title: the tier rides beside it, never inside
    expect(row("openai")?.querySelector(".vf-profiles-pop-row-title")?.textContent).toBe(
      "ChatGPT Pro",
    );
    // ChatGPT Pro on a second sign-in, its tier not read, beside its family's "200": the capsule
    // empty and dashed, the badge's height and twice as wide, and silent
    const empty = mark("openai-2");
    expect(empty?.hasAttribute("data-unread")).toBe(true);
    expect(empty?.getAttribute("aria-hidden")).toBe("true");
    expect(empty?.textContent).toBe("");
    expect(empty?.querySelector("svg")?.getAttribute("width")).toBe("32");
    expect(empty?.querySelector("svg")?.getAttribute("height")).toBe("16");
    expect(row("openai-2")?.querySelector(".sr-only")).toBeNull();
    // Claude Max whose agent says it has no tier, beside its family's "20x": nothing; Copilot,
    // not read and alone in its family: nothing
    expect(row("anthropic-2")?.querySelector(".vf-plan-tier")).toBeNull();
    expect(row("github")?.querySelector(".vf-plan-tier")).toBeNull();
    // the spoken name joins title and label with a space: the row's choice and its lines' list
    expect(
      row("openai")?.querySelector(".vf-profiles-pop-row-choose")?.getAttribute("aria-label"),
    ).toBe("Show only ChatGPT Pro 200's sessions");
    expect(
      row("openai")?.querySelector('.vf-profiles-usage[role="list"]')?.getAttribute("aria-label"),
    ).toBe("ChatGPT Pro 200 usage");
    // with no badge the name is the title alone
    expect(
      row("openai-2")?.querySelector(".vf-profiles-pop-row-choose")?.getAttribute("aria-label"),
    ).toBe("Show only ChatGPT Pro's sessions");
  });

  it("draws nothing after a title while no sign-in reads a tier", () => {
    // the pinned puppeteer sends no tier, so every face draws what it drew before
    const page = mount(<ProfilePopoverView {...popover(thisMac())} />);
    expect(page.querySelector(".vf-plan-tier")).toBeNull();
    expect(thisMac().meters.entries.some((entry) => entry.plan?.tier !== undefined)).toBe(false);
  });

  it("says a plan's tier in the circle's words, as its row does", () => {
    const meters = metersOf(FIXTURE_STUDIO, FIXTURE_PROFILES_CONTEXT_TIERS.usage);
    const plans = bandsGeometry(212, meters.entries).plans;
    const of = (plan: string): string =>
      plans.find((each) => each.key === `plan:${plan}`)?.words ?? "";
    // a label joins the title; none, or a tier not read, leaves the title alone
    expect(of("openai").startsWith("ChatGPT Pro 200: ")).toBe(true);
    expect(of("anthropic").startsWith("Claude Max 20x: ")).toBe(true);
    expect(of("xai")).toMatch(/ Business: \d+%/u);
    expect(of("openai-2").startsWith("ChatGPT Pro: ")).toBe(true);
    expect(of("anthropic-2").startsWith("Claude Max: ")).toBe(true);
    // the circle's own words are its plans' words
    const page = mount(<ProfilePopoverView {...popover({ set: FIXTURE_STUDIO, meters })} />);
    const image = page.querySelector('[role="img"][aria-label^="Usage: "]');
    const said = image?.getAttribute("aria-label");
    expect(said).toMatch(/(?:^Usage: |; )ChatGPT Pro 200: \d+%/u);
    expect(said).toMatch(/(?:^Usage: |; )ChatGPT Pro: \d+%/u);
  });

  it("keeps a plan's tier on its line with no meter, and in its family", () => {
    // the tier names the plan, not its reading: ChatGPT Pro at "200" reads no window, so it is a
    // line of its own, which still says its badge, and its sibling not read keeps the capsule
    const namer = FIXTURE_STUDIO.plans?.find((plan) => plan.id === "openai")?.namedBy;
    expect(namer).toBeDefined();
    const rows = FIXTURE_PROFILES_CONTEXT_TIERS.usage.map((row) =>
      row.profileId === namer ? { ...row, metrics: [] } : row,
    );
    const meters = metersOf(FIXTURE_STUDIO, rows);
    const quiet = meters.entries.find((entry) => entry.key === "plan:openai");
    expect(quiet?.kind === "no-meter" && quiet.why).toBe("no-windows");
    const page = mount(<ProfilePopoverView {...popover({ set: FIXTURE_STUDIO, meters })} />);
    const line = [...page.querySelectorAll(".vf-profiles-pop-none")].find((each) =>
      each.textContent?.startsWith("ChatGPT Pro"),
    );
    expect(line?.querySelector(".vf-plan-tier")?.textContent).toBe("200");
    expect(line?.querySelector(".sr-only")?.textContent).toBe(" 200");
    const sibling = page.querySelector('.vf-profiles-pop-row[data-plan="plan:openai-2"]');
    expect(sibling?.querySelector(".vf-plan-tier[data-unread]")).not.toBeNull();
  });

  it("counts a plan whose agent shows no meter in its family, and draws it no mark", () => {
    // ChatGPT Pro at "200", its agent reporting no usage: its line names the agent, not the plan,
    // so it holds no badge, and its sibling not read still wears the capsule, as on the phone
    const namer = FIXTURE_STUDIO.plans?.find((plan) => plan.id === "openai")?.namedBy;
    expect(namer).toBeDefined();
    const rows = FIXTURE_PROFILES_CONTEXT_TIERS.usage.map((row) =>
      row.profileId === namer ? { ...row, state: "unsupported" as const, metrics: [] } : row,
    );
    const meters = metersOf(FIXTURE_STUDIO, rows);
    const quiet = meters.entries.find((entry) => entry.key === "plan:openai");
    expect(quiet?.kind === "no-meter" && quiet.why).toBe("unreported");
    const page = mount(<ProfilePopoverView {...popover({ set: FIXTURE_STUDIO, meters })} />);
    const line = [...page.querySelectorAll(".vf-profiles-pop-none")].find((each) =>
      each.textContent?.endsWith("shows no meter"),
    );
    expect(line).toBeDefined();
    expect(line?.querySelector(".vf-plan-tier")).toBeNull();
    expect(line?.querySelector(".sr-only")).toBeNull();
    const sibling = page.querySelector('.vf-profiles-pop-row[data-plan="plan:openai-2"]');
    expect(sibling?.querySelector(".vf-plan-tier[data-unread]")).not.toBeNull();
  });

  it("draws no badge for a tier the contract cannot read, and no capsule beside it", () => {
    // labels past 8 characters, with a space or an underscore: the feed's parse reads each as not
    // read, never as none, and keeps its plan
    const malformed = AgentProfileSet.parse({
      ...FIXTURE_STUDIO,
      plans: (FIXTURE_STUDIO.plans ?? []).map((plan) =>
        plan.id === "openai"
          ? { ...plan, account: { ...plan.account, planTier: { label: "Pro 200" } } }
          : plan.id === "anthropic"
            ? { ...plan, account: { ...plan.account, planTier: { label: "max_20x" } } }
            : plan.id === "xai"
              ? { ...plan, account: { ...plan.account, planTier: { label: "Business1" } } }
              : plan,
      ),
    });
    expect(malformed.plans?.map((plan) => [plan.id, plan.account?.planTier])).toEqual([
      ["anthropic", undefined],
      ["openai", undefined],
      ["xai", undefined],
      ["openai-2", undefined],
      ["github", undefined],
      ["anthropic-2", {}],
    ]);
    const meters = metersOf(malformed, FIXTURE_PROFILES_CONTEXT_TIERS.usage);
    const page = mount(<ProfilePopoverView {...popover({ set: malformed, meters })} />);
    // no badge, and so no family with a label: no empty capsule either
    expect(page.querySelector(".vf-plan-tier")).toBeNull();
    expect(page.querySelector(".vf-profiles-pop-row .sr-only")).toBeNull();
    expect(
      page
        .querySelector('.vf-profiles-pop-row[data-plan="plan:openai"] .vf-profiles-pop-row-choose')
        ?.getAttribute("aria-label"),
    ).toBe("Show only ChatGPT Pro's sessions");
  });

  it("hands the tier's capsule the head's default tag ring, in Godview's mode", () => {
    // on the rows, so a row's head and a plan's line with no meter wear the same ring
    expect(CSS).toMatch(
      /\n\.vf-profiles-pop-rows \{\n {2}--vf-plan-tier-ring: var\(--vf-profiles-solid-ring\);/u,
    );
    // the column's sheet draws none of the badge's own look: that is the one view's, in Settings'
    expect(CSS).not.toMatch(/\.vf-plan-tier\b/u);
  });

  it("draws Settings' C1 lines in a row at its width × 12 (§8), each with its words at its end", () => {
    // the line measures its track's height (UsageLineView), so its now line follows; 2026-11-16: the 196 cap went
    // with the one line, and each line says its own reset in a third column
    expect(CSS).not.toMatch(/\n\.vf-profiles-pop-row-meter \{[^}]*max-width/u);
    expect(CSS).toContain(
      "\n.vf-profiles-pop-row-meter .vf-profiles-usage-track {\n  height: 12px;\n}",
    );
    // UM-6: the label's 22 and its 10 (32), the track, and the reset's end cap in 66 (64 and its 2), the cap 14 beside
    // the 12 track
    expect(CSS).toMatch(
      /\n\.vf-profiles-pop-row-meter \.vf-profiles-usage \{[^}]*grid-template-columns: 32px minmax\(0, 1fr\) 66px;/u,
    );
    expect(CSS).toMatch(
      /\n\.vf-profiles-pop-row-meter \.vf-profiles-usage-cap \{[^}]*height: 14px;/u,
    );
    expect(CSS).not.toMatch(
      /\.vf-profiles-pop-row-meter \.vf-profiles-usage-reset \{[^}]*display: none/u,
    );
  });

  it("holds each band of the key in its own 16 × 11 box, so the bands stand before their words (2026-11-16)", () => {
    // `.vf-bands-drawing` is absolute at inset 0: in an unpositioned span the three bands left their words and
    // stacked at the card's top-left corner, the icon called "weird" (2026-11-16)
    const rule = /\n\.vf-profiles-key-band \{[^}]*\}/u.exec(CSS)?.[0] ?? "";
    expect(rule).toContain("position: relative;");
    expect(rule).toContain("width: 16px;");
    expect(rule).toContain("height: 11px;");
    const circle = thisMac();
    const page = mount(<ProfilePopoverView {...popover(circle)} />);
    const bands = [...page.querySelectorAll(".vf-profiles-key-item > .vf-profiles-key-band")];
    // UM-6: one band for each word the circle's key names
    const items = bandsKeyOf(circle.meters.entries);
    expect(items.length).toBeGreaterThan(0);
    expect(bands).toHaveLength(items.length);
    for (const band of bands) expect(band.querySelector("svg.vf-bands-drawing")).not.toBeNull();
    expect(
      [...page.querySelectorAll(".vf-profiles-key-word")].map((word) => word.textContent),
    ).toEqual(items.map((item) => item.words));
  });

  it("reads the card's sign-ins again from the head's ↻, beside ×, and says so while it reads (UM-6, UM-D30 R1)", () => {
    const circle = work();
    const onRefresh = vi.fn();
    const page = mount(<ProfilePopoverView {...popover(circle, { onRefresh })} />);
    // the age, ↻ and × stand together at the head's end, in that order
    const end = page.querySelector(".vf-profiles-pop-end");
    expect([...(end?.children ?? [])].map((child) => child.className)).toEqual([
      "vf-profiles-pop-age",
      "vf-profiles-pop-refresh",
      "vf-profiles-pop-close",
    ]);
    const refresh = page.querySelector<HTMLButtonElement>(".vf-profiles-pop-refresh");
    expect(refresh?.getAttribute("aria-label")).toBe("Refresh usage");
    expect(refresh?.getAttribute("aria-busy")).toBe("false");
    expect(refresh?.querySelector(".vf-glyph")).not.toBeNull();
    act(() => refresh?.click());
    // every sign-in a plan on the circle is read by, once each, as Retry reads one
    const ids = refreshIds(circle.meters);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    expect(onRefresh).toHaveBeenCalledWith(ids);
    // while it reads: it takes no press, it is busy, and the age says so
    act(() =>
      root?.render(<ProfilePopoverView {...popover(circle, { onRefresh, refreshing: true })} />),
    );
    const busy = page.querySelector<HTMLButtonElement>(".vf-profiles-pop-refresh");
    expect(busy?.disabled).toBe(true);
    expect(busy?.getAttribute("aria-busy")).toBe("true");
    expect(page.querySelector(".vf-profiles-pop-age")?.textContent).toBe("Reading usage…");
  });

  it("offers ↻ only where the usage door can read again, and the card holds a sign-in to read (UM-6)", () => {
    const onRefresh = vi.fn();
    const off = mount(<ProfilePopoverView {...popover(work(), { onRefresh, canRetry: false })} />);
    expect(off.querySelector(".vf-profiles-pop-refresh")).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    const none = mount(<ProfilePopoverView {...popover(work())} />);
    expect(none.querySelector(".vf-profiles-pop-refresh")).toBeNull();
    // × still stands at the head's end
    expect(none.querySelector(".vf-profiles-pop-end > .vf-profiles-pop-close")).not.toBeNull();
  });

  it("turns ↻ while it reads, a turn every 0.9s, and stills it with Godview's animations off and under Reduce Motion (UM-6)", () => {
    expect(CSS).toMatch(
      /\n\.vf-profiles-pop-refresh\[aria-busy="true"\] > \.vf-glyph \{\n {2}animation: vf-profiles-turn 0\.9s linear infinite;/u,
    );
    expect(CSS).toMatch(
      /\.vf-godview\[data-godview-animations="off"\] \.vf-profiles-pop-refresh\[aria-busy="true"\] > \.vf-glyph \{\n {2}animation: none;/u,
    );
    const reduced = CSS.slice(CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(
      /\.vf-profiles-pop-refresh\[aria-busy="true"\] > \.vf-glyph \{\n {4}animation: none;/u,
    );
  });

  it("marks a window that runs out first under its bar, and its cap keeps its reset (UM-6, UM-D29 A)", () => {
    // the first plan's five hours: 80% of it gone at 91%, its reset an hour off: out in ~25m, before it
    const rows = withNamer(FIXTURE_WORK, (row) => ({
      ...row,
      metrics: row.metrics.map((metric, index) =>
        index === 0
          ? {
              ...metric,
              usedPercent: 91,
              durationMinutes: 300,
              resetsAt: new Date(NOW.getTime() + 60 * 60_000).toISOString(),
            }
          : metric,
      ),
    }));
    const meters = metersOf(FIXTURE_WORK, rows);
    const entry = meters.entries.find(
      (each) => each.kind === "reading" && each.plan?.id === FIXTURE_WORK.plans?.[0]?.id,
    );
    if (entry?.kind !== "reading") throw new Error("expected the first plan's reading");
    const window = entry.windows[0];
    expect(window?.forecast?.short).toBe("out in ~25m");
    const page = mount(<ProfilePopoverView {...popover({ set: FIXTURE_WORK, meters })} />);
    const line = page.querySelector<HTMLElement>(
      `.vf-profiles-pop-row[data-plan="${entry.key}"] [role="listitem"]`,
    );
    const tick = line?.querySelector<HTMLElement>(".vf-profiles-usage-tick");
    expect(Number.parseFloat(tick?.style.left ?? "")).toBeCloseTo((80 * 100) / 91, 6);
    expect(line?.querySelector(".vf-profiles-usage-out-words")?.textContent).toBe("out in ~25m");
    // the cap keeps the reset's clock, and never the forecast
    const time = new Date(NOW.getTime() + 60 * 60_000).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    expect(line?.querySelector(".vf-profiles-usage-cap")?.textContent).toBe(time);
    // the row's button covers its lines, so their words ride its tooltip, how far off the reset is with them
    const choose = page.querySelector<HTMLButtonElement>(
      `.vf-profiles-pop-row[data-plan="${entry.key}"] .vf-profiles-pop-row-choose`,
    );
    const tip = choose?.getAttribute("title")?.split("\n") ?? [];
    expect(tip).toHaveLength(entry.windows.length);
    expect(tip[0]).toBe(line?.getAttribute("aria-label"));
    expect(tip[0]).toContain(`resets at ${time}, in 1h`);
  });

  it("says a kept reading's age once, at its row's head, and forecasts nothing (UM-6)", () => {
    const fetchedAt = new Date(NOW.getTime() - 32 * 60_000).toISOString();
    const rows = withNamer(FIXTURE_WORK, (row) => ({
      ...row,
      state: "unavailable" as const,
      stale: true,
      fetchedAt,
    }));
    const meters = metersOf(FIXTURE_WORK, rows);
    const entry = meters.entries.find(
      (each) => each.kind === "reading" && each.plan?.id === FIXTURE_WORK.plans?.[0]?.id,
    );
    if (entry?.kind !== "reading") throw new Error("expected the first plan's reading");
    expect(entry.right.kind).toBe("kept");
    const page = mount(<ProfilePopoverView {...popover({ set: FIXTURE_WORK, meters })} />);
    const row = page.querySelector<HTMLElement>(`.vf-profiles-pop-row[data-plan="${entry.key}"]`);
    expect(
      row?.querySelector(".vf-profiles-pop-row-head .vf-profiles-pop-row-right")?.textContent,
    ).toBe("as of 32m ago");
    // each line keeps its cap, says no age of its own, and marks no forecast
    const lines = [...(row?.querySelectorAll<HTMLElement>('[role="listitem"]') ?? [])];
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.querySelector(".vf-profiles-usage-out")).toBeNull();
      if (!line.classList.contains("is-passed")) {
        expect(line.querySelector(".vf-profiles-usage-age")).toBeNull();
      }
    }
  });

  /** The reading rows of a circle, with the bare and the union key of each. */
  function readingRows(circle: ColumnCircle): { key: string; union: string; title: string }[] {
    return circle.meters.entries
      .filter((entry) => entry.kind === "reading")
      .map((entry) => ({
        key: entry.key,
        union: `${circle.set.id}/${entry.key}`,
        title: entry.title,
      }));
  }
  const rowOf = (page: HTMLElement, key: string): HTMLElement =>
    page.querySelector<HTMLElement>(`.vf-profiles-pop-row[data-plan="${key}"]`) as HTMLElement;
  const chooseButton = (row: HTMLElement | null): HTMLButtonElement | null =>
    row?.querySelector<HTMLButtonElement>("button.vf-profiles-pop-row-choose") ?? null;

  it("a plan's row is a toggle: a pressable button stretched over it, handing back ‹set›/‹key›; the others dim; a need row has none (UM-5a)", () => {
    const circle = thisMac();
    const [first, second] = readingRows(circle);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) return;
    const props = popover(circle);
    const page = mount(<ProfilePopoverView {...props} />);
    const row = rowOf(page, first.key);
    // still a list's row: the C1 line and its [role=listitem] are found inside a div
    expect(row.tagName).toBe("DIV");
    expect(row.querySelector('[role="listitem"]')).not.toBeNull();
    const button = chooseButton(row);
    expect(button?.getAttribute("aria-pressed")).toBe("false");
    expect(button?.getAttribute("aria-label")).toBe(`Show only ${first.title}'s sessions`);
    expect(row.firstElementChild).toBe(button);
    act(() => button?.click());
    expect(props.onChoosePlan).toHaveBeenCalledWith(first.union);

    const chosen = mount(
      <ProfilePopoverView {...popover(circle, { chosenPlanFamily: [first.union] })} />,
    );
    const on = rowOf(chosen, first.key);
    expect(on.hasAttribute("data-pressed")).toBe(true);
    expect(on.hasAttribute("data-dim")).toBe(false);
    expect(chooseButton(on)?.getAttribute("aria-pressed")).toBe("true");
    const other = rowOf(chosen, second.key);
    expect(other.hasAttribute("data-dim")).toBe(true);
    expect(other.hasAttribute("data-pressed")).toBe(false);
    // the numbers are the design's: the ready fill and a 1.5 inset ring, the others at 50%
    expect(CSS).toMatch(
      /\.vf-profiles-pop-row\[data-pressed\] \{[^}]*color-mix\(in srgb, var\(--vf-foreground\) 8%, transparent\);[^}]*inset 0 0 0 1\.5px var\(--vf-foreground\);/u,
    );
    expect(CSS).toMatch(/\.vf-profiles-pop-row\[data-dim\] \{[^}]*opacity: 0\.5;/u);

    const retrying = metersOf(
      FIXTURE_WORK,
      withNamer(FIXTURE_WORK, (entry) => ({ ...entry, state: "unavailable", metrics: [] })),
    );
    const need = retrying.entries.find((entry) => entry.kind === "needs-you");
    const needPage = mount(
      <ProfilePopoverView {...popover({ set: FIXTURE_WORK, meters: retrying })} />,
    );
    expect(chooseButton(rowOf(needPage, need?.key ?? ""))).toBeNull();
  });

  /** Work with its first plan's reading down: a row that needs you (Retry) beside rows that can be chosen. */
  function retryingWork(): {
    circle: ColumnCircle;
    need: PlanMeter;
    other: { key: string; union: string; title: string };
  } {
    const meters = metersOf(
      FIXTURE_WORK,
      withNamer(FIXTURE_WORK, (entry) => ({ ...entry, state: "unavailable", metrics: [] })),
    );
    const circle = { set: FIXTURE_WORK, meters };
    const need = meters.entries.find((entry) => entry.kind === "needs-you");
    const [other] = readingRows(circle);
    if (need === undefined || other === undefined)
      throw new Error("fixture: no need or no reading");
    return { circle, need, other };
  }

  it("a chosen plan that turns to need you draws no press, and the foot stops offering the click it cannot take (UM-5a)", () => {
    const { circle, need } = retryingWork();
    const page = mount(
      <ProfilePopoverView
        {...popover(circle, { chosenPlanFamily: [`${circle.set.id}/${need.key}`] })}
      />,
    );
    const row = rowOf(page, need.key);
    expect(row.hasAttribute("data-pressed")).toBe(false);
    expect(row.querySelector("[aria-pressed]")).toBeNull();
    // the filter stands, so the rows that can be chosen stay dim and can move it; nothing there can be clicked again
    expect(page.querySelector(".vf-profiles-pop-lens")?.textContent).toBe(
      "Click a plan to show only its sessions",
    );
  });

  it("a row that needs you keeps its full ink while another plan is chosen: it holds an act (UM-5a)", () => {
    const { circle, need, other } = retryingWork();
    const page = mount(
      <ProfilePopoverView {...popover(circle, { chosenPlanFamily: [other.union] })} />,
    );
    expect(rowOf(page, need.key).hasAttribute("data-dim")).toBe(false);
    expect(rowOf(page, other.key).hasAttribute("data-pressed")).toBe(true);
  });

  it("with one profile and no plan that can be chosen the foot offers none, and Agent Profiles… stands (UM-5a)", () => {
    const { circle } = retryingWork();
    const needsOnly: ColumnCircle = {
      set: circle.set,
      meters: {
        ...circle.meters,
        entries: circle.meters.entries.filter((entry) => entry.kind === "needs-you"),
      },
    };
    const allNeed = mount(<ProfilePopoverView {...popover(needsOnly)} />);
    expect(allNeed.querySelector(".vf-profiles-pop-lens")).toBeNull();
    expect(allNeed.querySelector(".vf-profiles-pop-foot button")?.textContent).toBe(
      "Agent Profiles…",
    );
    const unreadable: ColumnCircle = {
      set: FIXTURE_NATIVE,
      meters: metersOf(FIXTURE_NATIVE, READINGS, { usage: "unavailable" }),
    };
    expect(unreadable.meters.entries.every((entry) => entry.kind === "no-meter")).toBe(true);
    const none = mount(<ProfilePopoverView {...popover(unreadable)} />);
    expect(none.querySelector(".vf-profiles-pop-lens")).toBeNull();
    // with several profiles the lens's words stand: the circle can always be clicked
    const lens = mount(<ProfilePopoverView {...popover(unreadable, { lens: true })} />);
    expect(lens.querySelector(".vf-profiles-pop-lens")?.textContent).toContain("Click it to show");
  });

  it("twins: a family's row draws pressed in the other profile's popover, and its click clears (UM-5a)", () => {
    const circle = thisMac();
    const [first] = readingRows(circle);
    if (first === undefined) throw new Error("no reading row");
    const props = popover(circle, {
      chosenPlanFamily: [first.union, "work/plan:anthropic"],
    });
    const page = mount(<ProfilePopoverView {...props} />);
    const button = chooseButton(rowOf(page, first.key));
    expect(button?.getAttribute("aria-pressed")).toBe("true");
    act(() => button?.click());
    expect(props.onChoosePlan).toHaveBeenCalledWith(null);
  });

  it("an arc in the open circle chooses as its row does; a need arc chooses nothing, and the popover stays (UM-5a)", () => {
    const circle = thisMac();
    const [first] = readingRows(circle);
    if (first === undefined) throw new Error("no reading row");
    const props = popover(circle);
    const page = mount(<ProfilePopoverView {...props} />);
    const arc = page.querySelector(`path[data-hit="${first.key}"]`);
    expect(arc?.hasAttribute("data-choosable")).toBe(true);
    act(() => arc?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(props.onChoosePlan).toHaveBeenCalledWith(first.union);
    expect(props.onClose).not.toHaveBeenCalled();

    const retrying = metersOf(
      FIXTURE_WORK,
      withNamer(FIXTURE_WORK, (entry) => ({ ...entry, state: "unavailable", metrics: [] })),
    );
    const need = retrying.entries.find((entry) => entry.kind === "needs-you");
    const needProps = popover({ set: FIXTURE_WORK, meters: retrying });
    const needPage = mount(<ProfilePopoverView {...needProps} />);
    const needArc = needPage.querySelector(`path[data-hit="${need?.key}"]`);
    expect(needArc?.hasAttribute("data-choosable")).toBe(false);
    act(() => needArc?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(needProps.onChoosePlan).not.toHaveBeenCalled();
  });

  it("says what a plan needs with its act: Sign in opens the profile's page, Retry reads that sign-in again", () => {
    const retrying = metersOf(
      FIXTURE_WORK,
      withNamer(FIXTURE_WORK, (row) => ({ ...row, state: "unavailable", metrics: [] })),
    );
    const retry = retrying.entries.find((entry) => entry.kind === "needs-you");
    expect(retry?.kind === "needs-you" && retry.need).toBe("retry");
    const props = popover({ set: FIXTURE_WORK, meters: retrying });
    const page = mount(<ProfilePopoverView {...props} />);
    const row = page.querySelector<HTMLElement>(`.vf-profiles-pop-row[data-plan="${retry?.key}"]`);
    expect(row?.querySelector(".vf-profiles-pop-row-right")?.textContent).toBe("couldn't read");
    act(() => {
      row?.querySelector<HTMLButtonElement>(".vf-profiles-pop-row-act")?.click();
    });
    expect(props.onRetry).toHaveBeenCalledWith([retry?.profileId]);

    const signing = metersOf(
      FIXTURE_WORK,
      withNamer(FIXTURE_WORK, (each) => ({ ...each, state: "unauthenticated", metrics: [] })),
    );
    const signIn = signing.entries.find((entry) => entry.kind === "needs-you");
    const asks = popover({ set: FIXTURE_WORK, meters: signing });
    const page2 = mount(<ProfilePopoverView {...asks} />);
    const row2 = page2.querySelector<HTMLElement>(
      `.vf-profiles-pop-row[data-plan="${signIn?.key}"]`,
    );
    expect(row2?.querySelector(".vf-profiles-pop-row-right")?.textContent).toBe("not signed in");
    expect(row2?.querySelector(".vf-profiles-pop-row-act")?.textContent).toBe("Sign in");
    act(() => {
      row2?.querySelector<HTMLButtonElement>(".vf-profiles-pop-row-act")?.click();
    });
    expect(asks.onOpenProfile).toHaveBeenCalledWith("work");
  });

  it("offers no act it cannot take: Sign in and Agent Profiles… draw disabled while Settings is open, and no Retry stands without a door that reads again (§8 'No act is inert')", () => {
    // the review: both stayed enabled and did nothing while Settings was open, as Retry did with no door to ask
    const signing = metersOf(
      FIXTURE_WORK,
      withNamer(FIXTURE_WORK, (each) => ({ ...each, state: "unauthenticated", metrics: [] })),
    );
    const shut = popover({ set: FIXTURE_WORK, meters: signing }, { canOpen: false });
    const page = mount(<ProfilePopoverView {...shut} />);
    const opens = [
      page.querySelector<HTMLButtonElement>(".vf-profiles-pop-row-act"),
      page.querySelector<HTMLButtonElement>(".vf-profiles-pop-open"),
    ];
    expect(opens.map((button) => button?.textContent)).toEqual(["Sign in", "Agent Profiles…"]);
    for (const button of opens) {
      expect(button?.disabled).toBe(true);
      act(() => button?.click());
    }
    expect(shut.onOpenProfile).not.toHaveBeenCalled();
    // off, their words wear t4 at full opacity (§2.4 "Off"), as the add's `plus` does
    for (const off of [".vf-profiles-pop-row-act:disabled", ".vf-profiles-pop-open:disabled"]) {
      expect(CSS).toContain(`\n${off} {\n  color: var(--vf-text-faint);\n  cursor: default;\n}`);
    }

    const retrying = metersOf(
      FIXTURE_WORK,
      withNamer(FIXTURE_WORK, (row) => ({ ...row, state: "unavailable", metrics: [] })),
    );
    const retry = retrying.entries.find((entry) => entry.kind === "needs-you");
    const blind = mount(
      <ProfilePopoverView
        {...popover({ set: FIXTURE_WORK, meters: retrying }, { canRetry: false })}
      />,
    );
    const row = blind.querySelector(`.vf-profiles-pop-row[data-plan="${retry?.key}"]`);
    expect(row?.querySelector(".vf-profiles-pop-row-right")?.textContent).toBe("couldn't read");
    expect(row?.querySelector(".vf-profiles-pop-row-act")).toBeNull();
  });

  it("says an agent with no meter in a line of its own", () => {
    const circle = thisMac();
    const none = circle.meters.entries.filter(
      (entry) => entry.kind === "no-meter" && entry.why !== "unavailable",
    );
    const page = mount(<ProfilePopoverView {...popover(circle)} />);
    expect(
      [...page.querySelectorAll(".vf-profiles-pop-none")].map((line) => line.textContent),
    ).toEqual(
      none.map((entry) =>
        entry.kind === "no-meter" && entry.why === "unreported"
          ? `${entry.agent} shows no meter`
          : entry.title,
      ),
    );
  });

  it("says a plan no agent named, or whose reading holds no window, by its title alone, as the phone does (§9 ‹for James›)", () => {
    // "shows no meter" is an agent that reports no usage; said of the other two it would be false of an agent
    // that meters (UM-D3, one meter everywhere; the phone since UM-4d)
    const circle = thisMac();
    const first = circle.meters.entries[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    const none = (why: NoMeterReason, key: string, title: string): PlanMeter => ({
      key,
      provider: first.provider,
      agent: first.agent,
      title,
      profiles: first.profiles,
      kind: "no-meter",
      why,
    });
    const meters: ProfileMeters = {
      ...circle.meters,
      entries: [
        none("unreported", "agent:quiet", first.agent),
        none("unnamed", "plan:unnamed", "Team plan"),
        none("no-windows", "agent:empty", "Empty reading"),
      ],
    };
    const page = mount(<ProfilePopoverView {...popover({ set: circle.set, meters })} />);
    expect(
      [...page.querySelectorAll(".vf-profiles-pop-none")].map((line) => line.textContent),
    ).toEqual([`${first.agent} shows no meter`, "Team plan", "Empty reading"]);
    // each keeps its agent's mark
    expect(
      page.querySelectorAll(".vf-profiles-pop-none > .vf-profiles-pop-none-mark"),
    ).toHaveLength(3);
  });

  it.each([
    ["three days off, by its day and clock", 3 * 24 * 60],
    ["ten minutes past, now", -10],
  ])("says each window's reset as Settings' line does: %s (§9 ‹for James›)", (_, minutes) => {
    const at = new Date(NOW.getTime() + minutes * 60_000);
    // every window of the plan Work's first namer reads, its reset moved
    const rows = withNamer(FIXTURE_WORK, (row) => ({
      ...row,
      metrics: row.metrics.map((metric) => ({ ...metric, resetsAt: at.toISOString() })),
    }));
    const meters = metersOf(FIXTURE_WORK, rows);
    const entry = meters.entries.find(
      (each) => each.kind === "reading" && each.plan?.id === FIXTURE_WORK.plans?.[0]?.id,
    );
    expect(entry?.kind).toBe("reading");
    if (entry?.kind !== "reading") return;
    expect(entry.tightest.line.reset).toBe(resetWords(at, NOW));
    const page = mount(<ProfilePopoverView {...popover({ set: FIXTURE_WORK, meters })} />);
    const said = [
      ...page.querySelectorAll(`.vf-profiles-pop-row[data-plan="${entry.key}"] [role="listitem"]`),
    ].map((item) => item.getAttribute("aria-label"));
    // every window's line, in the reading's order, said on the clock as Settings' line says it (UM-6, §9 "A
    // reading"): three days off by its day and clock and how far off it is; one whose reset has come says when it
    // reset and the reading's age (§8 "A window read before its reset")
    const time = at.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    expect(said).toEqual(
      entry.windows.map(({ line, passed }) => {
        const age = passed && entry.right.words !== "" ? entry.right.words : undefined;
        const words = passed
          ? `, reset at ${time}${age !== undefined ? `, ${age}` : ""}`
          : `, resets ${resetWords(at, NOW)}, in 3d`;
        return `${line.group !== undefined ? `${line.group.label}, ` : ""}${line.label}: ${Math.round(
          line.usedPercent,
        )}% used${words}${line.hot ? ", ahead of pace" : ""}`;
      }),
    );
  });

  it("while the usage cannot be read, says the profile's one line, never a line per agent (§9)", () => {
    // the review: each agent said "‹agent›: usage unavailable", words §9 does not rule; the profile's are ruled
    const meters = metersOf(FIXTURE_WORK, [], { usage: "unavailable" });
    expect(
      meters.entries.filter((entry) => entry.kind === "no-meter" && entry.why === "unavailable")
        .length,
    ).toBeGreaterThan(1);
    const page = mount(<ProfilePopoverView {...popover({ set: FIXTURE_WORK, meters })} />);
    const lines = [...page.querySelectorAll(".vf-profiles-pop-none")].map(
      (line) => line.textContent ?? "",
    );
    expect(lines.filter((line) => line.endsWith(": usage unavailable"))).toEqual([
      "Work: usage unavailable",
    ]);
  });

  it("dims every other plan to 28% while the pointer is on one, on the circle and in the rows", () => {
    const circle = thisMac();
    const shown = circle.meters.entries.filter((entry) => entry.kind !== "no-meter");
    const [first, second] = shown;
    expect(second).toBeDefined();
    const page = mount(<ProfilePopoverView {...popover(circle, { focus: first?.key ?? null })} />);
    const others = page.querySelectorAll<SVGElement>(`path[data-plan="${second?.key}"][data-part]`);
    expect(others.length).toBeGreaterThan(0);
    for (const arc of others) expect(arc.style.opacity).toBe("0.28");
    expect(
      page
        .querySelector(`.vf-profiles-pop-row[data-plan="${first?.key}"]`)
        ?.hasAttribute("data-focus"),
    ).toBe(true);
  });

  it("feet: with several profiles the lens's words, with one the plan's words; Agent Profiles… opens that profile", () => {
    const unchosen = mount(<ProfilePopoverView {...popover(work(), { lens: true })} />);
    expect(unchosen.querySelector(".vf-profiles-pop-lens")?.textContent).toBe(
      "Click it to show only Work's sessions",
    );
    const chosen = mount(<ProfilePopoverView {...popover(work(), { lens: true, chosen: true })} />);
    expect(chosen.querySelector(".vf-profiles-pop-lens")?.textContent).toBe(
      "Showing only Work's sessions · click it again for all",
    );
    const props = popover(thisMac());
    const alone = mount(<ProfilePopoverView {...props} />);
    expect(alone.querySelector(".vf-profiles-pop-lens")?.textContent).toBe(
      "Click a plan to show only its sessions",
    );
    const reading = thisMac().meters.entries.find((entry) => entry.kind === "reading");
    const showing = mount(
      <ProfilePopoverView
        {...popover(thisMac(), { chosenPlanFamily: [`native/${reading?.key}`] })}
      />,
    );
    expect(showing.querySelector(".vf-profiles-pop-lens")?.textContent).toBe(
      "Showing one plan's sessions · click it again for all",
    );
    const open = alone.querySelector<HTMLButtonElement>(".vf-profiles-pop-foot button");
    expect(open?.textContent).toBe("Agent Profiles…");
    act(() => open?.click());
    expect(props.onOpenProfile).toHaveBeenCalledWith("native");
  });

  it("says the reading's age, or that the first is on its way", () => {
    const meters = metersOf(FIXTURE_NATIVE);
    const newest = Math.max(
      ...meters.entries.flatMap((entry) =>
        entry.kind === "reading" ? [Date.parse(entry.fetchedAt)] : [],
      ),
    );
    expect(readWords(meters, new Date(newest + 60_000))).toBe("Read a minute ago");
    expect(readWords(meters, new Date(newest + 5 * 60_000))).toBe("Read 5 minutes ago");
    expect(readWords(metersOf(FIXTURE_NATIVE, []), NOW)).toBe("Reading usage…");
  });

  // A GUARD, green on arrival (item 274, UM-274-D4 A, 2026-11-10): the head says the batch's
  // newest read, so a meter kept from an older reading (its own `fetchedAt`) never ages it. It
  // reddens only if the head ever reads a meter's own read.
  it("P1: the head says the newest read whatever a kept meter's own read", () => {
    const twoHoursBefore = (at: string) => new Date(Date.parse(at) - 2 * 3_600_000).toISOString();
    const kept = READINGS.map((row) => ({
      ...row,
      metrics: row.metrics.map((metric, index) =>
        index === 0 ? metric : { ...metric, fetchedAt: twoHoursBefore(row.fetchedAt) },
      ),
    }));
    expect(kept.some((row) => row.metrics.some((metric) => metric.fetchedAt !== undefined))).toBe(
      true,
    );
    const meters = metersOf(FIXTURE_NATIVE, kept);
    const newest = Math.max(
      ...meters.entries.flatMap((entry) =>
        entry.kind === "reading" ? [Date.parse(entry.fetchedAt)] : [],
      ),
    );
    expect(readWords(meters, new Date(newest + 60_000))).toBe("Read a minute ago");
  });
});

/* ── the cards layer (UM-R1; DESIGN.md §8 "Where the cards stand") ──────────── */

describe("the cards layer (UM-R1): a card stands above the terminals, in the column's own hover and keys", () => {
  const GODVIEW_CSS = readFileSync(join(HERE, "..", "src", "godview", "godview.css"), "utf8");
  const cards = (props: Partial<ProfilesColumnViewProps>): ProfilesColumnViewProps =>
    column({ circles: [thisMac(), work()], lens: true, open: "work", ...props });

  it("stands an open card in the given layer, not in the item", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumnView {...cards({ cardLayer: target })} />);
    const stand = target.querySelector('.vf-profiles-stand[data-profile="work"]');
    expect(stand).not.toBeNull();
    expect(stand?.querySelector('.vf-profiles-pop[role="dialog"]')).not.toBeNull();
    expect(page.querySelector(".vf-profiles-item .vf-profiles-pop")).toBeNull();
    // the add's card stands in the same layer, said by its own mark
    const addTarget = cardLayer();
    mount(<ProfilesColumnView {...cards({ open: null, addOpen: true, cardLayer: addTarget })} />);
    expect(
      addTarget.querySelector('.vf-profiles-stand[data-card="add"] .vf-profiles-addcard'),
    ).not.toBeNull();
  });

  it("carries the pointer across the portal: pointing at the stand is pointing at its circle", () => {
    const target = cardLayer();
    const props = cards({ cardLayer: target });
    mount(<ProfilesColumnView {...props} />);
    const stand = target.querySelector('.vf-profiles-stand[data-profile="work"]');
    expect(stand).not.toBeNull();
    act(() => {
      stand?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
    expect(props.onPoint).toHaveBeenLastCalledWith("work");
  });

  it("renders in place with no layer (the catalog)", () => {
    const page = mount(<ProfilesColumnView {...cards({})} />);
    const stand = page.querySelector('.vf-profiles-item[data-profile="work"] .vf-profiles-stand');
    expect(stand).not.toBeNull();
    expect(stand?.querySelector(".vf-profiles-pop")).not.toBeNull();
    // the in-place geometry is named: the pill's padding 6 plus §8's 16, the same 16 the app draws
    expect(CSS).toMatch(
      /\n\.vf-profiles-stand \{[^}]*position: absolute;[^}]*left: calc\(100% \+ 22px\);[^}]*top: -6px;/u,
    );
    // the card itself no longer places itself
    expect(CSS).not.toMatch(
      /\n\.vf-profiles-pop,\n\.vf-profiles-addcard \{[^}]*position: absolute/u,
    );
  });

  describe("places the card at the item's top less 6, 16 right of the pill, clamped to the layer", () => {
    const box = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

    function placed(
      layerBox: DOMRect,
      standHeight: number,
      layout?: { width: number; height: number },
    ): CSSStyleDeclaration | undefined {
      const target = cardLayer();
      if (layout) {
        vi.spyOn(target, "clientWidth", "get").mockReturnValue(layout.width);
        vi.spyOn(target, "clientHeight", "get").mockReturnValue(layout.height);
      }
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        if (this === target) return layerBox;
        if (this.classList.contains("vf-profiles-column")) return box(13, 64, 52, 200);
        if (this.classList.contains("vf-profiles-item")) return box(19, 120, 40, 40);
        if (this.classList.contains("vf-profiles-stand")) return box(0, 0, 566, standHeight);
        return box(0, 0, 0, 0);
      });
      mount(<ProfilesColumnView {...cards({ cardLayer: target })} />);
      return target.querySelector<HTMLElement>(".vf-profiles-stand")?.style;
    }

    it("stands at its natural top when it fits", () => {
      const style = placed(box(0, 64, 1000, 600), 300);
      expect(style?.left).toBe("81px");
      expect(style?.top).toBe("50px");
      expect(style?.maxWidth).toBe("903px");
      expect(style?.maxHeight).toBe("600px");
    });

    it("is lifted at the layer's foot", () => {
      expect(placed(box(0, 64, 1000, 600), 590)?.top).toBe("10px");
    });

    it("in a layer too short for it, stands at the layer's top, held at its height", () => {
      const style = placed(box(0, 64, 1000, 200), 590);
      expect(style?.top).toBe("0px");
      expect(style?.maxHeight).toBe("200px");
      // §8 "held at the room's height and scrolls": the card takes the stand's bounds, and scrolls
      const card = /\n\.vf-profiles-pop,\n\.vf-profiles-addcard \{[^}]*\}/u.exec(CSS)?.[0] ?? "";
      expect(card).toContain("max-width: inherit;");
      expect(card).toContain("max-height: inherit;");
      expect(card).toContain("overflow-y: auto;");
    });

    it("stands in the layer's own pixels while the cover scales the stage (the monitor's clientWidth || rect)", () => {
      // the layer's box drawn at twice its layout: every screen distance is halved into the layer's pixels
      const style = placed(box(0, 64, 2000, 1200), 300, { width: 1000, height: 600 });
      expect(style?.left).toBe("49px");
      expect(style?.top).toBe("22px");
      expect(style?.maxWidth).toBe("935px");
      expect(style?.maxHeight).toBe("600px");
    });

    it("places again when the room moves: a ResizeObserver over the layer and the stand", () => {
      const observers: { fire: () => void; targets: Element[] }[] = [];
      vi.stubGlobal(
        "ResizeObserver",
        class {
          private readonly entry: { fire: () => void; targets: Element[] };
          constructor(callback: () => void) {
            this.entry = { fire: callback, targets: [] };
            observers.push(this.entry);
          }
          observe(target: Element): void {
            this.entry.targets.push(target);
          }
          unobserve(): void {}
          disconnect(): void {}
        },
      );
      try {
        const room = box(0, 64, 1000, 600);
        expect(placed(room, 590)?.top).toBe("10px");
        const target = layer as HTMLElement;
        const stand = target.querySelector<HTMLElement>(".vf-profiles-stand");
        const placing = observers.find((each) => each.targets.includes(target));
        expect(placing?.targets).toContain(stand);
        Object.assign(room, { height: 500, bottom: 564 });
        act(() => placing?.fire());
        expect(stand?.style.top).toBe("0px");
        expect(stand?.style.maxHeight).toBe("500px");
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  it("Tab from the open circle enters the portaled card, Shift+Tab from its first control returns", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumnView {...cards({ cardLayer: target })} />);
    const circle = page.querySelector<HTMLButtonElement>(
      '[data-profile="work"] .vf-profiles-circle',
    );
    const first = target.querySelector<HTMLButtonElement>(
      ".vf-profiles-stand button:not(:disabled)",
    );
    expect(first).not.toBeNull();
    circle?.focus();
    const forward = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => {
      circle?.dispatchEvent(forward);
    });
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    const back = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      first?.dispatchEvent(back);
    });
    expect(document.activeElement).toBe(circle);
  });

  it("Tab from a circle whose card is not the open one walks on as the DOM does", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumnView {...cards({ cardLayer: target })} />);
    const other = page.querySelector<HTMLButtonElement>(
      '[data-profile="native"] .vf-profiles-circle',
    );
    other?.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => {
      other?.dispatchEvent(tab);
    });
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(other);
  });

  it("a press inside a pinned card leaves it pinned", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
    act(() => {
      page.querySelector<HTMLButtonElement>('[data-profile="work"] .vf-profiles-circle')?.click();
    });
    const pop = target.querySelector(".vf-profiles-pop");
    expect(pop).not.toBeNull();
    act(() => {
      pop?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    });
    expect(target.querySelector(".vf-profiles-pop")).not.toBeNull();
  });

  it("a plan's row in a portaled card chooses through the layer, and closing the card keeps the plan (UM-5a over UM-R)", () => {
    const target = cardLayer();
    const onChoosePlan = vi.fn();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target, onChoosePlan })} />);
    const circle = page.querySelector<HTMLButtonElement>(
      '[data-profile="work"] .vf-profiles-circle',
    );
    act(() => circle?.click());
    const choose = target.querySelector<HTMLButtonElement>("button.vf-profiles-pop-row-choose");
    expect(choose).not.toBeNull();
    act(() => {
      choose?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
      choose?.click();
    });
    expect(onChoosePlan).toHaveBeenCalledTimes(1);
    expect(onChoosePlan.mock.calls[0]?.[0]).toMatch(/^work\//u);
    expect(target.querySelector(".vf-profiles-pop")).not.toBeNull();
    act(() => {
      choose?.focus();
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
    expect(document.activeElement).toBe(circle);
    expect(onChoosePlan).toHaveBeenCalledTimes(1);
  });

  it("names the layer: z 30, no pointer of its own, the stand takes the pointer, and both themes point its tokens", () => {
    const layerRule = /\n\.vf-monitor-cards \{[^}]*\}/u.exec(CSS)?.[0] ?? "";
    expect(layerRule).toContain("position: absolute;");
    // 2026-11-16 (DESIGN.md §8 "Where the chrome stands"): the CRT layers' 30, after them in the root, so a card
    // wears neither the scanlines nor the vignette; under the head's 31
    expect(layerRule).toContain("z-index: 30;");
    expect(layerRule).toContain("pointer-events: none;");
    expect(layerRule).toMatch(
      /inset: calc\(var\(--vf-godview-head-reserve\) \+ 8px\) 0 var\(--vf-godview-panes-foot\) 0;/u,
    );
    expect(CSS).toMatch(/\n\.vf-profiles-stand \{[^}]*pointer-events: auto;/u);
    // a portaled card stands outside the column, so the layer carries the column's sans and the Bands circle's inks
    // (and since WL-1, 2026-11-23, the work column's pill, the profiles column's twin; since PF-24, 2026-12-22, the
    // layer the pane header's cards stand in)
    const inks =
      /\n\.vf-monitor-cards,\n\.vf-profiles-column,\n\.vf-work-column,\n\.vf-header-cards \{[^}]*\}/u.exec(
        CSS,
      )?.[0] ?? "";
    expect(inks).toContain("font-family: var(--vf-font-sans);");
    expect(inks).toContain("--vf-bands-ink: var(--vf-foreground);");
    expect(inks).toContain("--vf-bands-attention: var(--vf-monitor-ink-attention);");
    for (const theme of ["light", "dark"]) {
      expect(CSS).toContain(`\n.vf-godview.theme-${theme} .vf-monitor-cards`);
      expect(CSS).toContain(`\n.vf-godview.theme-${theme} .vf-header-cards`);
    }
    // one popover: the header's cards wear this solid, ring and shadow, and say none of their own
    const popover =
      /\n\.vf-profiles-pop,\n\.vf-profiles-addcard,\n\.vf-header-card,\n\.vf-header-list \{[^}]*\}/u.exec(
        CSS,
      )?.[0] ?? "";
    expect(popover).toContain("background: var(--vf-profiles-solid);");
    expect(popover).toContain("var(--vf-profiles-solid-shadow);");
    // the deck composites while a card stands, as for the tuning panel (a promoted WebGPU canvas)
    expect(GODVIEW_CSS).toMatch(
      /\.vf-godview:has\(\.vf-monitor-cards > \*\) \.vf-godview-terminal-deck \{\s*opacity: 0\.999;/u,
    );
  });
});

/* ── the reach (UM-R2; DESIGN.md §8 "The reach") ─────────────────────────── */

describe("the reach (UM-R2): the pointer can cross to its card", () => {
  beforeEach(() => {
    // the setTimeout pair alone: `now` is pinned, so the clock's interval never starts
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const over = (node: Element | null | undefined): void => {
    act(() => {
      node?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
  };
  const out = (node: Element | null | undefined): void => {
    act(() => {
      node?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
    });
  };
  const wait = (ms: number): void => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };
  /** 2026-11-16 (§8 "The reach", `aim.ts`): the pointer travels right into the shown card, and on the way crosses onto
   * `node`. The shown card stands at x 100, from y 40 to 440 (jsdom lays nothing out, so its box is given). */
  const heading = (layer: HTMLElement, node: Element | null | undefined): void => {
    const cards = layer.querySelectorAll<HTMLElement>(".vf-profiles-pop, .vf-profiles-addcard");
    for (const card of cards) {
      card.getBoundingClientRect = () =>
        ({ left: 100, top: 40, right: 666, bottom: 440, width: 566, height: 400 }) as DOMRect;
    }
    act(() => {
      for (const x of [40, 46, 52]) {
        const y = 100 + (x - 40) / 3;
        window.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y }));
      }
      const over = new PointerEvent("pointerover", { bubbles: true, clientX: 58, clientY: 106 });
      node?.dispatchEvent(over);
    });
  };
  const setup = (): {
    target: HTMLElement;
    item: (id: string) => HTMLElement | null;
    stand: (id: string) => Element | null;
  } => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
    return {
      target,
      item: (id) => page.querySelector<HTMLElement>(`.vf-profiles-item[data-profile="${id}"]`),
      stand: (id) => target.querySelector(`.vf-profiles-stand[data-profile="${id}"]`),
    };
  };

  it("keeps the card through the grace and closes after it", () => {
    const { item, stand } = setup();
    over(item("work"));
    expect(stand("work")).not.toBeNull();
    out(item("work"));
    wait(319);
    expect(stand("work")).not.toBeNull();
    wait(1);
    expect(stand("work")).toBeNull();
  });

  it("a card reached within the grace stays", () => {
    const { item, stand } = setup();
    over(item("work"));
    out(item("work"));
    wait(100);
    over(stand("work"));
    wait(1000);
    expect(stand("work")).not.toBeNull();
  });

  it("a move to another circle takes the card at once when it is not on its way into the card (2026-11-16)", () => {
    // Asked: "make it more instant". A pass up or down the pill swaps the card on every circle it reaches
    const { item, stand } = setup();
    over(item("native"));
    out(item("native"));
    over(item("work"));
    expect(stand("work")).not.toBeNull();
    expect(stand("native")).toBeNull();
    out(item("work"));
    over(item("native"));
    expect(stand("native")).not.toBeNull();
    expect(stand("work")).toBeNull();
  });

  it("a circle brushed on the way into the card waits out the dwell, and reaching the card cancels it", () => {
    const { item, stand, target } = setup();
    over(item("native"));
    out(item("native"));
    heading(target, item("work"));
    wait(119);
    expect(stand("native")).not.toBeNull();
    expect(stand("work")).toBeNull();
    wait(1);
    expect(stand("work")).not.toBeNull();
    expect(stand("native")).toBeNull();
    // toward Work's card, brushing This Mac, then onto the shown card first
    out(item("work"));
    heading(target, item("native"));
    wait(100);
    over(stand("work"));
    wait(1000);
    expect(stand("work")).not.toBeNull();
    expect(stand("native")).toBeNull();
  });

  it("opens at once with nothing showing, and bridges the gap to the card (§8: 22 wide, from the item's edge)", () => {
    const { item, stand } = setup();
    over(item("work"));
    expect(stand("work")).not.toBeNull();
    const bridge = /\n\.vf-profiles-stand::before \{[^}]*\}/u.exec(CSS)?.[0] ?? "";
    expect(bridge).toContain("position: absolute;");
    expect(bridge).toContain("right: 100%;");
    expect(bridge).toContain("width: 22px;");
    expect(bridge).toMatch(/top: 0;[^}]*bottom: 0;/u);
    // a ::before with no content generates no box, so no bridge
    expect(bridge).toContain('content: "";');
  });

  it("the real crossing is no leave: out of the circle onto its stand, and between the card's own controls", () => {
    // what a browser fires: out and over carry each other's node, so React's enter/leave walks the portal, where the
    // bare `out`s above read as a leave of the whole tree. An item that listened for out would arm the grace here.
    const { item, stand, target } = setup();
    const cross = (from: Element | null | undefined, to: Element | null | undefined): void => {
      act(() => {
        from?.dispatchEvent(
          new PointerEvent("pointerout", { bubbles: true, relatedTarget: to ?? null }),
        );
        to?.dispatchEvent(
          new PointerEvent("pointerover", { bubbles: true, relatedTarget: from ?? null }),
        );
      });
    };
    over(item("work"));
    cross(item("work"), stand("work"));
    wait(1000);
    expect(stand("work")).not.toBeNull();
    cross(target.querySelector(".vf-profiles-pop"), target.querySelector(".vf-profiles-pop-close"));
    wait(1000);
    expect(stand("work")).not.toBeNull();
  });

  it("a close cancels the armed dwell: no card opens after the person closed it", () => {
    const { item, target } = setup();
    over(item("work"));
    act(() => item("work")?.querySelector<HTMLButtonElement>(".vf-profiles-circle")?.click());
    out(item("work"));
    over(item("native"));
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    wait(1000);
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
  });

  it("a pinned card counts as showing: a circle brushed on the way into it waits the dwell before it peeks (§8 'The reach')", () => {
    const { item, stand, target } = setup();
    act(() => item("work")?.querySelector<HTMLButtonElement>(".vf-profiles-circle")?.click());
    heading(target, item("native"));
    wait(119);
    expect(stand("work")).not.toBeNull();
    expect(stand("native")).toBeNull();
    wait(1);
    expect(stand("native")).not.toBeNull();
  });

  it("the add's card counts as showing and can be reached: its stand holds the pointer, and a circle on the way into it waits the dwell", () => {
    const target = cardLayer();
    const page = mount(
      <ProfilesColumn {...controller({ cardLayer: target, openNewProfile: vi.fn() })} />,
    );
    const zone = page.querySelector(".vf-profiles-add-zone");
    const add = (): Element | null => target.querySelector('.vf-profiles-stand[data-card="add"]');
    const work = (): Element | null =>
      target.querySelector('.vf-profiles-stand[data-profile="work"]');
    over(zone);
    expect(add()).not.toBeNull();
    out(zone);
    wait(100);
    over(add());
    wait(1000);
    expect(add()).not.toBeNull();
    out(add());
    heading(target, page.querySelector('.vf-profiles-item[data-profile="work"]'));
    wait(119);
    expect(add()).not.toBeNull();
    expect(work()).toBeNull();
    wait(1);
    expect(work()).not.toBeNull();
    expect(add()).toBeNull();
  });

  it("knows a trip into the card from a pass along the pill (aim.ts)", () => {
    const card = { left: 100, top: 40, bottom: 440 };
    // right and a little down, toward the card's near edge: on its way in
    expect(headingInto({ x: 40, y: 100 }, { x: 58, y: 106 }, card)).toBe(true);
    // at a corner, within the slack: from (40, 40) through (60, 37) the line meets the card's edge (x 100) at y 31,
    // inside the slack, between its corner (28, the top held out 12) and the card's top (40)
    expect(headingInto({ x: 40, y: 40 }, { x: 60, y: 37 }, card)).toBe(true);
    // straight down the pill, or down with a drift right steeper than 2: a pass, never a trip
    expect(headingInto({ x: 40, y: 100 }, { x: 40, y: 150 }, card)).toBe(false);
    expect(headingInto({ x: 40, y: 100 }, { x: 44, y: 130 }, card)).toBe(false);
    // left, away from the card, or past its edge already
    expect(headingInto({ x: 58, y: 100 }, { x: 40, y: 100 }, card)).toBe(false);
    expect(headingInto({ x: 120, y: 100 }, { x: 130, y: 100 }, card)).toBe(false);
    // right, but aimed past the card's foot
    expect(headingInto({ x: 40, y: 400 }, { x: 60, y: 440 }, card)).toBe(false);
  });

  it("with no add to open, pointing at it shows nothing: the next circle opens at once", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
    over(page.querySelector(".vf-profiles-add-zone"));
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    over(page.querySelector('.vf-profiles-item[data-profile="work"]'));
    expect(target.querySelector('.vf-profiles-stand[data-profile="work"]')).not.toBeNull();
  });

  it("opens no card while the terminals fill the window: not by the pointer, not by a press; the lens still chooses (§8 'Pinned')", () => {
    // the review: `covered` closed a card only as it turned true, and maximize only fades the stage, so a circle behind
    // the deck was still reachable, and the card it opened stood in the z 13 layer over the full-window terminals
    const onChoose = vi.fn();
    const target = cardLayer();
    const page = mount(
      <ProfilesColumn
        {...controller({ cardLayer: target, covered: true, onChoose, openNewProfile: vi.fn() })}
      />,
    );
    const work = page.querySelector<HTMLElement>('.vf-profiles-item[data-profile="work"]');
    over(work);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    over(page.querySelector(".vf-profiles-add-zone"));
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    act(() => work?.querySelector<HTMLButtonElement>(".vf-profiles-circle")?.click());
    expect(onChoose).toHaveBeenCalledWith("work");
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
  });

  it("while the limit card stands, pointing at the add holds no hidden card, and the next circle opens at once (§8 'The add')", () => {
    // the review: a `display: none` stand still matched `:has(.vf-monitor-cards > *)` and read as "showing", so the
    // deck re-composited with no card on screen and the next circle waited a dwell with nothing to replace
    const target = cardLayer();
    const page = mount(
      <ProfilesColumn
        {...controller({
          cardLayer: target,
          openNewProfile: vi.fn(),
          moment: <p data-moment="">limit</p>,
        })}
      />,
    );
    const zone = page.querySelector(".vf-profiles-add-zone");
    over(zone);
    expect(target.children).toHaveLength(0);
    out(zone);
    over(page.querySelector('.vf-profiles-item[data-profile="work"]'));
    expect(target.querySelector('.vf-profiles-stand[data-profile="work"]')).not.toBeNull();
  });
});

/* ── closing is one act (UM-R3; DESIGN.md §8 "Pinned") ─────────────────────── */

describe("closing is one act (UM-R3): the pin, the pointer's hold and the keyboard go together", () => {
  const over = (node: Element | null | undefined): void => {
    act(() => {
      node?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
  };
  const click = (node: HTMLElement | null | undefined): void => {
    act(() => node?.click());
  };
  const esc = (): void => {
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
  };
  const circleOf = (page: HTMLElement, id: string): HTMLButtonElement | null =>
    page.querySelector<HTMLButtonElement>(`[data-profile="${id}"] .vf-profiles-circle`);
  const itemOf = (page: HTMLElement, id: string): HTMLElement | null =>
    page.querySelector<HTMLElement>(`.vf-profiles-item[data-profile="${id}"]`);

  it("one profile: a second click closes the card under the pointer and releases the keys", () => {
    const target = cardLayer();
    const page = mount(
      <ProfilesColumn {...controller({ sets: [FIXTURE_NATIVE], cardLayer: target })} />,
    );
    over(itemOf(page, "native"));
    click(circleOf(page, "native"));
    expect(target.querySelector(".vf-profiles-pop")).not.toBeNull();
    expect(monitorHoldsKeys()).toBe(true);
    click(circleOf(page, "native"));
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
  });

  it("Esc closes the card under the pointer and releases the keys", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
    over(itemOf(page, "work"));
    click(circleOf(page, "work"));
    expect(target.querySelector(".vf-profiles-pop")).not.toBeNull();
    esc();
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
  });

  it("the card leaving hands the keyboard to its circle", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
    click(circleOf(page, "work"));
    const close = target.querySelector<HTMLButtonElement>(".vf-profiles-pop-close");
    close?.focus();
    expect(document.activeElement).toBe(close);
    esc();
    expect(document.activeElement).toBe(circleOf(page, "work"));
  });

  it("closes before Settings: Agent Profiles… hands focus home, then opens", () => {
    const target = cardLayer();
    let focused: Element | null = null;
    const openProfile = vi.fn(() => {
      focused = document.activeElement;
    });
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target, openProfile })} />);
    click(circleOf(page, "work"));
    const open = target.querySelector<HTMLButtonElement>(".vf-profiles-pop-open");
    open?.focus();
    click(open);
    expect(openProfile).toHaveBeenCalledWith("work");
    expect(focused).toBe(circleOf(page, "work"));
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
  });

  it("drops the pin when Settings opens", () => {
    const target = cardLayer();
    const props = controller({ cardLayer: target, openProfile: vi.fn() });
    const page = mount(<ProfilesColumn {...props} />);
    click(circleOf(page, "work"));
    expect(monitorHoldsKeys()).toBe(true);
    act(() => root?.render(<ProfilesColumn {...props} openProfile={undefined} />));
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
  });

  it("× is one close: the pointer lets go, the pin drops, the keyboard goes home, the keys are released", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
    over(itemOf(page, "work"));
    click(circleOf(page, "work"));
    const close = target.querySelector<HTMLButtonElement>(".vf-profiles-pop-close");
    close?.focus();
    click(close);
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
    expect(document.activeElement).toBe(circleOf(page, "work"));
    expect(monitorHoldsKeys()).toBe(false);
  });

  it("Settings opening some other way is the same close: the pointer lets go and the keyboard goes home", () => {
    const target = cardLayer();
    const props = controller({ cardLayer: target, openProfile: vi.fn() });
    const page = mount(<ProfilesColumn {...props} />);
    over(itemOf(page, "work"));
    click(circleOf(page, "work"));
    target.querySelector<HTMLButtonElement>(".vf-profiles-pop-close")?.focus();
    act(() => root?.render(<ProfilesColumn {...props} openProfile={undefined} />));
    expect(target.querySelector(".vf-profiles-pop")).toBeNull();
    expect(document.activeElement).toBe(circleOf(page, "work"));
  });

  it("leaves the keyboard where it is when the card does not hold it", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    try {
      elsewhere.focus();
      click(circleOf(page, "work"));
      esc();
      expect(target.querySelector(".vf-profiles-pop")).toBeNull();
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });

  it("grace expiry and a dwell swap are the pointer's: with the keyboard outside the column they hand it nowhere", () => {
    // UM-R-F (c4) rewrote this row. It put the keyboard inside the card, and since focus counts as pointing that card
    // now stays past the grace, and a dwell that takes it hands the keyboard to its circle ("focus is pointing" below).
    // What stays true: a timer moves no keyboard that was never in the column.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    try {
      const target = cardLayer();
      const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
      const out = (node: Element | null | undefined): void => {
        act(() => {
          node?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
        });
      };
      const wait = (ms: number): void => {
        act(() => {
          vi.advanceTimersByTime(ms);
        });
      };
      act(() => elsewhere.focus());
      // a grace: the card leaves, and the keyboard stays where it was
      over(itemOf(page, "work"));
      out(itemOf(page, "work"));
      wait(320);
      expect(target.querySelector(".vf-profiles-stand")).toBeNull();
      expect(document.activeElement).toBe(elsewhere);
      // a dwell: the card is swapped, and neither circle takes the keyboard
      over(itemOf(page, "native"));
      out(itemOf(page, "native"));
      over(itemOf(page, "work"));
      wait(120);
      expect(target.querySelector('.vf-profiles-stand[data-profile="work"]')).not.toBeNull();
      expect(target.querySelector('.vf-profiles-stand[data-profile="native"]')).toBeNull();
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
      vi.useRealTimers();
    }
  });

  it("shows no add card while the add is disabled", () => {
    const page = mount(<ProfilesColumnView {...column({ addOpen: true, canAdd: false })} />);
    expect(page.querySelector(".vf-profiles-addcard")).toBeNull();
  });

  it("says whether a circle's popover is open, and which (§8 'Said')", () => {
    const circles = [thisMac(), work()];
    const page = mount(<ProfilesColumnView {...column({ circles, lens: true, open: "work" })} />);
    const shut = circleOf(page, "native");
    const open = circleOf(page, "work");
    expect(shut?.getAttribute("aria-expanded")).toBe("false");
    expect(shut?.hasAttribute("aria-controls")).toBe(false);
    expect(open?.getAttribute("aria-expanded")).toBe("true");
    const controls = open?.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    expect(page.querySelector(`[id="${controls}"][role="dialog"]`)).not.toBeNull();
  });
});

/* ── the pinned tell (UM-R-F, c3; DESIGN.md §8 "A circle") ─────────────────── */

describe("the pinned tell (UM-R-F, c3): a pinned card's circle wears the ready fill, a pointed one does not", () => {
  // the UM-R5 rows' helper, copied: one rule's block of the column's sheet
  const block = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    return new RegExp(`\\n${escaped} \\{[^}]*\\}`, "u").exec(CSS)?.[0] ?? "";
  };
  const circleOf = (page: HTMLElement, id: string): HTMLButtonElement | null =>
    page.querySelector<HTMLButtonElement>(`[data-profile="${id}"] .vf-profiles-circle`);

  it("wears the ready fill on a pinned card's circle, after the hover, so it wins under the pointer (§8 'A circle')", () => {
    expect(block(".vf-profiles-circle[data-pinned]")).toContain(
      "background: color-mix(in srgb, var(--vf-foreground) 8%, transparent);",
    );
    const hover = CSS.indexOf("\n.vf-profiles-circle:hover,\n.vf-profiles-circle[data-open] {");
    expect(hover).toBeGreaterThan(-1);
    expect(CSS.indexOf("\n.vf-profiles-circle[data-pinned] {")).toBeGreaterThan(hover);
  });

  it("the tell is the pin's: on the pinned circle while another circle peeks, and gone with the pin (c2 kept)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const target = cardLayer();
      const page = mount(<ProfilesColumn {...controller({ cardLayer: target })} />);
      act(() => circleOf(page, "work")?.click());
      expect(circleOf(page, "work")?.hasAttribute("data-pinned")).toBe(true);
      expect(circleOf(page, "native")?.hasAttribute("data-pinned")).toBe(false);
      // the peek: This Mac's card stands over Work's, and the pin's tell stays on Work's circle
      act(() => {
        page
          .querySelector('.vf-profiles-item[data-profile="native"]')
          ?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      });
      act(() => {
        vi.advanceTimersByTime(120);
      });
      expect(target.querySelector('.vf-profiles-stand[data-profile="native"]')).not.toBeNull();
      expect(circleOf(page, "work")?.hasAttribute("data-pinned")).toBe(true);
      expect(circleOf(page, "native")?.hasAttribute("data-pinned")).toBe(false);
      // closing is one act: the pin goes, and its tell with it
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
      expect(circleOf(page, "work")?.hasAttribute("data-pinned")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a pointed card's circle wears no tell; a pinned one does (the view)", () => {
    const page = mount(<ProfilesColumnView {...column({ open: "native", pinned: true })} />);
    expect(circleOf(page, "native")?.hasAttribute("data-pinned")).toBe(true);
    act(() => root?.render(<ProfilesColumnView {...column({ open: "native", pinned: false })} />));
    expect(circleOf(page, "native")?.hasAttribute("data-pinned")).toBe(false);
  });
});

/* ── focus is pointing (UM-R-F, c4; DESIGN.md §8 "Focus is pointing") ────────── */

describe("focus is pointing (UM-R-F, c4): the keyboard on a circle shows its card, and Tab walks on", () => {
  let elsewhere: HTMLButtonElement | null = null;
  /** a button outside the column, where the keyboard can go */
  const outside = (): HTMLButtonElement => {
    elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    return elsewhere;
  };
  afterEach(() => {
    elsewhere?.remove();
    elsewhere = null;
  });
  const over = (node: Element | null | undefined): void => {
    act(() => {
      node?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
  };
  const out = (node: Element | null | undefined): void => {
    act(() => {
      node?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
    });
  };
  const wait = (ms: number): void => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };
  const focus = (node: HTMLElement | null | undefined): void => {
    act(() => node?.focus());
  };
  const key = (node: Element | null | undefined, name: string): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    act(() => {
      node?.dispatchEvent(event);
    });
    return event;
  };
  const circleOf = (page: HTMLElement, id: string): HTMLButtonElement | null =>
    page.querySelector<HTMLButtonElement>(`[data-profile="${id}"] .vf-profiles-circle`);
  const itemOf = (page: HTMLElement, id: string): HTMLElement | null =>
    page.querySelector<HTMLElement>(`.vf-profiles-item[data-profile="${id}"]`);
  const standOf = (target: HTMLElement, id: string): HTMLElement | null =>
    target.querySelector<HTMLElement>(`.vf-profiles-stand[data-profile="${id}"]`);
  const setup = (
    props: Partial<ProfilesColumnProps> = {},
  ): { target: HTMLElement; page: HTMLElement } => {
    const target = cardLayer();
    const page = mount(<ProfilesColumn {...controller({ cardLayer: target, ...props })} />);
    return { target, page };
  };

  it("focus on a circle shows its card at once, holds no keys, and says it is open", () => {
    const { target, page } = setup();
    focus(circleOf(page, "work"));
    expect(standOf(target, "work")).not.toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
    expect(circleOf(page, "work")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("focus moving to another circle swaps the card at once, with no dwell", () => {
    const { target, page } = setup();
    focus(circleOf(page, "native"));
    expect(standOf(target, "native")).not.toBeNull();
    focus(circleOf(page, "work"));
    expect(standOf(target, "work")).not.toBeNull();
    expect(standOf(target, "native")).toBeNull();
  });

  it("focus leaving the circle and its card closes the card it showed, at once, and the keyboard stays where it went", () => {
    const { target, page } = setup();
    const away = outside();
    focus(circleOf(page, "work"));
    expect(standOf(target, "work")).not.toBeNull();
    focus(away);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    expect(document.activeElement).toBe(away);
  });

  it("moving between the circle and its portaled card is no leave", () => {
    const { target, page } = setup();
    focus(circleOf(page, "work"));
    focus(standOf(target, "work")?.querySelector<HTMLButtonElement>(".vf-profiles-pop-close"));
    expect(standOf(target, "work")).not.toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
    focus(circleOf(page, "work"));
    expect(standOf(target, "work")).not.toBeNull();
  });

  it("a pointer resting on another circle lets go when the keyboard reaches a circle: its card shows (§8 'Focus is pointing')", () => {
    // the plan's review: with the pointer still on This Mac, a Tab to Work showed nothing, and the next Tab walked
    // into This Mac's card
    const { target, page } = setup();
    over(itemOf(page, "native"));
    expect(standOf(target, "native")).not.toBeNull();
    focus(circleOf(page, "work"));
    expect(standOf(target, "work")).not.toBeNull();
    expect(standOf(target, "native")).toBeNull();
    expect(circleOf(page, "work")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("Tab from the card's last control goes on to the next circle, or the add; into the card is unchanged (§8 'Pinned')", () => {
    const target = cardLayer();
    const props = column({
      circles: [thisMac(), work()],
      lens: true,
      open: "native",
      cardLayer: target,
    });
    const page = mount(<ProfilesColumnView {...props} />);
    const controls = (id: string): HTMLElement[] => [
      ...(standOf(target, id)?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []),
    ];
    const lastOf = (id: string): HTMLElement | undefined => {
      const all = controls(id);
      return all[all.length - 1];
    };
    // into the card, as before: Tab on the open circle lands on its first control
    circleOf(page, "native")?.focus();
    expect(key(circleOf(page, "native"), "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(controls("native")[0]);
    // out of its last control: the next circle, as if the card stood after its own
    lastOf("native")?.focus();
    expect(key(lastOf("native"), "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(circleOf(page, "work"));
    // the last circle's card: on to the add
    act(() => root?.render(<ProfilesColumnView {...props} open="work" />));
    lastOf("work")?.focus();
    expect(key(lastOf("work"), "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(page.querySelector(".vf-profiles-add"));
    // and with nothing after it that can act, the window's order
    act(() => root?.render(<ProfilesColumnView {...props} open="work" canAdd={false} />));
    const last = lastOf("work");
    last?.focus();
    expect(key(last, "Tab").defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(last);
  });

  it("Esc where the keyboard is closes a card focus showed; it stays closed; with no card open Esc passes on", () => {
    const { target, page } = setup();
    focus(circleOf(page, "work"));
    expect(standOf(target, "work")).not.toBeNull();
    const first = key(circleOf(page, "work"), "Escape");
    expect(first.defaultPrevented).toBe(true);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    expect(document.activeElement).toBe(circleOf(page, "work"));
    expect(monitorHoldsKeys()).toBe(false);
    // the keyboard has not left, so the card has not come back; a second Esc is the terminal's, not the column's
    const second = key(circleOf(page, "work"), "Escape");
    expect(second.defaultPrevented).toBe(false);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
  });

  it("the keyboard handed home by a close does not reopen the card", () => {
    // a guard: it passed before c4 and must keep passing, since the circle's own focus now shows a card
    const { target, page } = setup();
    act(() => circleOf(page, "work")?.click());
    focus(standOf(target, "work")?.querySelector<HTMLButtonElement>(".vf-profiles-pop-close"));
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    expect(document.activeElement).toBe(circleOf(page, "work"));
    expect(monitorHoldsKeys()).toBe(false);
  });

  it("the pointer peeks over a focus-shown card at once, letting go brings it back, and a peek that takes the card holding the keyboard hands it to that card's circle", () => {
    // DESIGN.md §8 "The reach": entering another circle while a card shows takes the card at once (unless the
    // pointer is on its way into the shown card), and "Focus is pointing": the pointer peeks over a focus-shown card
    // as over a pinned card (2026-11-16: this row pinned the old 120ms dwell)
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { target, page } = setup();
      focus(circleOf(page, "work"));
      focus(standOf(target, "work")?.querySelector<HTMLButtonElement>(".vf-profiles-pop-close"));
      over(itemOf(page, "native"));
      expect(standOf(target, "native")).not.toBeNull();
      expect(standOf(target, "work")).toBeNull();
      expect(document.activeElement).toBe(circleOf(page, "work"));
      out(itemOf(page, "native"));
      wait(320);
      expect(standOf(target, "work")).not.toBeNull();
      expect(standOf(target, "native")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("focus on another circle peeks over a pinned card, and leaving it brings the pinned card back", () => {
    const { target, page } = setup();
    const away = outside();
    act(() => circleOf(page, "work")?.click());
    expect(standOf(target, "work")).not.toBeNull();
    expect(monitorHoldsKeys()).toBe(true);
    focus(circleOf(page, "native"));
    expect(standOf(target, "native")).not.toBeNull();
    expect(standOf(target, "work")).toBeNull();
    expect(monitorHoldsKeys()).toBe(true);
    focus(away);
    expect(standOf(target, "work")).not.toBeNull();
    expect(standOf(target, "native")).toBeNull();
    expect(monitorHoldsKeys()).toBe(true);
  });

  it("focus shows the add's card while it can act, and nothing while the terminals fill the window or the limit card stands", () => {
    const target = cardLayer();
    const props = controller({ cardLayer: target, openNewProfile: vi.fn() });
    const page = mount(<ProfilesColumn {...props} />);
    const away = outside();
    const add = page.querySelector<HTMLButtonElement>(".vf-profiles-add");
    focus(add);
    expect(target.querySelector('.vf-profiles-stand[data-card="add"]')).not.toBeNull();
    focus(away);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    // behind full-window terminals, focus shows nothing, on a circle or on the add
    act(() => root?.render(<ProfilesColumn {...props} covered />));
    focus(circleOf(page, "work"));
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    focus(add);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    // while the limit card stands in the add's card's place, focus on the add holds no hidden card
    focus(away);
    act(() => root?.render(<ProfilesColumn {...props} moment={<p data-moment="">limit</p>} />));
    focus(add);
    expect(target.children).toHaveLength(0);
  });

  // UM-R-F (fix, the review's F1): Chromium focuses a button the pointer presses, so a press is a pointerdown, then
  // the focus, then the click. That focus is the pointer's, not the keyboard's.
  const press = (node: HTMLElement | null | undefined): void => {
    act(() => {
      node?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    act(() => node?.focus());
    act(() => node?.click());
  };

  it("a card pinned by a press closes on a pointerdown outside that leaves focus in place, after the grace (the review's F1)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { target, page } = setup();
      // the deck's lip: its pointerdown calls preventDefault, so focus stays where it was
      const lip = outside();
      over(itemOf(page, "work"));
      press(circleOf(page, "work"));
      expect(standOf(target, "work")).not.toBeNull();
      expect(monitorHoldsKeys()).toBe(true);
      expect(document.activeElement).toBe(circleOf(page, "work"));
      act(() => {
        lip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      });
      expect(monitorHoldsKeys()).toBe(false);
      expect(document.activeElement).toBe(circleOf(page, "work"));
      out(itemOf(page, "work"));
      wait(320);
      expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a press on a plan's row in a pointed card leaves it the pointer's: it closes on the grace (the review's F1)", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { target, page } = setup();
      over(itemOf(page, "work"));
      const choose = standOf(target, "work")?.querySelector<HTMLButtonElement>(
        "button.vf-profiles-pop-row-choose",
      );
      expect(choose).not.toBeNull();
      press(choose);
      expect(document.activeElement).toBe(choose);
      expect(monitorHoldsKeys()).toBe(false);
      out(itemOf(page, "work"));
      wait(319);
      expect(standOf(target, "work")).not.toBeNull();
      wait(1);
      expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the window's return hands a pressed circle its focus back and opens no card; a key with no ⌘ makes focus the keyboard's again (the review's F1)", () => {
    const { target, page } = setup({ sets: [FIXTURE_NATIVE] });
    const circle = circleOf(page, "native");
    over(itemOf(page, "native"));
    // a press pins the card, and a second press unpins it: closing is one act
    press(circle);
    expect(monitorHoldsKeys()).toBe(true);
    press(circle);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    // ⌘Tab away: a key with ⌘ held is no walk, and the window takes the focus with it
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Meta", metaKey: true }));
    });
    act(() => circle?.blur());
    // …and back: the circle has its focus again, and no card opens
    focus(circle);
    expect(document.activeElement).toBe(circle);
    expect(target.querySelector(".vf-profiles-stand")).toBeNull();
    // Shift+Tab off the circle and back onto it: that focus is the keyboard's, so its card shows
    act(() => circle?.blur());
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true }));
    });
    focus(circle);
    expect(standOf(target, "native")).not.toBeNull();
    expect(monitorHoldsKeys()).toBe(false);
  });
});

/* ── the pill's room (UM-R-F, c6; DESIGN.md §8 "The pill") ───────────────── */

describe("the pill's room (UM-R-F, c6): the circles scroll inside it, the add pinned at its foot", () => {
  // the UM-R5 rows' helper, copied: one rule's block of the column's sheet
  const block = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    return new RegExp(`\\n${escaped} \\{[^}]*\\}`, "u").exec(CSS)?.[0] ?? "";
  };
  const box = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
  const several = (props: Partial<ProfilesColumnViewProps> = {}): ProfilesColumnViewProps =>
    column({ circles: [thisMac(), work()], lens: true, ...props });

  it("the circles stand in their own list and the add stays outside it, at the pill's foot; the list scrolls only in the stage", () => {
    const target = cardLayer();
    const page = mount(<ProfilesColumnView {...several({ cardLayer: target })} />);
    const pill = page.querySelector<HTMLElement>(".vf-profiles-column");
    const list = pill?.querySelector(".vf-profiles-circles");
    expect(list?.parentElement).toBe(pill);
    expect(list?.querySelectorAll(".vf-profiles-circle")).toHaveLength(2);
    expect(pill?.querySelectorAll(".vf-profiles-circle")).toHaveLength(2);
    expect(list?.querySelector(".vf-profiles-add-item")).toBeNull();
    expect(pill?.lastElementChild?.classList.contains("vf-profiles-add-item")).toBe(true);
    expect(pill?.getAttribute("data-cards")).toBe("layer");
    // the catalog: its cards stand in place, so its list is not the scroller
    act(() => root?.render(<ProfilesColumnView {...several()} />));
    expect(page.querySelector(".vf-profiles-column")?.hasAttribute("data-cards")).toBe(false);
  });

  it("names the list's rules: it shrinks, scrolls only in the stage with no bar, keeps the pill's edge, and wears §4's fade while it holds more", () => {
    expect(block(".vf-profiles-column")).toContain("min-height: 0;");
    const list = block(".vf-profiles-circles");
    for (const rule of ["display: flex;", "flex: 0 1 auto;", "gap: 4px;", "min-height: 0;"]) {
      expect(list, rule).toContain(rule);
    }
    // the catalog's list never clips the cards that stand in place beside it
    expect(list).not.toContain("overflow");
    const stage = block('.vf-profiles-column[data-cards="layer"] .vf-profiles-circles');
    for (const rule of [
      "margin: -6px -6px -4px;",
      "padding: 6px 6px 4px;",
      "border-radius: 26px 26px 0 0;",
      "overflow-y: auto;",
      "overscroll-behavior: contain;",
      "scrollbar-width: none;",
    ]) {
      expect(stage, rule).toContain(rule);
    }
    expect(CSS).toMatch(
      /\n\.vf-profiles-column\[data-cards="layer"\] \.vf-profiles-circles::-webkit-scrollbar \{\s*display: none;/u,
    );
    const fade = block(
      '.vf-profiles-column[data-cards="layer"] .vf-profiles-circles[data-overflow]',
    );
    expect(fade).toContain("padding-bottom: var(--vf-scroll-fade);");
    expect(fade).toContain("scroll-padding-bottom: var(--vf-scroll-fade);");
    expect(fade).toContain(
      "mask-image: linear-gradient(to bottom, black calc(100% - var(--vf-scroll-fade)), transparent);",
    );
    expect(block(".vf-profiles-add-item")).toContain("flex: none;");
  });

  it("marks the list while it holds more than its room, measured as it stands without the fade; never in the catalog", () => {
    const observers: { fire: () => void; targets: Element[] }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private readonly entry: { fire: () => void; targets: Element[] };
        constructor(callback: () => void) {
          this.entry = { fire: callback, targets: [] };
          observers.push(this.entry);
        }
        observe(target: Element): void {
          this.entry.targets.push(target);
        }
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    try {
      // the circles are 300 tall; the fade's 20 under their end, in place of the 4, adds 16 while the mark stands
      const content = 300;
      let room = 200;
      const natural = (node: Element): number =>
        node.hasAttribute("data-overflow") ? content + 16 : content;
      // the review's F2: each read of the list's height, with whether the mark stood for it
      const reads: boolean[] = [];
      vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (
        this: Element,
      ) {
        if (!this.classList.contains("vf-profiles-circles")) return 0;
        reads.push(this.hasAttribute("data-overflow"));
        return natural(this);
      });
      // the sheet's padding under the list's end (happy-dom applies no sheet): the gap's 4, the fade's 20 marked
      const realStyle = window.getComputedStyle.bind(window);
      vi.spyOn(window, "getComputedStyle").mockImplementation((node, pseudo) =>
        node.classList.contains("vf-profiles-circles")
          ? ({
              paddingBottom: node.hasAttribute("data-overflow") ? "20px" : "4px",
            } as CSSStyleDeclaration)
          : realStyle(node, pseudo),
      );
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.classList.contains("vf-profiles-circles") ? Math.min(room, natural(this)) : 0;
      });
      const target = cardLayer();
      const page = mount(<ProfilesColumnView {...several({ cardLayer: target })} />);
      const list = page.querySelector(".vf-profiles-circles");
      expect(list?.hasAttribute("data-overflow")).toBe(true);
      const watching = observers.find((each) => list !== null && each.targets.includes(list));
      expect(watching).toBeDefined();
      // room for every circle, though not for the fade's 20 too: it fits, so the mark goes
      room = 310;
      act(() => watching?.fire());
      expect(list?.hasAttribute("data-overflow")).toBe(false);
      room = 200;
      act(() => watching?.fire());
      expect(list?.hasAttribute("data-overflow")).toBe(true);
      // the review's F2: a measure that keeps the mark never takes it off to read, so the box never moves under a
      // list scrolled to its end. A render that keeps every profile does not measure at all; the room moving does.
      reads.length = 0;
      act(() =>
        root?.render(<ProfilesColumnView {...several({ cardLayer: target, open: "work" })} />),
      );
      expect(reads).toEqual([]);
      act(() => watching?.fire());
      expect(reads.length).toBeGreaterThan(0);
      expect(reads.every((stood) => stood)).toBe(true);
      expect(list?.hasAttribute("data-overflow")).toBe(true);
      // the catalog's list never scrolls, so it is never marked
      act(() => root?.render(<ProfilesColumnView {...several()} />));
      expect(page.querySelector(".vf-profiles-circles")?.hasAttribute("data-overflow")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("an open card follows its circle as the list scrolls", () => {
    const target = cardLayer();
    let itemTop = 120;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this === target) return box(0, 64, 1000, 600);
      if (this.classList.contains("vf-profiles-column")) return box(13, 64, 52, 200);
      if (this.classList.contains("vf-profiles-item")) return box(19, itemTop, 40, 40);
      if (this.classList.contains("vf-profiles-stand")) return box(0, 0, 566, 300);
      return box(0, 0, 0, 0);
    });
    const page = mount(<ProfilesColumnView {...several({ open: "work", cardLayer: target })} />);
    const stand = target.querySelector<HTMLElement>('.vf-profiles-stand[data-profile="work"]');
    expect(stand?.style.top).toBe("50px");
    const list = page.querySelector(".vf-profiles-circles");
    expect(list).not.toBeNull();
    // the list scrolled 60 up: the item's top is 60, so the card stands at 60 − 64 − 6, held at the layer's top
    itemTop = 60;
    act(() => {
      list?.dispatchEvent(new Event("scroll"));
    });
    expect(stand?.style.top).toBe("0px");
  });
});

/* ── the card's details (UM-R5) ──────────────────────────────────────────── */

describe("the card's details (UM-R5): §7 'Off', the truncations, the rings, the motion-off lists", () => {
  const block = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    return new RegExp(`\\n${escaped} \\{[^}]*\\}`, "u").exec(CSS)?.[0] ?? "";
  };

  it("draws the limit card's off act as §7's off pill: no fade, the quiet fill and t4 (§7 'Off')", () => {
    const off = block(".vf-profiles-limit-act:disabled");
    expect(off).not.toContain("opacity: 0.4");
    expect(off).toContain("color: var(--vf-text-faint);");
    expect(off).toContain("background: color-mix(in srgb, var(--vf-foreground) 5%, transparent);");
  });

  it("stands the off rule after the primary, at equal specificity, so an off primary loses its inversion (§7 'Off')", () => {
    const primary = CSS.indexOf('\n.vf-profiles-limit-act[data-variant="primary"] {');
    const off = CSS.indexOf("\n.vf-profiles-limit-act:disabled {");
    expect(primary).toBeGreaterThan(-1);
    expect(off).toBeGreaterThan(primary);
  });

  it("steps ×, a row's act and Agent Profiles… under the pointer, as §8 records", () => {
    const close = block(".vf-profiles-pop-close:hover");
    expect(close).toContain(
      "background: color-mix(in srgb, var(--vf-foreground) 14%, transparent);",
    );
    expect(close).toContain("color: var(--vf-text-primary);");
    expect(block(".vf-profiles-pop-row-act:hover:not(:disabled)")).toContain(
      "background: color-mix(in srgb, var(--vf-foreground) 14%, transparent);",
    );
    expect(block(".vf-profiles-pop-open:hover:not(:disabled)")).toContain(
      "color: var(--vf-text-primary);",
    );
  });

  it("holds the tag, the age and Agent Profiles… on one line, and the limit card 16 right of the pill", () => {
    for (const unbroken of [
      ".vf-profiles-pop-tag",
      ".vf-profiles-pop-age",
      ".vf-profiles-pop-open",
    ]) {
      expect(block(unbroken), unbroken).toContain("white-space: nowrap;");
    }
    expect(block(".vf-profiles-moment")).toContain("left: calc(100% + 22px);");
  });

  it("truncates the popover's name and its foot rather than wrapping them", () => {
    for (const truncating of [".vf-profiles-pop-name", ".vf-profiles-pop-lens"]) {
      const rule = block(truncating);
      expect(rule, truncating).toContain("overflow: hidden;");
      expect(rule, truncating).toContain("text-overflow: ellipsis;");
      expect(rule, truncating).toContain("white-space: nowrap;");
    }
  });

  it("rings ×, Retry/Sign in and Agent Profiles… on keyboard focus", () => {
    const ring = /\n\.vf-profiles-pop-close:focus-visible,[^{]*\{[^}]*\}/u.exec(CSS)?.[0] ?? "";
    expect(ring).toContain(".vf-profiles-pop-row-act:focus-visible");
    expect(ring).toContain(".vf-profiles-pop-open:focus-visible");
    expect(ring).toContain("outline: 2px solid var(--vf-select);");
  });

  it("names the limit card's acts in both motion-off lists", () => {
    const reduced =
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/u.exec(CSS)?.[0] ?? "";
    expect(reduced).toMatch(/\.vf-profiles-limit-act,[^{]*\{\s*transition: none;/u);
    expect(CSS).toMatch(
      /\.vf-godview\[data-godview-animations="off"\] \.vf-profiles-limit-act,[^{]*\{\s*transition: none;/u,
    );
  });
});

/* ── names (the column's sheet stands beside Settings') ─────────────────── */

describe("the column's names stand apart from Settings' own", () => {
  it("styles no `.vf-profiles-row` (Settings' agent row) and draws none in the popover", () => {
    // `.vf-profiles-row` is Agent Profiles' agent row (profiles-settings.css): a rule of the column's on it would
    // re-lay Settings' rows, and Settings' on the popover's would re-lay its plans
    expect(CSS).not.toMatch(/\.vf-profiles-rows?\b/u);
    const page = mount(
      <ProfilesColumnView {...column({ circles: [thisMac()], open: FIXTURE_NATIVE.id })} />,
    );
    expect(page.querySelector(".vf-profiles-row")).toBeNull();
  });
});

/* ── motion (M6) ──────────────────────────────────────────────────────────── */

describe("the column's motion, and none under Reduce Motion or with Godview's animations off (M6)", () => {
  const block = (pattern: RegExp): string => CSS.match(pattern)?.[0] ?? "";

  it("breathes a first read on §6's breath: 1.1s, alternate, ease-in-out, from 35% to all of it", () => {
    expect(CSS).toMatch(
      /\.vf-bands-breath \{[^}]*animation: vf-bands-breath 1\.1s ease-in-out infinite alternate;/u,
    );
    expect(CSS).toMatch(
      /@keyframes vf-bands-breath \{\s*from \{\s*opacity: 0\.35;\s*\}\s*to \{\s*opacity: 1;/u,
    );
  });

  it("stands the breath still at 60%, and changes the ring and the hover at once", () => {
    const reduced = block(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/u);
    const off = block(
      /\.vf-godview\[data-godview-animations="off"\] \.vf-bands-breath[^{]*\{[^}]*\}/u,
    );
    for (const rules of [reduced, off]) {
      expect(rules).toMatch(/\.vf-bands-breath[^{]*\{[^}]*animation: none;[^}]*opacity: 0\.6;/u);
    }
    expect(reduced).toMatch(/\.vf-profiles-circle[^{]*\{[^}]*transition: none;/u);
    // the review: with Godview's animations off the ring and the hover still eased (§8: "and Godview's animations
    // off: … the ring and the hover change at once")
    expect(CSS).toContain(
      '\n.vf-godview[data-godview-animations="off"] .vf-profiles-circle,\n.vf-godview[data-godview-animations="off"] .vf-profiles-add {\n  transition: none;\n}',
    );
  });
});
