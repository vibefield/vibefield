import type { ReactElement } from "react";
import { HistoryOpenFailedState, HistoryOpeningState } from "../../history/HistoryOpening";
import { FIXTURE_UNREAD_AGENTS } from "../account-fixtures";
import { Section, Specimen } from "../catalog-ui";
import { HistoryImportSignPlate } from "../HistoryImportSignPreview";
import { HistoryPreview, HistoryResumePlate } from "../HistoryPreview";
import { PeekPlate } from "../PeekPreview";

// History (AR-8c; DESIGN.md §8 "History"): rosetta's room as the frame holds
// it, on the package's fixture ports — the shipping view in every state the
// host owns: the room on the cover's glass, a session chosen with its Resume
// live in the palette and the line's New terminal in the project shown (HN-7),
// one running here with its Jump to (P3), the index not
// answering, History before its past (HG-2: the card behind glass over the
// sample room, where "nothing enrolled yet" stood), and an agent with a past offered at its
// head (AO-6b) — and the two faces before the room (2026-10-04, the room's own
// chunk): opening, and a room that could not open. Its search is the frame's Peek (2026-10-08;
// §8 "Search — the Peek"): the shipping controller over a fixture port drawn
// from the same demo — the button at rest, and the popup holding words. IM-1: the import's sign beside it, the room
// over the package's simulated cold import at three moments, the shipping circle drawing what the room hands out.

/** A chunk refusal in the loader's own words, real-shaped. */
const FIXTURE_OPEN_FAILURE =
  "Failed to fetch dynamically imported module: vibefield-app://shell/assets/HistoryRoomView-B3aXq9Lk.js";
export function HistorySection(): ReactElement {
  return (
    <Section
      id="history"
      index="11a"
      eyebrow="History"
      title="rosetta's room, on the cover's glass"
      description="History is rosetta's own room — the projects, the sessions, the panels and the transcript — mounted as a package behind VibeField's ports: lists and figures over fieldd's doors, one session's body over the direct plane with a grant of its own. It paints no ground of its own here; on the desk its transcript's top fade is paint in the glass's own colour, never frost, and its day heads keep the room's own frost (the cover is a tint over a still of the desk), its columns end at the reserve, and its states are said in the frame's words."
    >
      <Specimen title="The room on the cover's glass" source="history/HistoryRoomView.tsx" bleed>
        <div className="vf-ds-history-plate" data-state="room">
          <HistoryPreview state="room" />
        </div>
      </Specimen>
      <Specimen
        title="History by project — fieldd's projects, each session filed by its key (PJ-4)"
        source="history/doors.ts"
        bleed
      >
        <div className="vf-ds-history-plate" data-state="projects">
          <HistoryPreview state="projects" />
        </div>
      </Specimen>
      <Specimen
        title="A session chosen — its Resume in the palette, the line's New terminal in its project"
        source="history/HistoryView.tsx"
        bleed
      >
        <div className="vf-ds-history-plate" data-state="chosen">
          <HistoryResumePlate />
        </div>
      </Specimen>
      <Specimen
        title="The chosen session runs here — the palette's row says Jump to"
        source="history/HistoryView.tsx"
        bleed
      >
        <div className="vf-ds-history-plate" data-state="running">
          <HistoryResumePlate live />
        </div>
      </Specimen>
      <Specimen
        title="Search — the frame's button beside Apps at the head's left, ⌘F printed under it (History before anything is read)"
        source="frame/Peek.tsx"
        bleed
      >
        <PeekPlate state="closed" />
      </Specimen>
      <Specimen
        title="The Peek — “plus” held: the list, and the peek beside it, + Filter and the small switch at the field's end (SE-D1); a pick opens the room at the line"
        source="frame/PeekView.tsx"
        bleed
      >
        <PeekPlate state="open" />
      </Specimen>

      <Specimen
        title="The import beside search — the History circle while it reads, its panel open: each step's opening, each agent, and what is read and kept on this Mac (IM-1)"
        source="frame/HistoryImportSign.tsx"
        bleed
      >
        <HistoryImportSignPlate moment="reading" />
      </Specimen>
      <Specimen
        title="The import's last step — search building, the archive written to disk (IM-1)"
        source="frame/HistoryImportSign.tsx"
        bleed
      >
        <HistoryImportSignPlate moment="search" />
      </Specimen>
      <Specimen
        title="After the import — the circle stays, at rest: the History glyph alone, its panel what each agent last brought in (IM-D2)"
        source="frame/HistoryImportSign.tsx"
        bleed
      >
        <HistoryImportSignPlate moment="rest" />
      </Specimen>
      <Specimen
        title="From outside VibeField, not brought in — under the ones it reads, with the census's facts and its Bring in (HD-7; HR-V4)"
        source="frame/HistoryImportSign.tsx"
        bleed
      >
        <HistoryImportSignPlate moment="rest" unread={FIXTURE_UNREAD_AGENTS} />
      </Specimen>

      <Specimen
        title="History isn't answering — the index's state, inside the frame"
        source="history/doors.ts"
        bleed
      >
        <div className="vf-ds-history-plate is-short" data-state="unavailable">
          <HistoryPreview state="unavailable" />
        </div>
      </Specimen>
      <Specimen
        title="History before its past — while no session is listed, the card on the glass over the room itself, frosted, its rows the agents not brought in (HG-2; HR-D9)"
        source="history/HistoryGlass.tsx"
        bleed
      >
        <div className="vf-ds-history-plate" data-state="before">
          <HistoryPreview state="before" />
        </div>
      </Specimen>
      <Specimen
        title="Earlier sessions, offered once — one row at History's head naming every agent waiting (HR-D23)"
        source="history/HistoryOffer.tsx"
        bleed
      >
        <div className="vf-ds-history-plate" data-state="offer">
          <HistoryPreview state="offer" />
        </div>
      </Specimen>
      <Specimen
        title="History keeps what you run — the update row, said once, with OK and History Settings… (HR-D31)"
        source="history/HistoryOffer.tsx"
        bleed
      >
        <div className="vf-ds-history-plate" data-state="update">
          <HistoryPreview state="update" />
        </div>
      </Specimen>
      <Specimen
        title="Opening History — the hold while the room's chunk is on its way: the living mark, its line under it, late 120ms (HG-W1)"
        source="history/HistoryOpening.tsx"
        bleed
      >
        <div className="vf-ds-history-plate is-short" data-state="opening">
          <HistoryOpeningState />
        </div>
      </Specimen>
      <Specimen
        title="History could not open — what failed, in its own words, and Retry"
        source="history/HistoryOpening.tsx"
        bleed
      >
        <div className="vf-ds-history-plate is-short" data-state="failed">
          <HistoryOpenFailedState reason={FIXTURE_OPEN_FAILURE} onRetry={() => undefined} />
        </div>
      </Specimen>
    </Section>
  );
}
