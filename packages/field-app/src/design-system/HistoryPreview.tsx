import type { RoomSelection, RoomTarget } from "@vibefield/rosetta-room";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { Composer } from "../frame/Composer";
import type { FrameSurface } from "../frame/frame-surface";
import { chosenSessionWaits, type HistoryLineDoor } from "../frame/line-door";
import { ViewsTrackView } from "../frame/ViewsTrack";
import type { ViewKeys } from "../frame/views";
import { projectIntent } from "../history/acts";
import { HistoryBeforeCard } from "../history/HistoryCard";
import { HistoryOfferCard, HistoryUpdateCard } from "../history/HistoryOffer";
import { HistoryRoomView } from "../history/HistoryRoomView";
import { offerFor } from "../history/history-offer";
import { historySample } from "../history/history-sample";
import {
  type HistoryHostActs,
  type HistoryHostState,
  historyHostInputs,
  NO_HOST_STATE,
} from "../history/host-inputs";
import { EMPTY_HOST_MODEL, hostModelOf } from "../history/host-model";
import { launchActs } from "../history/launch-acts";
import { HistoryConsentBody } from "../setup/HistoryConsentView";
import { HISTORY_WORDS } from "../setup/history-words";
import {
  FIXTURE_HISTORY_CENSUS,
  FIXTURE_HISTORY_NOW,
  FIXTURE_NEW_AGENT_PAST,
} from "./account-fixtures";
import { CommandPalettePreview } from "./CommandPalettePreview";
import { FIXTURE_HISTORY_PROJECT, FIXTURE_LINE_DOOR } from "./ComposerLinePreview";
import {
  FIXTURE_CHOSEN_SESSION,
  FIXTURE_UNAVAILABLE_WORDS,
  type HistoryState,
  historyFixturePorts,
} from "./history-fixtures";

// History, in the catalog (AR-8c): the SHIPPING view (`HistoryRoomView`) over
// the room package's fixture ports (`history-fixtures.ts`). The markup and the
// CSS are the product's and the package's; this file stages them. Nothing is
// kept between runs (`storage={null}`): a catalog writes no preferences. The
// room draws no search of its own: History's search is the frame's Peek
// (2026-10-08), staged over the same demo in `PeekPreview.tsx`. HG-2: the
// before plate is History before its past — the shipping card over the
// census's fixture, in the view's own layer over the sample, which is the
// product's (`history/history-sample.ts`, the projects plate's fieldd too).
// HR-V3 (2026-11-28): the card stands while no session is listed (HR-D9), its
// rows the agents not brought in on round ticks; the offer and the update rows
// are the shipping head's two rows over the census's fixture.

/** The view in one state, filling whatever plate holds it. */
export function HistoryPreview({ state = "room" }: { state?: HistoryState }): ReactElement {
  if (state === "projects") return <HistoryProjectsPreview />;
  return <HistoryStatePreview state={state} />;
}

function HistoryStatePreview({ state }: { state: HistoryState }): ReactElement {
  const [ports] = useState(() => historyFixturePorts(state));
  const [openAt] = useState<RoomTarget | null>(() =>
    state === "chosen" || state === "projects" ? { sessionId: FIXTURE_CHOSEN_SESSION } : null,
  );
  const offer =
    FIXTURE_NEW_AGENT_PAST === null
      ? null
      : offerFor([FIXTURE_NEW_AGENT_PAST], FIXTURE_HISTORY_NOW);
  return (
    <HistoryRoomView
      ports={ports}
      unavailable={state === "unavailable" ? FIXTURE_UNAVAILABLE_WORDS : null}
      openAt={openAt}
      storage={null}
      keys="mac"
      act={
        // HR-V3 (HR-D23) — the shipping offer row at the room's head, over the fixture agent; a catalog acts on no one
        state === "offer" && offer !== null ? (
          <HistoryOfferCard offer={offer} onBringIn={() => undefined} onNotNow={() => undefined} />
        ) : state === "update" ? (
          // HR-V3 (HR-D31) — the update row, both acts: OK, and History Settings… (the frame answers its door)
          <HistoryUpdateCard onOk={() => undefined} onSettings={() => undefined} />
        ) : null
      }
      card={state === "before" ? <HistoryBeforeItsPastCard /> : undefined}
      before={state === "before"}
    />
  );
}

/** HG-2 — History before its past: the shipping card over the census's
 * fixture (its agents with history on this Mac, every tick on), which the
 * view stands in its own layer over the sample. A catalog acts on no one. */
function HistoryBeforeItsPastCard(): ReactElement {
  const chosen = new Set(FIXTURE_HISTORY_CENSUS.rows.map((row) => row.kind));
  return (
    <HistoryBeforeCard
      empty={false}
      onLookAgain={() => undefined}
      parts={{
        body: (
          <HistoryConsentBody
            census={FIXTURE_HISTORY_CENSUS}
            chosen={chosen}
            now={FIXTURE_HISTORY_NOW}
            onToggle={() => undefined}
          />
        ),
        primaryLabel: HISTORY_WORDS.bringIn,
        primaryBusy: false,
        choosing: true,
        looking: false,
        error: null,
        said: null,
        onPrimary: () => undefined,
        onLater: () => undefined,
      }}
    />
  );
}

