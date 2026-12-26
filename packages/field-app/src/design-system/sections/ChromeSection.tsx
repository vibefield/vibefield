import { resolveTheme, type ThemePreference } from "@vibefield/contracts";
import { SegmentedControl } from "@vibefield/design-kit/primitives";
import { type ReactElement, useState } from "react";
import { MeMenuView } from "../../account/MeMenu";
import { DealtIconDeck } from "../../frame/apps/dealt-icons/design-system";
import { ComposerLineView } from "../../frame/ComposerLine";
import { type FrameSurface, sheetShelf } from "../../frame/frame-surface";
import { SNAPSHOT_NO_DOOR } from "../../frame/line-model";
import { ViewsTrackView } from "../../frame/ViewsTrack";
import { AwayPreview } from "../AwayPreview";
import {
  FIXTURE_ME,
  FIXTURE_ME_OFFLINE,
  FIXTURE_OTHERS,
  FIXTURE_OTHERS_WAITING,
} from "../account-fixtures";
import { Section, Specimen } from "../catalog-ui";

const ME_STATES = ["Three users", "Waiting", "Plugin updates", "One user · offline"] as const;
type MeState = (typeof ME_STATES)[number];

/** AU-2 — the update row's states, in the page's groups (the fixtures'). */
const UPDATE_GROUP_OPTIONS: readonly { id: UpdateCornerGroup; label: string }[] = [
  { id: "path", label: "The path" },
  { id: "edges", label: "Choices · line 3" },
  { id: "held", label: "Held" },
  { id: "answers", label: "A check's answers" },
  { id: "acts", label: "Restart · Download" },
];

import { AT_WORK_PLATES, AtWorkLivePlate, AtWorkPlate } from "../AtWorkPreview";
import { CardBloomPlate } from "../CardBloomPreview";
import {
  CARD_FIXTURES,
  CARDS_STATES,
  CardFacesPlate,
  CardsFromPlate,
  CardsInspectPlate,
  CardsPlate,
  CardsPress,
  FROM_FIXTURES,
  FROM_REACHED,
  INSPECTED,
  MORE_FIXTURES,
  WAITING_FIXTURES,
} from "../CardsPreview";
import { ChatSpecimen } from "../ChatPreview";
import { ComposerLinePlate, LINE_STATES } from "../ComposerLinePreview";
import { AppearancePlate, CORNER_PICKS, CornerPlate } from "../CornerPreview";
import { CrewCardLivePlate, CrewCardPlates } from "../CrewCardPreview";
import { DeskPreview } from "../DeskPreview";
import { HEAD_STATES, HeadLive, HeadPlate } from "../HeadPreview";
import { NeedsCardLivePlate, NeedsCardPlates } from "../NeedsCardPreview";
import { NewSparkSpecimen } from "../NewSparkPreview";
import { PACKAGE_CIRCLE_STATES, PackageCirclePlate } from "../PackageCirclePreview";
import { PaneProfileMenuPlate } from "../PaneProfileMenuPreview";
import { PEERS_STATES, PeersPlate } from "../PeersPreview";
import { PEGBOARD_STATES, PegboardPlate, StageBoard } from "../PegboardPreview";
import {
  BAR_STATES,
  HAND_STATES,
  HandPlate,
  SelectionBarPlate,
  WORDS_STATES,
  WordsPlate,
} from "../SelectionBarPreview";
import { SmallChatSpecimen } from "../SmallChatPreview";
import { SparkProfilePlates } from "../SparkProfilePreview";
import { SPARKS_ROW_STATES, SparksRowPlate } from "../SparksRowPreview";
import { SwitchPreview } from "../SwitchPreview";
import { UpdateFacePlate, UpdateMenuPlate } from "../UpdateCornerPreview";
import {
  UPDATE_CORNER_GROUPS,
  UPDATE_FACE_STATES,
  type UpdateCornerGroup,
  type UpdateCornerState,
} from "../updates-settings-fixtures";
import { FRAME_STATES, ViewFramePreview, ViewsTrackSpecimen } from "../ViewFramePreview";

