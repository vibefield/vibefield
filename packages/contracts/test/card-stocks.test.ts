// CF (2026-12-16; DESIGN.md §5 "The stock book") — what a card in the hand is printed on, by its maker's name. A plugin's
// kind names a stock from the book's offered rows (`contributes.objects[].card.stock`); a stock of VibeField's own makers is
// only the engine's objects', which the Essential pack declares (MK-S1; its own manifest test holds which each wears); and
// the three the window makes (an agent's film, a terminal's black, a spark's night) are no kind's to name. A manifest that
// names a stock the book does not offer it is refused, and the refusal says the ones it does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CARD_STOCKS,
  cardStockProblem,
  ENGINE_OBJECTS,
  HOUSE_CARD_STOCKS,
  ObjectCard,
  OFFERED_CARD_STOCKS,
  PLAIN_CARD_STOCK,
  validatePluginManifest,
} from "../src";

type Row = Record<string, unknown>;

/** The objects fixture with its one row's card set to `card` (left out: none). */
const withCard = (card?: unknown) => {
  const manifest = JSON.parse(
    readFileSync(join(__dirname, "../fixtures/plugin-manifest.objects.json"), "utf8"),
  ) as { contributes: { objects: Row[] } };
  const row = manifest.contributes.objects[0] as Row;
  if (card !== undefined) row["card"] = card;
  return validatePluginManifest(manifest);
};

describe("the stock book's names", () => {
  it("offers thirteen stocks to a plugin, none of them VibeField's own makers' or the three the window makes", () => {
    expect(OFFERED_CARD_STOCKS).toHaveLength(13);
    expect(CARD_STOCKS).toEqual([...HOUSE_CARD_STOCKS, ...OFFERED_CARD_STOCKS]);
    expect(new Set(CARD_STOCKS).size).toBe(CARD_STOCKS.length);
    for (const own of [...HOUSE_CARD_STOCKS, "holo", "black", "night"])
      expect(OFFERED_CARD_STOCKS as readonly string[]).not.toContain(own);
    expect(PLAIN_CARD_STOCK).toBe("house");
  });

  it("keeps VibeField's own makers' stocks for the objects the engine draws, and offers those any other too", () => {
    for (const type of ENGINE_OBJECTS)
      for (const stock of CARD_STOCKS) expect(cardStockProblem(type, stock), type).toBeUndefined();
    for (const type of ["vibefield.comment-pad", "com.example.lamp"]) {
      for (const stock of OFFERED_CARD_STOCKS)
        expect(cardStockProblem(type, stock), type).toBeUndefined();
      for (const stock of HOUSE_CARD_STOCKS)
        expect(cardStockProblem(type, stock), type).toContain(`"${stock}" is not a stock`);
    }
  });
});

describe("a plugin's kind names its card's stock", () => {
  it("takes an offered stock, and a kind that names none (its card is printed on the house paper)", () => {
    const named = withCard({ stock: "sage" });
    expect(named.ok).toBe(true);
    if (named.ok) expect(named.manifest.contributes?.objects?.[0]?.card).toEqual({ stock: "sage" });
    const none = withCard();
    expect(none.ok).toBe(true);
    if (none.ok) expect(none.manifest.contributes?.objects?.[0]?.card).toBeUndefined();
  });

  it("refuses a stock the book does not offer, a house stock and a made one alike, naming every one it does", () => {
    for (const stock of ["neon", "note", "house", "holo"]) {
      const refused = withCard({ stock });
      expect(refused.ok, stock).toBe(false);
      if (refused.ok) continue;
      expect(refused.issueDetails).toHaveLength(1);
      const [issue] = refused.issueDetails;
      expect(issue?.code).toBe("manifest-invalid");
      expect(issue?.path).toEqual(["contributes", "objects", 0, "card", "stock"]);
      expect(issue?.message).toBe(
        `${JSON.stringify(stock)} is not a stock the book offers a kind: one of ${OFFERED_CARD_STOCKS.join(", ")}`,
      );
    }
  });

  it("refuses a card that names no stock, and keeps a field it does not know (the tolerant reader)", () => {
    expect(withCard({}).ok).toBe(false);
    expect(ObjectCard.parse({ stock: "dial", finish: "matte" })).toEqual({
      stock: "dial",
      finish: "matte",
    });
  });
});