/** History BY PROJECT (PJ-4): the shipping view over the shipping adapter and
 * a fixture fieldd, handed the room's host inputs by the SHIPPING builder
 * (`historyHostInputs`) over the model the controller would gather — colours,
 * desktop marks, Live now / Home / Temporary, row acts, New agent, ③'s
 * folders, the chips, and the project's acts where they act (H4): a `···`
 * of pin and hide in ②'s head and at ①'s row end, "Not part of this project"
 * on ③'s folder rows, rename on ②'s name. The chips answer here as they do
 * in the product, and a rename asks the fixture fieldd through the shipping
 * intent — which refuses, so the plate shows how a refusal reads under the
 * name; an act that would ask fieldd otherwise (Resume, Jump to, New agent,
 * pin, hide, split) does nothing — a catalog acts on no one. New agent's pages
 * turn as the product's do (PJ-6, the shipping `launchActs`), its pickers
 * answered by the fixture fieldd: Work's read, This Mac's wanting a sign-in. */
function HistoryProjectsPreview(): ReactElement {
  const [fixture] = useState(() => historySample());
  const [openAt] = useState<RoomTarget>({ sessionId: FIXTURE_CHOSEN_SESSION });
  const [listing, setListing] = useState(() => fixture.catalog.listing());
  useEffect(() => fixture.catalog.onListing(setListing), [fixture]);
  const model = useMemo(
    () =>
      listing === null
        ? EMPTY_HOST_MODEL
        : hostModelOf(
            listing,
            fixture.roster,
            fixture.runs,
            fixture.providers,
            fixture.profileSets,
          ),
    [listing, fixture],
  );
  const [state, setState] = useState<HistoryHostState>({ ...NO_HOST_STATE, home: "/Users/demo" });
  const launch = useMemo(() => launchActs(fixture.client, setState), [fixture]);
  const acts = useMemo<HistoryHostActs>(
    () => ({
      setDesktop: (desktop) => setState((now) => ({ ...now, desktop })),
      setAgent: (agent) => setState((now) => ({ ...now, agent })),
      resume: () => undefined,
      jump: () => undefined,
      newAgent: () => undefined,
      intent: () => undefined,
      // H4's rename asks the fixture fieldd through the SHIPPING intent, and
      // the room says its refusal under the name
      rename: async (key, name) => {
        const outcome = await projectIntent(fixture.client, { key, op: "rename", name });
        if (outcome.state === "refused") throw new Error(outcome.reason);
      },
      shown: (project) => launch.recipeShown(model.projects.get(project)),
      page: (next) => launch.page(next),
    }),
    [fixture, launch, model],
  );
  const inputs = useMemo(() => historyHostInputs(model, state, acts), [model, state, acts]);
  return (
    <HistoryRoomView
      ports={fixture.ports}
      openAt={openAt}
      storage={null}
      keys="mac"
      inputs={inputs}
    />
  );
}

/** A session chosen in the room, and its act — Resume — live for it in the
 * palette, where it went from the line at HN-7: the room's own selection is
 * what History lends the frame (the product wires the same report through
 * `HistoryView`), the palette reading it as the product's does
 * (`chosenSessionWaits`). The line's create is New terminal, in the project the
 * room shows (LN-D2), and pressing it here answers as an opened terminal would
 * ("Terminal opened in the active pane"). `live`: the chosen session runs here,
 * so its act is Jump to (P3). */
export function HistoryResumePlate({
  keys = "mac",
  live = false,
}: {
  keys?: ViewKeys;
  live?: boolean;
}): ReactElement {
  const [ports] = useState(() => historyFixturePorts("chosen"));
  const [openAt] = useState<RoomTarget>({ sessionId: FIXTURE_CHOSEN_SESSION });
  const [selection, setSelection] = useState<RoomSelection | null>(null);
  const [surface, setSurface] = useState<FrameSurface | null>(null);
  const door = useMemo<HistoryLineDoor>(
    () => ({
      chosen: selection?.sessionId ?? null,
      waits: null,
      live: live && selection !== null,
      resume: async () => ({ state: "resumed" }),
      jump: async () => ({ state: "jumped" }),
      project: FIXTURE_HISTORY_PROJECT,
      newTerminal: async () => ({ state: "opened" }),
    }),
    [selection, live],
  );
  return (
    <>
      <HistoryRoomView
        ports={ports}
        openAt={openAt}
        onSelect={setSelection}
        storage={null}
        keys={keys}
      />
      <Composer
        view="history"
        keys={keys}
        surface={surface}
        onSurfaceChange={setSurface}
        godview={FIXTURE_LINE_DOOR}
        history={door}
        host={{}}
        bindKeys={false}
        track={<ViewsTrackView view="history" keys={keys} />}
      />
      <CommandPalettePreview
        view="history"
        keys={keys}
        historyWaits={chosenSessionWaits(door)}
        historyLive={door.live}
      />
    </>
  );
}
