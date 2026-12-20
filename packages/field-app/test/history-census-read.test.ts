import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IndexDiscoveriesResult } from "@vibefield/contracts/agent-index";
import type { FielddClient } from "@vibefield/fieldd-client";
import { describe, expect, it } from "vitest";
import { readHistoryCensus } from "../src/setup/use-history-census";

// The census's reading of the roll call (2026-12-19): each count is read on its own. `index.discoveries`' contract is
// strict about a count inside a row that is otherwise read tolerantly, so one count this build could not read (a
// fraction, a negative, a word) failed the whole answer, and History's step said it was not available. fieldd reads
// rosetta's counts one by one; this window reads fieldd's the same way, through the same mirror.

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "fixtures");
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as Record<string, unknown>;
const CATALOG = fixture("agent-catalog.valid.json");
const ROLL_CALL = fixture("index-discoveries.valid.json") as {
  discoveries: Array<Record<string, unknown>>;
  vault?: unknown;
};
const [FIRST, ...REST] = ROLL_CALL.discoveries;

const client = (discoveries: unknown): FielddClient =>
  ({
    request: async (method: string) => {
      if (method === "agent.catalog") return CATALOG;
      if (method === "index.discoveries") return discoveries;
      throw new Error(`${method} is not scripted`);
    },
  }) as unknown as FielddClient;

describe("the census reads each of the roll call's counts on its own", () => {
  it("fieldd's own example is read as it is: the counts, and the vault's total", async () => {
    const census = await readHistoryCensus(client(ROLL_CALL));
    const first = census.rows.find((row) => row.kind === FIRST?.["kind"]);
    expect(first).toMatchObject({ conversations: 353, held: 312 });
    expect(census.vault).toBe(
      (ROLL_CALL.vault as { conversations: number } | undefined)?.conversations ?? null,
    );
  });

  it.each([
    ["a fraction", 12.5],
    ["a negative", -1],
    ["a word", "many"],
  ])(
    "%s for one count is that count not counted, and the step still stands",
    async (_name, bad) => {
      const answer = {
        ...ROLL_CALL,
        discoveries: [{ ...FIRST, conversations: bad }, ...REST],
        vault: { conversations: 1388 },
      };
      // the contract alone refuses the whole answer
      expect(IndexDiscoveriesResult.safeParse(answer).success).toBe(false);
      const census = await readHistoryCensus(client(answer));
      const first = census.rows.find((row) => row.kind === FIRST?.["kind"]);
      // that one count is not counted; the row, its other count and the total are as they were sent
      expect(first).toMatchObject({ conversations: null, held: 312, bytes: FIRST?.["bytes"] });
      expect(census.rows).toHaveLength(
        (await readHistoryCensus(client({ ...ROLL_CALL, vault: { conversations: 1388 } }))).rows
          .length,
      );
      expect(census.vault).toBe(1388);
    },
  );

  it("an unreadable `held` leaves `conversations` standing, and an unreadable total is no total", async () => {
    const census = await readHistoryCensus(
      client({
        ...ROLL_CALL,
        discoveries: [{ ...FIRST, held: "all of them" }, ...REST],
        vault: { conversations: -3 },
      }),
    );
    const first = census.rows.find((row) => row.kind === FIRST?.["kind"]);
    expect(first).toMatchObject({ conversations: 353, held: null });
    expect(census.vault).toBeNull();
  });

  it("touches nothing else: a daemon before the counts is not counted, and an answer that is not the roll call still fails", async () => {
    const {
      conversations: _conversations,
      held: _held,
      ...bare
    } = FIRST as Record<string, unknown>;
    const before = await readHistoryCensus(client({ discoveries: [bare] }));
    expect(before.rows.find((row) => row.kind === FIRST?.["kind"])).toMatchObject({
      conversations: null,
      held: null,
    });
    expect(before.vault).toBeNull();
    await expect(readHistoryCensus(client({ discoveries: "none" }))).rejects.toThrow();
    await expect(readHistoryCensus(client(null))).rejects.toThrow();
    // a row whose size cannot be read is still the contract's to refuse
    await expect(
      readHistoryCensus(client({ discoveries: [{ ...FIRST, bytes: "big" }] })),
    ).rejects.toThrow();
  });
});
