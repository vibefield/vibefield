import { type Entity, PrefabId } from "@vibecook/ice";
import type { ObjectPresence } from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { declaredProps } from "../../field/desk/agent/applier";
import { usePresence } from "../../field/desk/agent/presence-store";
import {
  currentDesk,
  type MountedDesk,
  plainWords,
  subscribeDesk,
} from "../../field/desk/desk-door";
import { propsHere } from "../../field/desk/homes/home-props";
import { showOnDesk } from "../../field/desk/look-at-object";
import { typeDefinition } from "../../plugin-host/build-widget";
import { useDeckAgentFacts } from "../monitor/GodviewAgentsProvider";
import { type PaneStickerFace, PaneToolStickersView } from "./PaneToolStickersView";
import {
  type PaneStickerItem,
  paneStickerItems,
  shownStickers,
  stateWords,
  stickerAngle,
} from "./pane-stickers-model";
import { connectStickerArt, type StickerArt, stickerArtUrl, useStickerArts } from "./sticker-art";

/** The object on the mounted desk: its kind and its props (a row on a board this window has not mounted is none). */
function onTheDesk(
  desk: MountedDesk | null,
  item: PaneStickerItem,
): { kind: string; props: Readonly<Record<string, unknown>> } | undefined {
  if (desk === null || desk.docId !== item.docId) return undefined;
  const { engine } = desk;
  const entity = engine.docs.current()?.store.resolve(item.key as never) as Entity | undefined;
  if (entity === undefined || !engine.world.isAlive(entity)) return undefined;
  const kind = engine.world.get(entity, PrefabId)?.id;
  // WO-5 (2026-11-27): what a where-made object keeps on this desktop is read here, never off the board
  return typeof kind === "string"
    ? { kind, props: propsHere(engine, entity, declaredProps(engine, entity)) }
    : undefined;
}

/** The face a sticker wears: its art (painted from the object's props), its name, its words. */
export function stickerFace(
  item: PaneStickerItem,
  run: string,
  desk: MountedDesk | null,
  arts: ReadonlyMap<string, StickerArt>,
  objects: readonly ObjectPresence[],
): PaneStickerFace {
  const found = onTheDesk(desk, item);
  const art = found === undefined ? undefined : arts.get(found.kind);
  const kind =
    found === undefined ? "An object" : (desk?.words?.(found.kind) ?? plainWords(found.kind)).title;
  // the prop that names one: where its row keeps an agent's title (MK-S1, 2026-12-16), else what its sticker names
  const nameProp =
    found === undefined ? undefined : (typeDefinition(found.kind)?.agent?.titleProp ?? art?.name);
  const nameValue = nameProp === undefined ? undefined : found?.props[nameProp];
  const name =
    typeof nameValue === "string" && nameValue.trim().length > 0 ? nameValue.trim() : undefined;
  const holder =
    item.holder === undefined
      ? undefined
      : objects
          .find((object) => object.ref === item.ref)
          ?.agents.find((agent) => agent.run === item.holder)?.handle;
  const long = art === undefined ? 1 : Math.max(art.width, art.height);
  return {
    item,
    url: art === undefined || found === undefined ? undefined : stickerArtUrl(art, found.props),
    w: art === undefined ? 0.8 : art.width / long,
    h: art === undefined ? 0.8 : art.height / long,
    r: art === undefined ? 0.16 : art.radius / long,
    angle: stickerAngle(item.ref, run),
    kind,
    name,
    words: stateWords(item.state, holder),
  };
}

/**
 * The controller: one pane's session, its run from the deck's facts (fieldd's `runtimeRunId`, a local run's alone, so
 * another desktop's pane wears none), the window's at-work feed, the desk the objects are on, and every kind's art;
 * portaled into ghosttea's pane element beside the frame, as the pane's other states are.
 */
export function PaneToolStickers({
  pane,
  sessionId,
}: {
  pane: HTMLElement;
  sessionId: string;
}): ReactElement | null {
  const { runs } = useDeckAgentFacts();
  const run = runs.get(sessionId);
  const objects = usePresence();
  const arts = useStickerArts();
  const desk = useSyncExternalStore(subscribeDesk, currentDesk, currentDesk);
  const fieldd = useFielddClient();
  useEffect(() => {
    connectStickerArt(fieldd);
  }, [fieldd]);
  if (run === undefined) return null;
  const { shown, more } = shownStickers(paneStickerItems(objects, run));
  if (shown.length === 0) return null;
  const faces = shown.map((item) => stickerFace(item, run, desk, arts, objects));
  return createPortal(
    <PaneToolStickersView faces={faces} more={more} onShow={(item) => void showOnDesk(item)} />,
    pane,
  );
}
