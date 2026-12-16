import { z } from "zod";
import { ObjectHome } from "./objects";

// AN AGENT'S CHANGE TO THE DESK, as the window records it for its undo (OB-D11 A). The kinds an agent reads are no longer
// here (PK-6, 2026-12-16): every one is a plugin's object row, the Essential pack's among them, and fieldd reads them from
// the registry (`objects/kinds.ts`).

/** An agent's change, as the window recorded it and fieldd keeps it (OB-D11 A): what undoing it needs. The window reads it
 * back; to fieldd it is opaque (`ObjectIntentAnswer.inverse`). */
export const DeskInverse = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("props"),
    after: z.record(z.unknown()),
    before: z.record(z.unknown()),
  }),
  z.object({ op: z.literal("place"), after: z.record(z.unknown()) }),
  z.object({
    op: z.literal("remove"),
    type: z.string().min(1),
    /** the durable key of what it lay in: the board, or a mat */
    parent: z.string().min(1).optional(),
    rect: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
    props: z.record(z.unknown()),
    /** WO mend B (2026-11-28) — the home the object carried (a where-made kind's, `ObjectHome`): its undo puts the same
     * cell back, as the person's ⌘Z does, so an object that lived on another desktop lives there again, never on the
     * desktop that undid its removal. Absent for a kind that lives everywhere, and in an undo recorded before it.
     * *Corrected WO mend B2, 2026-11-28:* the window refuses that undo on a desktop the home does not name (`elsewhere`):
     * what the object kept is kept on its own desktop, under its old key, so put back here it came back without it. */
    home: ObjectHome.optional().catch(undefined),
  }),
]);
export type DeskInverse = z.infer<typeof DeskInverse>;