export function ChromeSection({
  dark,
  onToggleTheme,
}: {
  dark: boolean;
  onToggleTheme: () => void;
}): ReactElement {
  // The frame's one owner of the open surface, in fixture: the head's
  // explorer and zoom menu and the line's Objects are one value here too.
  const [surface, setSurface] = useState<FrameSurface | null>(null);
  const trayOpen = surface === "objects";
  const [meOpen, setMeOpen] = useState(false);
  const [meSpecimenOpen, setMeSpecimenOpen] = useState(true);
  const [meState, setMeState] = useState<MeState>("Three users");
  // The playground's Theme drives this page's own theme (the app's stand-in):
  // Auto reads the OS's query, as main's owner reads nativeTheme.
  const [themePick, setThemePick] = useState<ThemePreference>(dark ? "dark" : "light");
  const chooseTheme = (pick: ThemePreference): void => {
    setThemePick(pick);
    const osDark =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    if ((resolveTheme(pick, osDark) === "dark") !== dark) onToggleTheme();
  };
  const playgroundTheme = { preference: themePick, resolved: dark ? "dark" : "light" } as const;
  const [updateGroup, setUpdateGroup] = useState<UpdateCornerGroup>("path");
  const [updateState, setUpdateState] = useState<UpdateCornerState>("current");
  const updateStates: readonly UpdateCornerState[] = UPDATE_CORNER_GROUPS[updateGroup];
  const chooseUpdateGroup = (group: UpdateCornerGroup): void => {
    setUpdateGroup(group);
    setUpdateState(UPDATE_CORNER_GROUPS[group][0]);
  };

  const changeSurface = (next: FrameSurface | null): void => {
    setSurface(next);
    if (next !== null) setMeOpen(false);
  };

  return (
    <Section
      id="chrome"
      index="06"
      eyebrow="Field chrome"
      title="Islands over the canvas"
      description="The window stays a field. Controls float at the edges, while one physical object morphs between a compact island and its expanded role."
    >
      <Specimen title="Field chrome playground" source="frame/* · hud/*" bleed>
        <div
          className="vf-ds-field-stage"
          data-docs-open={sheetShelf(surface) !== null}
          data-board-open={trayOpen}
        >
          <DeskPreview
            dark={dark}
            background="var(--vf-canvas-bg)"
            className="vf-ds-stage-ground"
            interactive={false}
            label="Production canvas ground behind the field chrome"
          />
          <div className="vf-ds-stage-card card-a" />
          <div className="vf-ds-stage-card card-b" />
          {/* The head on its real controller (One Frame FR-3), in a folder —
              Apps' circle at its left (A3) and the readout beside it (SA-3;
              its right end is the sparks' row's). The circle grows the Apps
              sheet, whose Live waits here, with no plugin host to bind the
              Hub. */}
          <HeadLive surface={surface} onSurfaceChange={changeSurface} />

          {/* Objects: the board risen behind the line (DK-13) — the desk's own drawer in the
              product, a plain board here, the shipping filters in its band; the stage
              behind it neither recedes nor dims (R14). */}
          <StageBoard open={trayOpen} />

          {/* The line is the board's door (One Frame FR-2, DK-13): its create
              raises the pegboard behind it, and its ⊕ is what turns to ✕. A
              catalog has no capture door, so its snapshot waits and says so. */}
          <ComposerLineView
            view="canvas"
            keys="mac"
            track={<ViewsTrackView view="canvas" keys="mac" />}
            objectsOpen={trayOpen}
            snapshotWaits={SNAPSHOT_NO_DOOR}
            onCreate={() => changeSurface(trayOpen ? null : "objects")}
          />

          <div className="vf-ds-demo-me">
            <MeMenuView
              me={FIXTURE_ME}
              others={FIXTURE_OTHERS}
              open={meOpen}
              onOpenChange={(nextOpen) => {
                setMeOpen(nextOpen);
                if (nextOpen) setSurface(null);
              }}
              onOpenSettings={() => undefined}
              onOpenPlugins={() => undefined}
              onOpenAccount={() => undefined}
              onLink={() => undefined}
              onSwitch={() => undefined}
              onNewUser={() => undefined}
              theme={playgroundTheme}
              onThemeChange={chooseTheme}
            />
          </div>
        </div>
        <p className="vf-ds-stage-caption">
          The head — the field's name pill with its crumbs, whose chevron and package grow its sheet
          on Fields or Apps, and the zoom readout, which grows its menu — the line's Objects and
          your face are interactive. Open one to inspect its motion and the rule that only one of
          them is open at a time. Your menu's Theme sets this page's theme, as it sets the app's.
        </p>
      </Specimen>

      <Specimen
        title="The head — the name pill, its sheet's two shelves, the zoom readout, the palette"
        source="frame/HeadView.tsx · hud/CommandPalette.tsx · DESIGN.md §8, §5, §6, §10"
        bleed
      >
        <div className="vf-ds-head-plates">
          {HEAD_STATES.map((state) => (
            <HeadPlate key={state} state={state} />
          ))}
          <HeadPlate state="zoom" keys="other" />
        </div>
        <p className="vf-ds-stage-caption">
          Every state the page's head plates draw — the field's top as one name, the package circle
          at the head's left with its dot while a source is unavailable, the crumbs folded into the
          pill inside a folder, a long path in a narrow window dropping whole leading names,
          renaming in place, the pill's sheet grown on Fields, the Apps sheet grown from the circle
          over the desk (the islands — Favorites, Recent, each project — then Live on its own
          island) and the same sheet under a cover, the zoom's solid menu with its keys, and the
          palette under the head — then the zoom's keys as Windows says them, in this page's theme.
          No keycaps and no plus in the head.
        </p>
      </Specimen>

      <Specimen
        title="The view frame — the views track and the cover"
        source="frame/* · DESIGN.md §10, §8, §6"
        bleed
      >
        <ViewFramePreview dark={dark} />
        <p className="vf-ds-stage-caption">
          The canvas is the ground floor; Godview, History and Chat are one cover over it, each on
          its own ground at the covers' 72% glass, their content ending 88 above the foot. The track
          stands above every view at the line's left end, each key printed under its glyph. Pick a
          state, or click a cell: the cover rises, swaps in place and lowers, and only the thumb
          travels.
        </p>
        <div className="vf-ds-views-plates">
          {FRAME_STATES.map((state) => (
            <ViewsTrackSpecimen key={state} state={state} />
          ))}
          <ViewsTrackSpecimen state="rest" keys="other" />
        </div>
        <p className="vf-ds-stage-caption">
          Every state the page's plates show for the track — at rest, ⌘ held, Godview, History,
          importing, Chat, a spark that needs you (the cell's dot and the note over it), and the
          keys as Windows prints them — in this page's theme.
        </p>
      </Specimen>

      <Specimen
        title="Chat — the sparks, newest activity first, and the thread"
        source="chat/ChatPanelView.tsx · chat/ThreadFlowView.tsx · chat/ThreadItemsView.tsx · chat/ChatComposerView.tsx · DESIGN.md §8 “Chat's list”, “Chat's thread”, “Chat's composer”, §2.10"
        bleed
      >
        <ChatSpecimen />
        <p className="vf-ds-stage-caption">
          The fourth view (SP-1b): the sparks fieldd keeps, each a face, a name and its status word;
          Asking you, Needs your OK and Stuck in the attention ink with the orange dot, which
          outlasts a need that ended off screen; an unread thread in cyan. The thread (TH-1) is the
          spark's conversation under its head, read from the transcript VibeField keeps: your words
          in bubbles with their receipts, its replies whole beside its face, its tools one quiet
          line a turn. Its head holds the thread's act (TH-2): Jump to awake, Wake asleep — waiting
          while it wakes, and refused in fieldd's words in the status's place — and none for a spark
          whose session never started. A spark asleep with its held send waiting on you (CP-3) says
          Needs your OK, with Wake, and its card stands in its thread's foot. A spark that has never
          worked says hello as its conversation's first row, with its three starters (NS-D4), which
          wait while one is sent. At the thread's foot, its composer: the draft, the mic and send,
          at rest, typing, and waiting while a send or a wake runs; @'s list with the agents to
          start and the sessions running, and its words while it reads, when nothing matches, when
          there is nothing to add, when the spark's profiles can't be read, and when what is running
          can't be, the agents to start standing; an agent's menu in its box (its model and Effort),
          while its picker is read and when it can't be; and the chips an agent, a session and a
          card make. Fixture sparks, rows and agents, read by the product's own readings.
        </p>
      </Specimen>

      <Specimen
        title="The needs-you card — what waits on you, in the thread"
        source="chat/NeedsCardView.tsx · chat/needs-card.ts · chat/needs-card-stand.ts · DESIGN.md §8 “Chat's thread”, §9 “Chat's words”"
        bleed
      >
        <NeedsCardLivePlate />
        <NeedsCardPlates />
        <p className="vf-ds-stage-caption">
          CP-3: the queue's item for the thread's spark, one card at a time in its foot, drawn by
          Chat. Live, the product's own controller over three of Vela's items, answered by a fixture
          door after a beat: an act pressed waits with its word and an ellipsis, then says what you
          said (a send that could not go, a spawn its sleeping spark has not heard) for a note's
          time, and leaves; the next rises once it has gone. Tab reaches the acts with the kit's
          ring, and a pressed act puts the keyboard on the card; Reduced motion fades each way.
          Still, each kind as it waits — a spark's question (1 of 3), a held send, a held spawn past
          the cap, an agent's ask with Show alone, a kind this build does not know — then answering,
          refused, answered three ways and a narrow thread, by this page's light and by the Moon's.
          Fixture items read by the product's own card.
        </p>
      </Specimen>

      <Specimen
        title="Chat's crew card — the agents Vela started, at their time in its thread"
        source="chat/CrewCardView.tsx · chat/crew-card.ts · chat/crews-port.ts · DESIGN.md §8 “Chat's crew card”, §9 “Chat's words”"
        bleed
      >
        <CrewCardLivePlate />
        <CrewCardPlates />
        <p className="vf-ds-stage-caption">
          SP-1e2: when Vela starts agents, one card under its act line, kept live. Live, the
          product's own reader over a fixture door, stepping a crew a beat at a time: four Starting
          with no model named, their models named, then Done one by one to All done, the ring easing
          as each finishes. Still, starting, 1 of 4 done with a member's ask at the foot, All done,
          a member ended and the others renumbered, after a reload, its crews unreadable (the
          bound), the board unreadable, Vela asleep, two crews at their times, 1 of 4 done · 1
          ended, All ended, members that differ, a shared model with no effort, neither door
          readable and a narrow thread, by this page's light and by the Moon's. Fixture crews, board
          rows and Agent Profiles read by the product's own card; its rows and its foot open nothing
          here.
        </p>
      </Specimen>

      <Specimen
        title="A spark's profile — the agent it thinks with, under its name"
        source="chat/SparkName.tsx · chat/SparkProfileCard.tsx · DESIGN.md §8 “Chat's thread”, “Its profile”"
        bleed
      >
        <SparkProfilePlates />
        <p className="vf-ds-stage-caption">
          SA-14: the name in a thread's head is a button, and a press hangs the spark's profile
          under it. Live, the product's own name, by the mouse or the keyboard: Tab to it, then
          Space or Return, and the card takes the keyboard; Esc, a press outside it, the next press
          or Tab away folds it, and the focus goes back to the name. Still, what it says: the agent
          Vela thinks with and the model its session runs on, the agent alone while it sleeps, and
          an agent this build's catalog doesn't know by its id, by this page's light and by the
          Moon's. Reduced motion fades it. Fixture rows read by the product's own reading.
        </p>
      </Specimen>

      <Specimen
        title="A spark's chat, over any view — its thread and its message field, under a head of its own"
        source="chat/SmallChatView.tsx · chat/small-chat.css · chat/ThreadBodyView.tsx · frame/sparks/SmallChatShell.tsx · DESIGN.md §8 “A spark's chat, over any view”"
        bleed
      >
        <SmallChatSpecimen />
        <p className="vf-ds-stage-caption">
          SA-7: a press on a spark's star opens its chat over the view you are in. It is Chat's own
          thread and message field at 440 wide, under a head with the spark's name, the way to its
          profile, over its status's word, then Pin or Unpin, Open in Chat and Minimize. At rest and
          pinned; just made, a starter too long for its line on two; waiting on you; a crew's card
          with a long name in it, and one that says why it can't be read, on a line of its own; Pin
          pressed with five pinned, which the status's place answers; @'s list, which scrolls where
          the window is low; asleep; and a conversation that can't be read. Each stands in the
          frame's own glass at the right end of a window, one that leaves it its full height and the
          smallest there is, by this page's light and by the Moon's, and grows out of its star's
          place in the row as you choose it. The acts, the starters and the card answer nothing
          here.
        </p>
      </Specimen>

      <Specimen
        title="The New spark sheet — a name, an agent, and the face it is dealt"
        source="chat/NewSparkSheetView.tsx · DESIGN.md §8 “The New spark sheet”, §2.10"
        bleed
      >
        <NewSparkSpecimen />
        <p className="vf-ds-stage-caption">
          Chat's create (SP-1c): a suggested star name, ↻ for another face, the agent it thinks with
          and its menu, the profiles once there is more than This Mac, and Create. Live, the
          product's own sheet over fixture doors (Create hatches after a beat); still, the agent
          menu, the profiles and a name another spark holds.
        </p>
      </Specimen>

      <Specimen
        title="The package circle — Apps under a cover"
        source="frame/PackageCircleView.tsx · DESIGN.md §8, §10, §6"
        bleed
      >
        <div className="vf-ds-package-plates">
          {PACKAGE_CIRCLE_STATES.map((state) => (
            <PackageCirclePlate
              key={`${state}-${dark ? "dark" : "light"}`}
              state={state}
              dark={dark}
            />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          Apps' door stands at the head's left in every view, Canvas too since A3: the package
          circle, 40 on the line's glass at x 96. One head gap after it stands search, or on Canvas
          the zoom readout; under a cover the pill is the desk's and hides with it. Over Godview the
          Stories row keeps one head gap from search's place, a side of 200; over History the
          circle's dot says an app's source is unavailable, and its tooltip which — "Apps —
          vibe-field's source is unavailable"; while the terminals are maximized it stands at the
          left end of their title bar, 30 × 24 in the deck's ink, search 4 after it, its tooltip
          saying how many — "Apps — 2 sources unavailable". It grows the Apps sheet, which the
          head's plates draw: the islands, then Live on its own island.
        </p>
      </Specimen>

      <Specimen
        title="The sparks' row — the pinned sparks in every view, and the chat a star opens"
        source="frame/sparks/SparksRowView.tsx, SmallChatShell.tsx · DESIGN.md §8 “The sparks' row”, “A spark's chat, over any view”, §2.10, §9"
        bleed
      >
        <div className="vf-ds-sparks-row-plates">
          {SPARKS_ROW_STATES.map((state) => (
            <SparksRowPlate key={`${state}-${dark ? "dark" : "light"}`} state={state} dark={dark} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          The head's right end, Apps' mirror: a capsule of the line's glass, 40 tall and 16 in, its
          stars 30 on their discs and 8 apart, laid from its right end so it stands in one place in
          every view. Over the desk, the label under the first star: its name, its status and its
          key. Over Godview, a spark that isn't pinned stands at the left end while its chat is
          open, ringed 2 clear of its disc. While the terminals fill the window the stars stand
          alone in their title bar, 22 and 6 apart, before the hairline. A star moves while its
          spark works, while the pointer is on it and while its chat is open; at rest it is a still.
          The row is one stop of Tab, and ← → Home End go along it. A press on a star opens its chat
          8 under the row: 440 wide, as tall as the window less 144 and never over 640, solid chrome
          with corners 22 and 38 and a sheet's shadow, dimming nothing. It grows out of the star and
          folds into it, both 600ms on the island curve, and what stands in it shows 160ms behind
          the glass. Another star's chat takes its place there; a second press, or Escape in it,
          folds it. The stars and the chats are read from one list, Chat's own, so the star in the
          row and the one in its chat are one spark's.
        </p>
      </Specimen>

      <Specimen
        title="The dealt icon — every pattern in every palette, and a glyph on its pool"
        source="frame/apps/dealt-icons · DESIGN.md §8"
        bleed
      >
        <DealtIconDeck />
        <p className="vf-ds-stage-caption">
          Each app is dealt one picture of the 196, apart from its neighbours, once and for good:
          the Mark Lab's five looks with the loop lifted and the first drawing's Warp and Contour,
          each in the lab's 28 palettes, drawn here by the drawing main runs in its hidden window.
          An app whose maker named an icon word wears its glyph on a pool of its own picture, veiled
          just enough for 3:1; until the agent plane keeps that word, every app is its picture
          alone.
        </p>
      </Specimen>

      <Specimen
        title="The line — [views] snapshot create"
        source="frame/ComposerLine.tsx · DESIGN.md §8, §5, §10"
        bleed
      >
        <div className="vf-ds-line-plates">
          {LINE_STATES.map((state) => (
            <ComposerLinePlate key={state} state={state} />
          ))}
          <ComposerLinePlate state="gv" keys="other" />
        </div>
        <p className="vf-ds-stage-caption">
          The line, 300 wide at 76 from the left (LN-D1): the views track, the snapshot and the
          view's one act. The snapshot is a ghost until the pointer comes, filled while the tool is
          up, and faint where there is no capture door. The create: Canvas's Objects — faint while
          an object is in hand, "Put it down first" (R14) — Godview's New terminal, History's New
          terminal in the project the room shows (HN-7); Godview's keys as Windows prints them last.
          The note at its two places: a new terminal said over the create, and a paste too large for
          its pane's terminal (D6) said from the line's left edge, its size and how much of it one
          paste carries.
        </p>
      </Specimen>

      <Specimen
        title="The pegboard — Objects, behind the line"
        source="field/desk/pegboard/* · DESIGN.md §8, R14, R19"
        bleed
      >
        <div className="vf-ds-board-plates">
          {PEGBOARD_STATES.map((state) => (
            <PegboardPlate key={`${state}-${dark ? "dark" : "light"}`} state={state} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          The board is the desk's own drawer, teak and edge to edge, risen behind the line by its
          create or B; the stage behind it neither recedes nor dims. Carved into the plank laid over
          its header VibeField draws the search field at its left end, the filters centred — the
          kit's segmented control cut for the wood, each word half filled and the chosen one filled
          whole over a brass bar that slides 240 ms on the drawer's curve, All, then the categories
          the lay offers whose plugin is on, no counts — and More in Plugins at its right end. Past
          the band's room the filters scroll, the end where more lies fading. The band follows the
          drawer every frame of its slide and fades in over its last 40 %. From the keyboard the
          board is a stop of Tab after them: the arrows ring the specimen in focus where the desk
          draws it, its name on a chip under the ring, ⏎ lays it at the view's centre, Esc closes.
          Words in the field lay only what they find, the best ringed, no filter chosen; words that
          find nothing leave the board empty, saying so on its face and offering Plugins on Discover
          searching them. By night the words take the wood's moonlit inks. The plates stand a plain
          board in the wood's colour in for the desk's, and search its stand-ins by the product's
          own match.
        </p>
      </Specimen>

      <Specimen
        title="Peers on the mat — the room's other people, by face"
        source="field/desk/peers/* · DESIGN.md §8, §2.8, §13"
        bleed
      >
        <div className="vf-ds-peers-plates">
          {PEERS_STATES.map((state) => (
            <PeersPlate key={`${state}-${dark ? "dark" : "light"}`} state={state} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          Another person's pointer on the desk is VibeField's own cursor — ICE's are off, so nobody
          is drawn twice (DK-16): the arrow, 18 × 22 with its tip on the pointer, in the presence
          ink on a paper-white edge; the label a chip on the line's glass 14 right of and 18 below
          it, the face first, then the name — never the person's colour. Placed every frame through
          the camera; hidden after 8 s idle, when the pointer leaves its window or its canvas, under
          a cover and while the board is out. The plates lay the lit mat where the desk draws it.
        </p>
      </Specimen>

      <Specimen
        title="At work on the mat — who is at work on an object, in its project's colour"
        source="field/desk/at-work/* · DESIGN.md §8, §2.6, §2.8, §2.9, §2.10, §5, §6"
        bleed
      >
        <AtWorkLivePlate dark={dark} />
        <div className="vf-ds-atwork-plates">
          {AT_WORK_PLATES.map((state) => (
            <AtWorkPlate key={`${state}-${dark ? "dark" : "light"}`} state={state} dark={dark} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          An agent at work on a desk object wears one marker stroke round it in the colour Godview
          gives its project — 9, 8 or 7 px, nested out from 17 px, never over the pencil — and its
          sticker, its catalog mark on foil, down the object's right side; past three agents the
          third seat counts the rest on paper. State is said by motion and in words, and the mark
          never changes colour for it: reading runs the ink wet at 95 px/s, acting at 235; needs-you
          lifts the sticker, a ring leaves it every 2.4 s and its name stands on the line's glass; a
          failure shivers once; your hand on it greys it. A spark at work is its free star and a
          starlight line, the star's props in the engine's own colours (an amber lock, a red ✕); a
          crew run's sticker wears its spark's printed star. Zoomed out the strokes merge, then
          become a 2 px line. The live plate is the GL layer, and keeps the band ICE's pencil lies
          in clear on a selected object; the plates below are its DOM form — still, never a blank —
          on the lit mat where the desk draws it.
        </p>
      </Specimen>

      <Specimen
        title="The hand — every copy a card at the foot"
        source="frame/cards/* · DESIGN.md §8, §5, §6"
        bleed
      >
        <CardsPress dark={dark} />
        <div className="vf-ds-cards-plates">
          {CARDS_STATES.map((state) => (
            <CardsPlate key={`${state}-${dark ? "dark" : "light"}`} state={state} />
          ))}
          {FROM_REACHED.map((id) => (
            <CardsFromPlate key={`${id}-${dark ? "dark" : "light"}`} reach={id} />
          ))}
          {INSPECTED.map((id) => (
            <CardsInspectPlate key={`${id}-${dark ? "dark" : "light"}`} card={id} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          The shipping fan over fixture cards, one of every maker, placed by the product's own
          model: at rest, the top 68 of each card fanned about a point below the window, clear of
          the line at the left, its marks and its preview's head showing; the reach on the third
          card — up whole and straight, its chip on its top right corner, its name and where it came
          from above it; the same reach while Chat shows, the card rising only its tip to the
          panel's foot, never over the composer; raised (⇧⌘V), every card up and straight, the
          keyboard's card ringed; a card carried out of the hand over a pane, its place kept in the
          fan, the pane ringed and saying "Paste into vibe-field" over the card; where cards came
          from, each reached in turn — a paste with no caret by its act alone, a copy made in
          Settings by the view under it, and one History's room made by History alone; and five
          cards picked up, each floating over a quiet window with a line from each of its marks to
          what dealing it that way gives. Drag one to spin it.
        </p>
        <CardFacesPlate cards={CARD_FIXTURES} />
        <CardFacesPlate cards={CARD_FIXTURES} night />
        <CardFacesPlate cards={WAITING_FIXTURES} />
        <CardFacesPlate cards={MORE_FIXTURES} />
        <CardFacesPlate cards={FROM_FIXTURES} />
        <CardBloomPlate />
        <p className="vf-ds-stage-caption">
          A card is three things: its maker's stock, its marks, and its preview (DESIGN.md §8 "A
          card"). Twice their size, by day and by the Moon: words, a file, a note in its own hand,
          an agent on the film, a plain terminal on black, two sparks on their own nights, a browser
          and a phone lying on the stocks their manifests name, and a snapshot. Then a drag from
          another app before it is let go, saying only its kind; a terminal's copy, a message and
          two objects at once on the mat's stock; and what another app, Settings and History deal.
        </p>
      </Specimen>

      <Specimen
        title="The corner — your face, and the Me menu above the line with Theme"
        source="account/MeMenu.tsx · panels/AppearanceSection.tsx · DESIGN.md §8, §10"
        bleed
      >
        <div className="vf-ds-corner-plates">
          {CORNER_PICKS.map((pick) => (
            <CornerPlate key={`${pick}-${dark ? "dark" : "light"}`} pick={pick} dark={dark} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          The page's "Your face" plates: the face on the foot axis at the corner, its menu opening
          above the line — never around the face — nearest first: you, Settings… ⌘,, Theme, New
          user…, the switch list. Theme is the app's one theme control, held at Light, Dark and
          Auto; Auto follows this page's theme, as it follows the OS in the app.
        </p>
        <AppearancePlate pick="auto" />
        <p className="vf-ds-stage-caption">
          Settings → Appearance — the same setting, the same three (FC-D5).
        </p>
      </Specimen>

      <Specimen
        title="The selection bar — over the desk's selection, and grown into its menu"
        source="field/desk/bar/* · DESIGN.md §8, §13, §10"
        bleed
      >
        <div className="vf-ds-bar-plates">
          {BAR_STATES.map((state) => (
            <SelectionBarPlate key={`${state}-${dark ? "dark" : "light"}`} state={state} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          The desk's object chrome (DK-11): the bar on the line's glass, 10 above the selection's
          brackets (or 10 below under the safe top) — Make a card · rule · the kind's acts ·
          Duplicate · Tape it down · More · rule · Delete. Make a card (CS-D11 A, ⌘C) deals the
          selection into the hand as one card, one object or several. A kind's own drawing is the
          bar's one path renderer (the clock's stopwatch); an act with no glyph is its label; a name
          the set lacks is the `missing` mark. Taped, Lift the tape and no Duplicate; a missing face
          names its type and word where the acts would stand. More grows the same element into its
          solid menu — up, or down near the top — nearest first, the eyebrow at the far end.
        </p>
      </Specimen>

      <Specimen
        title="The badge's list — a pane's browser profile"
        source="field/desk/profiles/* · DESIGN.md §8 A pane's browser profile, Its list"
        bleed
      >
        <div className="vf-ds-bar-plates">
          <PaneProfileMenuPlate
            key={dark ? "dark" : "light"}
            caption="Work, the pane's own — three profiles on this Mac"
          />
        </div>
        <p className="vf-ds-stage-caption">
          A click on a pane's badge (BP-D16 A) grows the frame's solid menu from it, 6 under its
          foot with its start 6 before it: this Mac's profiles, each with its light and Default
          unlit, the pane's own checked at the row's start; a hairline; making a new one, whose name
          field opens under its row; and at the foot the Browser's page in Plugins…, never Settings.
          Taking a profile opens the page fresh in it and is never an undo step. The pane and its
          badge are stand-ins: the desk draws the badge in the pane's glass.
        </p>
      </Specimen>

      <Specimen
        title="The words bar — the same bar over the selected words"
        source="field/desk/bar/* · DESIGN.md §8 The words bar, §13"
        bleed
      >
        <div className="vf-ds-bar-plates">
          {WORDS_STATES.map((state) => (
            <WordsPlate key={state} state={state} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          While a sheet is written and words on it are selected (IK), the same element stands 10
          above them with the words' row — Pen ▾ · Highlight ▾ · rule · Strike · Underline · rule ·
          Clear · More — the words' pen a dot and their highlighter a stripe in the desk's own inks,
          hollow when the words share none. Pen ▾ and Highlight ▾ swap the row for their choices,
          Back first and the words' choice ringed; a choice applies at once and the row stays.
          Strike and Underline are toggles, the inverted solid while on. More waits for the
          clipboard's rows.
        </p>
      </Specimen>

      <Specimen
        title="The tools in hand — the same bar, under the head"
        source="field/desk/bar/* · DESIGN.md §8 Tools in hand, §13"
        bleed
      >
        <div className="vf-ds-bar-plates vf-ds-bar-plates--hand">
          {HAND_STATES.map((state) => (
            <HandPlate key={`${state}-${dark ? "dark" : "light"}`} state={state} dark={dark} />
          ))}
        </div>
        <p className="vf-ds-stage-caption">
          An object picked up (DK-12): the same element travels into the hand — 560 ms on the island
          curve, its contents cross-fading over the last 120 — and stands under the head at y 64,
          the held object's reading fit keeping 116 above it and 100 below. Make a card · rule · the
          kind's tools in their declared order (a 6 gap where the run changes between pages, inks
          and tools) · the readout · rule · Done. A pen or a marker is a dot in its own ink, the one
          in hand ringed; a mode without a swatch (the eraser, the calendar's pen) is the inverted
          solid while in hand; the clock draws its own five through the bar's one path renderer.
        </p>
      </Specimen>

      <Specimen title="Me menu" source="account/MeMenu.tsx · DESIGN.md §8" bleed>
        <div className="vf-ds-me-stage">
          <div className="vf-ds-me-controls">
            <SegmentedControl
              options={ME_STATES}
              value={meState}
              onChange={setMeState}
              label="Account state"
            />
          </div>
          <div className="vf-ds-demo-me">
            <MeMenuView
              me={meState === "One user · offline" ? FIXTURE_ME_OFFLINE : FIXTURE_ME}
              others={
                meState === "One user · offline"
                  ? []
                  : meState === "Waiting"
                    ? FIXTURE_OTHERS_WAITING
                    : FIXTURE_OTHERS
              }
              open={meSpecimenOpen}
              onOpenChange={setMeSpecimenOpen}
              onOpenSettings={() => undefined}
              onOpenPlugins={() => undefined}
              // MK-4b (C3): the count reaches the plate through the view's prop alone
              pluginUpdates={meState === "Plugin updates" ? 2 : null}
              onOpenAccount={() => undefined}
              onLink={() => undefined}
              onSwitch={() => undefined}
              onNewUser={() => undefined}
              theme={playgroundTheme}
              onThemeChange={chooseTheme}
            />
          </div>
        </div>
        <p className="vf-ds-stage-caption">
          Your face, where the Settings gear was. The menu grows above it on the island curve, and
          your face never moves — click it again to fold the menu back. Plugins… stands directly
          above Settings…; once a read found updates it ends in words, “2 updates” in Plugin
          updates, in the ink of another user’s “N waiting”, and nothing reaches your face.
        </p>
      </Specimen>

      <Specimen
        title="Me menu — the update: the dot and the always-row"
        source="account/MeMenu.tsx · panels/update-words.ts · DESIGN.md §8"
        bleed
      >
        <div className="vf-ds-update-faces">
          {UPDATE_FACE_STATES.map((state) => (
            <UpdateFacePlate key={state} state={state} />
          ))}
        </div>
        <div className="vf-ds-update-controls">
          <SegmentedControl
            options={UPDATE_GROUP_OPTIONS}
            value={updateGroup}
            onChange={chooseUpdateGroup}
            label="Update row group"
          />
          <SegmentedControl
            options={updateStates}
            value={updateState}
            onChange={setUpdateState}
            label="Update row state"
            size="small"
          />
        </div>
        <UpdateMenuPlate
          key={`${updateState}-${dark ? "dark" : "light"}`}
          state={updateState}
          dark={dark}
        />
        <p className="vf-ds-stage-caption">
          AU-2: the menu always carries one row about the app, nearest your face — it checks,
          downloads and restarts in place, and a restart that ends sessions grows the panel to 320
          into main's own question, Cancel first. While an install waits on you, a cyan dot sits
          beside your face: it pops in once, never pulses, and gives way to a waiting count.
        </p>
      </Specimen>

      <Specimen title="The vault's pause screen" source="boot/AwayFace.tsx · DESIGN.md §8" bleed>
        <AwayPreview />
        <p className="vf-ds-stage-caption">
          When a person's vault cannot be opened at a start, the splash says which cause and offers
          the acts that fit it. Each cause here is main's own state through the product's words.
        </p>
      </Specimen>

      <Specimen title="The switch" source="boot/SwitchScene.tsx · DESIGN.md §8" bleed>
        <SwitchPreview />
        <p className="vf-ds-stage-caption">
          Open your face and choose another user. The field defocuses as the splash rises wearing
          their face; the window reloads under that exact frame; then the new field comes into focus
          as the face flies home to the corner. "Refused" plays it back.
        </p>
      </Specimen>
    </Section>
  );
}
