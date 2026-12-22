import { describe, expect, it } from "vitest";
import type { ChromeRun } from "../src/godview/monitor/chrome-facts";
import {
  dollarWords,
  moneySpoken,
  moneyWords,
  usedOfFigure,
  usedOfRun,
} from "../src/godview/pane-header/header-words";

const run = (cost?: { usd: number; coverage: string }, total?: number): ChromeRun =>
  ({
    monitorRow: {
      ...(cost === undefined ? {} : { cost }),
      ...(total === undefined ? {} : { tokens: { total } }),
    },
  }) as unknown as ChromeRun;
const words = (...of: Parameters<typeof run>): string => moneyWords(usedOfRun(run(...of)));

describe("the header's words for money (DESIGN.md §2.7)", () => {
  it("is an estimate, and says when it is at least that much", () => {
    expect(words({ usd: 3.35, coverage: "complete" }, 214_000)).toBe("~$3.35");
    expect(words({ usd: 3.35, coverage: "partial" }, 214_000)).toBe("~$3.35+");
    // a word this build doesn't know is no promise that the figure is whole
    expect(words({ usd: 3.35, coverage: "something-new" }, 214_000)).toBe("~$3.35+");
  });

  it("says less than a cent as that, never $0", () => {
    expect(words({ usd: 0.004, coverage: "complete" }, 900)).toBe("<$0.01");
    expect(words({ usd: 0.01, coverage: "complete" }, 900)).toBe("~$0.01");
    expect(dollarWords(0.0099)).toBe("<$0.01");
    // a cent's worth that has a price says nothing of the part that has none: the tokens do
    expect(words({ usd: 0.004, coverage: "partial" }, 214_300)).toBe("214k");
    expect(moneySpoken(usedOfRun(run({ usd: 0.004, coverage: "partial" }, 214_300)))).toBe(
      "214k tokens",
    );
  });

  it("says the tokens where nothing has a price, and nothing where nothing was used", () => {
    expect(words(undefined, 214_300)).toBe("214k");
    expect(words({ usd: 0, coverage: "complete" }, 214_300)).toBe("214k");
    expect(words({ usd: 9, coverage: "unavailable" }, 214_300)).toBe("214k");
    expect(words({ usd: 0, coverage: "complete" }, 0)).toBe("");
    expect(words()).toBe("");
    expect(moneyWords(usedOfRun(undefined))).toBe("");
    expect(moneyWords(usedOfRun({} as ChromeRun))).toBe("");
  });

  it("reads a figure of the record by the same rule", () => {
    const figure = { tokens: 139_437, unpricedTokens: 0, unrecordedOutput: 0 };
    const said = (more: object): string =>
      moneyWords(usedOfFigure({ ...figure, coverage: "complete", ...more }));
    expect(said({ costMicroUsd: 604_262 })).toBe("~$0.60");
    expect(said({ costMicroUsd: 604_262, coverage: "partial" })).toBe("~$0.60+");
    expect(said({ costMicroUsd: 4_262, coverage: "partial" })).toBe("139k");
    expect(said({})).toBe("139k");
  });

  it("is spoken without signs", () => {
    const spoken = (...of: Parameters<typeof run>): string => moneySpoken(usedOfRun(run(...of)));
    expect(spoken({ usd: 3.35, coverage: "complete" }, 1)).toBe("about $3.35");
    expect(spoken({ usd: 3.35, coverage: "partial" }, 1)).toBe("at least $3.35");
    expect(spoken({ usd: 0.004, coverage: "complete" }, 1)).toBe("less than a cent");
    expect(spoken(undefined, 214_300)).toBe("214k tokens");
    expect(spoken()).toBe("");
  });
});
