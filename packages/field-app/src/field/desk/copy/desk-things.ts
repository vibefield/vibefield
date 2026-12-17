import type { DocSession, Entity } from "@vibecook/ice";
import { OUTCOME_WORDS } from "../../../frame/cards/cards-words";
import { heldBefore, type ThingSource } from "../../../frame/cards/things/card-things";
import { currentDesk, type MountedDesk, subscribeDesk } from "../desk-door";

// A DESK OBJECT AS A CARD'S THING (CF, 2026-12-17; DESIGN.md §8 "The hand", a card goes with its thing): it is there while
// the board on the desk holds its key. The board's own document says so, for this window, another window's commit or another
// desktop's alike. Each opening of a board is a document of its own, and one that has never held the key says nothing: a
// board still being put up, a blank in a board's place, or another board altogether never takes a card.

const opened = new WeakMap<DocSession, ReturnType<typeof heldBefore>>();

function heldIn(session: DocSession): ReturnType<typeof heldBefore> {
  const known = opened.get(session) ?? heldBefore();
  opened.set(session, known);
  return known;
}

function standingOn(desk: MountedDesk, key: string) {
  const session = desk.engine.docs.current();
  if (session === undefined) return "unsure";
  const entity = session.store.resolve(key as never) as Entity | undefined;
  const holds = entity !== undefined && desk.engine.world.isAlive(entity);
  return heldIn(session)(key, holds, OUTCOME_WORDS.objectGone);
}

/** What a card is being made from, known to lie on its board now: the object may go before its card is dealt. */
export function seenOnTheDesk(desk: MountedDesk, keys: readonly string[]): void {
  for (const key of keys) standingOn(desk, key);
}

const followers = new Set<{ readonly moved: () => void }>();
let detach: () => void = () => undefined;

/** Follow the board on the desk now, and each one after it. A commit is heard as it is sealed, and the world takes what it
 * added or took away at its next sync (ICE's next frame): it is synced first here, once for every follower, as the homes
 * do, so an answer is never the board's from before the change. */
function attach(): () => void {
  let offs: readonly (() => void)[] = [];
  let told = false;
  const tell = (): void => {
    for (const { moved } of [...followers]) moved();
  };
  const changed = (): void => {
    if (told) return;
    told = true;
    queueMicrotask(() => {
      told = false;
      const engine = currentDesk()?.engine;
      if (engine?.docs.current() !== undefined) engine.world.sync();
      tell();
    });
  };
  const listen = (): void => {
    for (const off of offs) off();
    const session = currentDesk()?.engine.docs.current();
    offs =
      session === undefined
        ? []
        : [session.store.subscribeOutbound(changed), session.subscribeRemote(changed)];
  };
  listen();
  const offDesk = subscribeDesk(() => {
    listen();
    tell();
  });
  return () => {
    offDesk();
    for (const off of offs) off();
    offs = [];
  };
}

export const deskThings: ThingSource = {
  keeps: (thing) => thing.is === "object",
  read: (thing) => {
    const desk = currentDesk();
    if (thing.is !== "object" || desk === null || desk.docId !== thing.docId) return "unsure";
    return standingOn(desk, thing.key);
  },
  follow: (moved) => {
    const follower = { moved };
    if (followers.size === 0) detach = attach();
    followers.add(follower);
    return () => {
      if (followers.delete(follower) && followers.size === 0) detach();
    };
  },
};
