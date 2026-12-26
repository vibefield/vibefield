# UI system architecture

`DESIGN.md` remains the visual authority. This document defines where that direction lives in
code and how the design catalog stays identical to the product.

## The four layers

1. **Tokens — `packages/design-kit/src/tokens.css`**
   Owns palette, semantic text and chrome colors, radii, materials, shadows, and motion curves.
   Component styles consume tokens; they do not introduce a parallel palette or eyeballed shadow.
   *The mat in CSS (DK-16 — DESIGN.md §2.1's erratum):* where nothing draws the desk yet — the splash
   and the floor it shares, the loading veil, a field's tile before its still, the terminal
   preview's miniature — the kit's tokens stand the cutting mat in: `--vf-mat-ground` (its sage as
   the theme lights it), `--vf-mat-lattice` with `--vf-mat-lattice-size` (its lines in the lit cream,
   `--vf-mat-line`, at the line law's presences — a smaller composition scales the sizes, never the
   presences) and `--vf-mat-ink` for the words on it. The CSS-fallback dots (`--vf-canvas-dot`, and
   widgetlab's `--canvas-dot` alias) left the tokens at DK-17: where nothing can draw the mat — the
   unavailable card — and for what is not a board — the kit's placeholder face — the ground is the
   plain one, `--vf-canvas-bg`; `wearing-the-mat.test.tsx` holds all of it.
2. **Primitives — `packages/design-kit/src/primitives.tsx` and `primitives.css`**
   Owns reusable control and state anatomy: buttons, icon buttons, fields, switches, segmented
   controls, pills, empty/unavailable states, notices, placeholders, and status dots.
   *The segmented control, extended (R19, DK-13 — a kit change):* it draws its THUMB as its own
   element under the chosen segment — placed from that segment's measured box at once, then sliding
   300 ms on the island curve across widths (standing still under reduced motion) — so the chosen
   segment is only its label over it; until the thumb can be measured the segment wears the look
   itself. An option is a string (its id and its label, as before) or `{ id, label, title? }`, so an
   id need not be what it shows (the pegboard's All is `""`). ← → Home End choose — from the segment
   the focus is on, the focus moving with the choice, the keys claimed so the desk's keymap never
   hears them — and the chosen segment is the group's one stop of Tab. Every segmented control in
   the app gained the thumb and the keys at once (Settings, the Me menu's Theme, Setup's face); the
   Me menu leaves Theme's arrows and Home End to the control. A composition may CUT the kit's
   anatomy (the pegboard's filters, cut for the wood, `field/desk/pegboard/pegboard.css`) but never
   grows a thumb of its own — `ui-system-boundaries.test.ts` holds it. *Since BD-2 (2026-12-05)* the
   pegboard's cut carves the track away and keeps the thumb as a 2 px brass bar under the chosen word,
   and a `value` of null chooses none: no segment pressed, no thumb, the first segment the stop of Tab
   (the filters while the board's search stands; `segmented-control.test.tsx`).
   *The unavailable state, extended (R18, built at DK-3, recorded and held at DK-16 — a kit change):*
   beside its compact and in-place shapes it has a CARD — `card`, the 380-wide variant a whole view
   shows when it cannot draw (the desk in the Canvas stage, DESIGN.md §8 "When the desk can't draw"):
   the strong hairline dashed, corners 22, padded 26 26 22, what happened at 14/600 in primary ink and
   what to do at 12.5/400 in tertiary — and two slots: `action`, ONE act under the words (the primary
   `UiButton`, inverted, 36 tall, padded 0 18, corners 18, 13/500 — the desk's Reload, a remount),
   absent where it could not help; and `detail`, LAST and small (11 mono, faint, 12 below), the
   renderer's own message verbatim. The composition lays the ground (the plain canvas ground,
   `field/desk/desk.css`) and chooses the words (`desk-words.ts`); the anatomy and
   its numbers are the kit's — `unavailable-card.test.tsx` holds them.
3. **Product compositions — colocated component and CSS files**
   A domain component owns its structure and its namespaced stylesheet. Runtime-heavy components
   split into a controller and a controller-free view/frame, so state adapters can mount the exact
   shipping composition without reproducing it.
4. **Catalog harnesses — `packages/field-app/src/design-system`**
   Owns only page layout, specimen staging, explanatory copy, and deterministic fixture data. It
   may size or clip a production component, but must not redefine that component's selectors.

The app stylesheet is a manifest. Global canvas/layout rules live under `field-app/src/styles`,
settings composition under `panels`, Godview under `godview`, and component styles beside their
components. Plugin content styles remain inside their plugin packages.

## Catalog fidelity

Fieldmarks / After Hours and Face Club retired under housekeeping Q19 C (2026-10-28); their
catalog sections, reports, design-kit exports, generated artwork and generators were removed
2026-10-29. Their sheets and SVG archives remain in `draft/archive/retired/design-fieldmarks/`
on `dev-local`. The catalog's account specimens mount §2.8's shipping `UserFaceView`, and its
glyph specimens mount §13's `FieldGlyph`.

The catalog currently mounts these shipping views directly:

- Artifact Hub and all empty/loading/populated/unavailable states — at the width the pill's sheet
  gives its Artifacts shelf since HN-8, a container its own tile form answers (PL-D3); the
  side panel's contents, which the right edge's drawer held from One Frame FR-4 until then
- *added 2026-11-05 (MA-4a; the lead's C18):* From your agents, the shelf's second group (DESIGN.md
  §8 "Artifacts — the Artifacts shelf's contents", as amended; MA-D13 (a): on screen the shelf is
  Apps, and "artifact" stays the code's word) — the shipping `MadeApps` on its own fixture adapter,
  `frame/apps/design-system.tsx` (beside the shipping groups, Live's adapter with it since FL-2),
  in the Hub's 504 stage: populated with its days and a desktop asleep, the fallback
  squircles before a preview (§2.9's one exception), a library still reading, the apps a desktop
  cannot write out yet with Open in ‹host› (until MA-3f, MA-4's witness; *2026-11-07:*
  it said rosetta 0.1.3), and empty. Only the
  client's answers, the clock and the image transport are replaced (the catalog has no tailnet, so
  its stills are its own); its fieldd acts (open, keep, hide, Versions' read) never settle, and its
  "Open in ‹host›" is the shipping link, to the fixture's hosted address. The catalog's CSS may not
  own a `.vf-apps-*` rule (`ui-system-boundaries.test.ts`)
- *added 2026-12-03 (track AP, A3):* the group above became the Apps shelf's ISLANDS — Favorites,
  Recent, each project and No project, pages as cards with the maker's seal and apps as icons — on
  the same adapter, which now also hands the shelf fixture apps through its port (the door that
  publishes apps is another slice's). Its states are many (past the two-row fold, two makers, two
  shared), few, none, night, reading, unbuilt and unconnected, at the sheet's 512 on its grouped
  ground; the Hub's plate stands on Live's own island (`ShelfLiveIsland`, the shipping one). The
  catalog's CSS may not own a `.vf-shelf-*` rule either, and the head's plates and the live head
  stand the package circle at the head's left, where A3 put Apps' one door
- *added 2026-12-03 (track AP, A6):* a session's stack — the shipping `SessionStackView` over fixture
  piles read by the shipping `stackThings` (`frame/apps/design-system.tsx`): one page, three things,
  many past the count, and many fanned, each at a pane's bottom-left corner on the terminal ground
  the deck projects from its theme. A press opens nothing on a plate
- Godview stage, monitor registry, tuning panel, unavailable terminal deck, and the complete
  swarm-circle state matrix — and, since GV-D1 (2026-10-11), Godview's head: the shipping
  `GodviewHeadView`, which the shipping monitor mounts, so every Godview specimen wears it and no
  catalog module names it. The stage specimen stages the catalog's own button for the System
  control panel, which the product reaches from the palette
- *added 2026-11-06 (UM-3):* Godview's profiles column (DESIGN.md §8 "Godview's profiles column").
  Every stage wears it, since the shipping monitor mounts it, and the profile tabs' fixture door
  serves it usage: the Agent Profiles fixture's rows, moved to the stage's clock. So the profile
  filter's specimen shows the lens on Work, reading. Its plates (`ProfilesColumnPreview.tsx`) are
  the shipping `ProfilesColumnView`, its circles read by the controller's own `columnCircles`, over
  the Agent Profiles fixtures at their own clock, each state a Godview root of its own in the
  page's theme:
  - one profile and three, each typical, near the limit and at its first read
  - a popover pinned by the lens
  - the add's card, and the limit moment in its place (AO-6b's plate, off the claims strip)
  - usage unavailable, and no profiles door
  - a first read held still (Godview's animations off, as under Reduce Motion)
  - *added 2026-11-17 (item 495):* a plan's tier on a made-up profile, Studio: badges as
    given, the empty dashed capsule beside a labelled plan of its family, and nothing where
    the agent says there is none (DESIGN.md §8 "A plan's tier"). Settings → Agent Profiles
    shows the same profile as its **plan tiers** state; both mount the shipping views over
    fixture data alone

  Only what the controller keeps (what is open, pinned or pointed at) is stood in. The catalog's
  CSS may not own a `.vf-profiles-*` or `.vf-bands-*` rule (`ui-system-boundaries.test.ts`)
- *added 2026-12-22 (PF-23, PF-24):* the pane header and its three cards (DESIGN.md §2.7, and §8 "The
  pane header's cards"). `PaneHeaderPreview.tsx` mounts the shipping `HeaderButtons` in the shipping
  `PaneFrame`, and the shipping `HeaderCards` over them. What fieldd would answer is made up in
  `pane-header-fixtures.ts`, goes through the contracts' own parse, and adds up:
  - a deck of the four agents to press; a model or a level picked there stands in italics until the
    agent's row says it, a moment later, and a double-click on an instruction file or a skill opens it
    in History's viewer, with words from `pane-header-files.ts`. No plate holds that viewer open: it
    takes the whole page's keyboard
  - each card once for each agent
  - the states seen seldom: a model asked for in the middle of a turn, and one refused; Max with
    Ultracode, Ultra, and Persistent; models that can't be read; a server that can't connect, a source's
    own skills, parts counted and not named, and no parts at all; History out of reach, a session it
    hasn't read, a price known in part, and none
  - the header as its pane narrows (400, 340, 300, 215), a run that can't be switched, and an agent of
    another desktop, which keeps the frame's own header

  Every deck but the first is `inert`, and the card it shows is held open: a card takes the keyboard
  as it opens and goes at a press outside it. The catalog's CSS may not name a `.vf-header-*`,
  `.vf-context-*`, `.vf-spend-*` or `.vf-effort-*` class (`ui-system-boundaries.test.ts`)
- the command palette (re-cut by One Frame FR-3: the frame's acts and the plugins' commands, each
  key at its row's end), settings dialog and loading veil (the side-panel frame retired into the
  right edge's drawer at FR-4, and the drawer into the pill's Artifacts shelf at HN-8)
- shared controls/states and every onboarding pane, alternate entry, and completion failure, each
  on the shipping glass over the shipping field at its still (FG-6, 2026-10-31): the frame's field
  is told the page a window that can't run the field is (`?field=still`), so no frame opens WebGPU
- the account's face (UA-7): the Me menu open, closed, waiting and offline, the Settings head,
  both face frames at every size, and the face picker
- a spark's face (SP-1a, DESIGN.md §2.10): the shipping `SparkFace` in Foundations beside the
  account's face — the nineteen statuses at Chat's row size, both forms on the sizes §2.10's
  surfaces wear, a live `SparkStage`, and the flat star through the face's one adapter
  (`SparkFaceRenderer`), all on fixed seeds (`spark-fixtures.ts`)
- *added 2026-12-26 (SA-2):* a spark's star that takes a press (DESIGN.md §2.10): the shipping
  `SparkStarButton`, with no plate of its own. It stands on the plates of what holds one: the sparks'
  row (below), a pane's header (`PaneHeaderPreview`), the note over Chat's cell (`ViewFramePreview`)
  and what is at work on the desk (`AtWorkPreview`). In the row a press opens the plate's own chat;
  elsewhere it leads nowhere. The catalog's CSS may not own a `.vf-spark-star*` rule
  (`ui-system-boundaries.test.ts`)
- *added 2026-12-26 (SA-7):* a spark's chat over any view (DESIGN.md §8), in a specimen of its own
  (`SmallChatPreview`): the shipping `SmallChatView`, its thread the shipping
  `ThreadConversationMount` and its message field the shipping `ChatComposerView`, over what Chat's
  plates and the crew card's already stand on, in the shipping glass (`SmallChatShell`) at the right
  end of a window: one that leaves it its 640, and the smallest there is. At rest, just made, waiting
  on you, a crew's card and a crew's line, Pin pressed with five pinned, @'s list, asleep, and a
  conversation that can't be read, by the page's light and by the Moon's. Never its controller
  (`SmallChat`), nor the store that says which chat stands. The catalog's CSS may not own a
  `.vf-small-chat*` rule (`ui-system-boundaries.test.ts`)
- the view frame (One Frame FR-1): the views track in every state the design's plates show — at
  rest, ⌘ held, Godview, History, importing, Chat, a spark that needs you (the cell's dot and its
  note), a thread unread (the cell's cyan dot, SP-1d), Windows' keys — and the cover rising,
  swapping and lowering over a field with Godview's stage, History's room and Chat, on fixture state
- Chat (SP-1b, DESIGN.md §8 "Chat's list"): the shipping `ChatPanelView` over the product's own
  reading (`sparkEntriesOf`) of fixture sparks and field rows (`chat-fixtures.ts`) — the list, a
  spark asleep, no sparks yet, opening and unavailable — on a fixed clock and fixed seeds, each
  row wearing the mark the product's own ledger and reading (`ThreadLedger`, `threadMarksOf`)
  latch from what the plates' window read with the shown thread on screen (a need's orange dot,
  and since SP-1d a thread unread in cyan, and a need that has ended still orange, "needed you"
  in the row's name); and, since SP-1d (§8 "Chat's thread", "Chat's composer"), the thread:
  - the head's act: the shipping panel's own Jump to, Wake and Pause current turn (TH-2), Wake
    under way (its button waiting, the thread held, so send is busy) and refused in fieldd's words
    in the status's place, and none for a spark whose session never started, each a fixture act
    (`CHAT_ACT`, handed to the panel's `act` as Chat's controller hands it) or a fixture spark with
    no session;
  - the composer: the shipping `ChatComposerView` at the thread's foot, its `AtRowsView` over
    fixture agents, profiles and rows read by the product's own `atRowsOf`, and an agent's menu
    read by the controller's own `agentChipMenuOf` (the New spark sheet's agent menu for the
    chip's one agent) — at rest, typing, @ open on both groups, an agent's model and Effort, and
    the chips an agent, a session and a card make; its blank and armed read by the draft's own
    `draftBlank` and `draftSendable`. Never its controller (`ChatComposer`), which registers the
    hand's place and sends;
  - the composer's quiet and busy states, each the same readings over a fixture that puts it
    there: @ while its profiles are read (`sets` null), when nothing is called what follows the @,
    with nothing to add (This Mac and Work with no sign-in, and none of your sessions on the
    board), when the profiles can't be read (`"failed"`, the New spark sheet's sentence), and when
    the board can't be (its rows `"failed"`: the agents to start stand, and the sessions' group
    says what's running can't be read); an agent just taken, its menu while its picker is read
    and when the read fails; and a send under way, Send's over its draft and a starter's, one fact
    (`CHAT_SENDING`, which holds Wake's too) handed to the panel's `sending` and the composer's
    `busy`, as Chat's controller hands its thread's one act to both;
  - the flow (TH-1, HR-V5, DESIGN.md §8 "Chat's thread"): the shipping thread as Chat's controller
    mounts it (`ThreadConversationMount`, the thread's chunk), handed to the panel under the head on
    every plate that shows a thread. History's service is stood in for by the room's own
    conversation demo (`thread-fixtures.ts`: `createConversationDemo` from
    `@vibefield/rosetta-room/fixtures`, one per plate and spark), read by turns over the chain the
    fixture record's `session` lines name; VibeField's own facts stand in the view's places, both
    the product's own readings of that record (`threadOfRecord`: `threadSpineOf`, `threadFactsOf`;
    `chat-fixtures.ts`: the plate's own record, else the shown spark's, `chatFlowOf`), and the record
    first read or unreadable is the product's own line (`ThreadRecordLine`). Never a copy of its
    markup or CSS — a new spark with its hello as the first row and its three starters, which send
    nothing there and wait while a starter's send runs, a worked thread with "Earlier conversations"
    (pressable on the plate) and every conversation opened with its own line, a long conversation, a
    spark asleep, your says with every receipt, Thinking…, the honest lines (a part that failed its
    check, and a conversation History does not hold), and the conversation reading and unreadable.
    `test/ui-system-boundaries.test.ts` holds every catalog file to the thread `chat/spark-thread.tsx` mounts.
    *Dated 2026-11-30 (HR-V5, the smoke mends' review, finding 11):* two plates draw Not available
    after your bubble with no session held, History's service failed (the first line alone, with
    Try again, which answers nothing there) and restarting (both lines, no Try again). The thread is
    handed the plate's History answer as the window's mount hands its fold (`CHAT_HISTORY`, the
    fixture adapter's table; every other plate's is serving or not heard), never a copy of the state.
    *Dated 2026-11-27 (HR-V5, the thread reads History; DESIGN.md §8 "The spark's transcript",
    reversed 2026-11-26):* this said the flow was the shipping `ThreadFlowView` over the product's
    own projection (`transcriptItemsOf`) of fixture transcript lines, with a worked thread's tools
    folded and one opened, a long reply in the markdown subset, and three honest lines. Chat stopped
    mounting that flow at the switch (vct-6), and the catalog followed it; the stretch a plate opened
    and the record's markdown reply went with it, since the shared view opens its own and draws
    History's replies.
    *Dated 2026-11-05 (TH-1, the pane leaves Chat; ER-C21):* the thread's plates were the line in
    the pane's place, the pane's place itself (the shipping `SparkPaneView` in the words a window
    with no terminals says, and on three plates its words while it was found, off this desktop's
    floor, and when the floor did not answer; the live `SparkPane` never mounted), and the hello
    standing over it (`threadItemsOf`). They left with the pane; the paragraph is in git
- Chat's needs-you card (CP-3, DESIGN.md §8 "Chat's list", "Chat's thread"): a plate of the shipping
  `ChatPanelView` with a spark asleep while the needs-you queue holds its held send (its word Needs
  your OK, with Wake in its head, and Vela's own run's ask read once, as her row's blocker; since
  TH-1 that ask is a card too), where the product's own `waitingCardOf` stands its card in the
  thread's foot, above the composer; and in a specimen of its own (`NeedsCardPreview`), the shipping `NeedsCardView` over the
  product's own `needsCardOf` of fixture items — a spark's question (1 of 3), a held send, a held
  spawn past the cap, an agent's ask with Show alone, a kind this build does not know, answering,
  refused (its acts live while it waits; quiet, and its ring gone, once another window has answered
  it), answered three ways (done, an act not done, not heard yet) and a narrow thread, by the page's
  light and by the Moon's — and the card live: the product's own controller (`useNeedsCard`) over a
  fixture door that answers after a beat, standing it in the shipping `ThreadItemsView`, where its
  rise, its "You said …", its way out, the next card's rise, the keyboard on its acts and on the
  card, and reduced motion (a control on the plate) are seen. Its sessions are named as the
  thread's @ names them, by the product's own `sessionHandlesOf` on the fixture board and Agent
  Profiles (`chatHandlesOf`): Kiwi's held send and the specimen's say vibe-field, a plate of its
  own holds a held send to the second session in a folder of that name (vibe-field·2), and the
  agent's ask, from a run @ does not offer, says fieldd's name. Its acts answer nothing outside the
  plate
- Chat's crew card (SP-1e2, DESIGN.md §8 "Chat's crew card"): in a specimen of its own
  (`CrewCardPreview`), the shipping `CrewCardView` inside the shipping thread view (*since
  2026-11-27, HR-V5:* `ThreadConversationMount` over the room's demo, its crew's act line one of the
  product's facts of Vela's record; it was `ThreadFlowView`), over the
  product's own reading (`crewCardsOf`) of fixture crews, board rows and Agent Profiles, its names
  by the product's own `sessionHandlesOf` (`crew-fixtures.ts`, on `chat-fixtures.ts`'s clock, board
  helpers and Vela), never a copy of its markup or CSS (*corrected 2026-11-05, SP-1e2's renderer
  half, at the build: this said `crewCardOf` and `chat-fixtures.ts`*) —
  starting, "1 of 4 done" with a member's ask held at the foot, "All done", a member ended and the
  others renumbered, after a reload, its crews unreadable (the bound), the board unreadable, Vela
  asleep with its line, and two crews in one thread at their times; *added 2026-11-05 (SP-1e2's
  renderer half, SR-Q11):* "1 of 4 done · 1 ended", "All ended", members that differ, a shared model
  that names no effort, neither door readable, a narrow thread, and the plates by the Moon's light;
  *added 2026-11-20 (SP-1e4, DESIGN.md §8 "The crew's acts"):* its rows "Pausing current turn…",
  "Paused", "Still running" and "Stopping agent…" beside one at work, with Pause all and Stop all at
  its foot
  — and the card live, a fixture
  door stepping a crew from starting to "All done", as the needs-you card's live plate does. Its
  rows and its foot open nothing outside the plate
- *added 2026-12-24 (SA-14):* a spark's profile (DESIGN.md §8 "Chat's thread", "Its profile"), in a
  specimen of its own (`SparkProfilePreview`): the shipping `SparkName`, live, in a box that stands
  in for a head's words, and the shipping `SparkProfileCard`, still, over the product's own reading
  (`sparkEntriesOf`) of Chat's fixture Vela and her own run's row: awake with its session's model,
  asleep, and an agent the catalog doesn't know, by the page's light and by the Moon's
- the line (One Frame FR-2; shortened by Cards in Hand, HN-2): `ComposerLineView` in every state the
  Cards in Hand page's line plates draw — at rest, the snapshot under the pointer, in flight and
  waiting with no capture door, Objects out, Godview's New terminal, History's New terminal in the
  project the room shows (HN-7), Windows' keys — and the live line on its real controller
  (`Composer`) over the frame's field, with fixture doors for what Godview lends it and the
  capture. @'s `AtMenuView` and the draft's plates left with the draft (LN-D3); @ came back in
  Chat's composer at SP-1d, as `AtRowsView` (above), never on the line
- the hand (Cards in Hand, HN-1): the shipping `CardsView` and `CardFace` over fixture cards
  (`CardsPreview`) — the six faces in both lights, the fan at rest, a card reached with its chip on
  its top right corner (CS-D7 B), the same card reached while Chat shows (SP-1d: the product's
  `CHAT_REACH`, its tip risen to the panel's foot), the hand raised with a card in the keyboard's
  focus, a card picked up over its scrim, and a card from another app still waiting (*amended
  2026-11-14, item 402: this said "a card reached with its ×", HN's 18-round × inside the corner,
  which the chip replaced*; *amended 2026-11-14, item 405: the faces are round 5's, DESIGN.md §8 "A
  card" — the type's glyph, then the name; the window; the faces along the foot — HN-D1's corner
  indexes retired, and the card picked up says what it is in its bar, before where it came from*)
- the head (One Frame FR-3; its package and the pill's sheet on two shelves since HN-8, PL-D1 and
  PL-D2): `HeadView` in every state the page's head plates draw — the field's name at its top, the
  package after the chevron's rule and, in a plate of its own, its standing dot, the crumbs folded
  in inside a folder, FitPath in a narrow window, renaming in place, the pill's sheet on its Fields
  shelf (the fields explorer, and the sync question in place of its tiles, TS-6) and on its
  Artifacts shelf — holding Live on its fixture adapter (`LiveAppsPreview`) — the same sheet under a
  cover, grown from the package circle, the zoom readout's menu (and Windows' keys), the palette
  under the head — and the live head on its real controller (`Head`) in the playground, over a
  fixture document manager and a fixture canvas door (the path, the zoom); the playground has no
  daemon to ask, so its shelf holds neither group. It replaced the file pill, the
  navigation breadcrumbs and the − % + zoom pill
- the package circle (PL-D2, HN-8): the shipping `PackageCircleView` at its place over each covered
  view's own ground (`PackageCirclePreview`) — over Godview's stage, its Stories keeping one head
  gap from it; over History's band with a source unavailable, its dot on; and in the terminals'
  title bar while they are maximized, folded there as search is — its dot's words the head's own
  (`artifactsDotWords`). The sheet it grows is the pill's, drawn by the head's plates
- *added 2026-12-26 (SA-6, SA-7):* the sparks' row: the shipping `SparksRowView` at its place over each
  ground it stands on (`SparksRowPreview`): over the desk with the label under a star; over Godview
  with a spark that isn't pinned at its left end, its chat open; and in the terminals' title bar while
  they fill the window, before the hairline, a chat open under it. A press opens a star's chat in the
  shipping glass, on that spark's conversation (`SmallChatPreview`); another star's takes its place,
  and a second press folds it. The row and its chats are read from one list, Chat's own plate's, so a
  spark has one name, one star and one status wherever the two stand together. The catalog's CSS may
  not own a `.vf-sparks*` rule
- the corner (One Frame FR-4): `MeMenuView` open above the line over fixture account and theme
  state, a plate per Theme it holds — Light, Dark, and Auto following the page's own theme — and
  Settings → Appearance (`AppearanceSectionView`) in the shipping dialog, the same setting; the
  Settings specimen's old Appearance replica is gone
- *the edges' plates retired with the edges at HN-8 (PL-D1…PL-D3, 2026-10-30):* the shipping tray
  view on the right edge — the notch whole on Canvas, the sliver over Godview, the notch a sliver
  grew into over History, and the drawer holding the Hub — and its fixture adapter are gone, as the
  clipboard's left notch and drawer went into the hand at HN-1. Artifacts' doors are the head's
  (the pill's package and the covered views' circle), and the Hub's states are the first row above
- search, the frame's Peek (GV-D8, 2026-10-08): the shipping controller (`Peek`) over a fixture
  port answering from the room package's demo (`peek-fixtures.ts`) — the frame's button at rest
  over History before anything is read, and the popup holding words over the shipping History view
  drawn from the same demo, so a pick lands that room on the line; the plate is the window, the
  scrim and the popup drawn in it and the view receding by the product's own rule. The search
  interim's plate (the room's own sheet) retired with it. In Godview (P2; SE-D1, 2026-11-06) the
  same controller opens over Live now's fixture door (`peek-live-fixtures.ts`: this Mac's runs
  under This Mac and Work, a peer's on studio, every count) as each plate's opening says — Live
  now, this Mac not connected (TS-4's ghost row), filtered (the field's tokens and the button's,
  one state: SE-D2), a typed name's offer, + Filter's menu open, and Everything under Work
  (UM-D28) — never a copy of the Peek's markup
- History, Settings → History and Settings → Sparks (*added 2026-11-28, track HR, HR-V3 and HR-V4;
  DESIGN.md §8 "History's room", "Settings → History", "Settings → Sparks"*): History's plates
  (`HistoryPreview.tsx`, `sections/HistorySection.tsx`, over `history-fixtures.ts`) mount the
  shipping room, and with no gate (HR-D9) the plate before its past is `before`, a live index that
  lists no session (the card on the glass, its rows the agents not brought in); `offer` stands the
  offer row naming the agents waiting; `update` stands the update row once at the room's head with
  both its acts. An older daemon that still waits for consent is a fixture state (`consent`) no
  plate draws, kept for the tests that hold the room to it. The Peek's closed plate and the package
  circle's History ground take `before`. Settings → History is the shipping dialog over a fixture
  `index.bulks` (`account-fixtures.ts`, `FIXTURE_HISTORY_BULKS`, `historyBulksFixture(state)`): kept;
  a kind being cleared (its Clear… gone, the question held under its row, the pill at Clearing…);
  no spark conversation kept; one spark; unavailable. Settings → Sparks
  (`SparksSettingsPreview.tsx`) is the shipping `SparksSettingsView` over the shipping
  `sparksPageOf` of a fixture `compose.sparks.history`: kept, unfolded, measuring, asked, clearing,
  refused (a spark that would not stop), nothing kept, deleted only, unread; the dialog's Sparks
  page and a specimen of its own. A profile's delete (`ProfilesSettingsPreview.tsx`) is handed what
  History holds of the profile (`profileHistoryOf`), so Delete…'s question asks with its ticked box
  and its figures. `test/ui-system-boundaries.test.ts` names the three History plates, holds both
  Settings plates to the shipping views over fixture readings with no page class of their own, and
  lists `panels/settings-ask.css` and `panels/sparks-settings.css` among the semantic-tokens
  sheets. Not drawn, because it is not built: the sidebar's "New" tag the design page draws
  (HR-Q33).
- the vault's sheets (*added 2026-12-19, track VS; DESIGN.md §8 "The vault's sheets"*): Move your vault
  and Export your data at each step (Choose, every reason a drive is refused, Review, Moving, Done and a
  stop; Export, Exporting, Done and a stop), in a specimen of their own in Surfaces
  (`VaultSheetsPreview.tsx`); a stop takes each of main's reasons and causes in turn, so every fixed
  sentence has a plate. Each plate is the shipping view drawn into its plate, still (no keys, no
  presses), its face read by the shipping `moveFaceOf` and `exportFaceOf` from main's answers as the
  contract parses them (`vault-sheets-fixtures.ts`). `test/ui-system-boundaries.test.ts` holds the
  plates to the shipping views and readings with no sheet class of their own, and lists
  `panels/vault-sheets/vault-sheets.css` among the semantic-tokens sheets.
- the Plugins popup (MK-D2, ruled 2026-11-11; DESIGN.md §8 "Plugins — the frame's second popup";
  mounted at MK-4a, `PluginsPreview`), held to the Peek's rule: the shipping controller
  (`frame/plugins/Plugins.tsx`) over a fixture port and fixture snapshots (`plugins-fixtures.ts`),
  its scrim and popup drawn in a plate the size of the default window, a plate per state — Discover
  with no plugin list ("Nothing to discover yet"), reading, offline, a list it couldn't use, a
  list held, and fieldd not answering; Installed; a plugin's page, read only, for a Built in plugin
  and for a community one the list names; Updates carrying its count; a plugin's switches (one
  taken back, one it can't have; a Development plugin turned off; fieldd not answering); its
  settings (one of each kind; a Development plugin turned off; all on this desktop; one VibeField
  couldn't load); Discover holding a list of one featured set, and its shelf (the featured set,
  then VibeField's, one needing a newer VibeField); a set this desktop doesn't have, its page read
  from the list; Install pressed, the install card, Installing, and an install that didn't happen,
  with Try again (O2-C); Updates' rows (one asks first, one needs a newer VibeField) and the update
  card under its row (UC-C); Discover's community tile off, turning community plugins on with its
  statement, and a community plugin held while community plugins are off, with its page (O3-C,
  O3-D); and a narrow window, the popup clamped to it and a plugin's page in one column (MK-6), as
  `sections/PluginsSection.tsx` holds them — never a copy of its markup or
  CSS, and no catalog CSS owning a rule of the popup's. Owed: a plate of the statement at a
  desktop's first community install (O3-D e), Remove…'s question (O2-C's follow-up), and
  Discover's categories row (item 433, 2026-11-17): the catalog mounts no desk, so no board names
  a category there, and a plate waits on the board's names handed in (C25/Q3's K9).
  *Corrected 2026-11-14 (MK's records): this said "not mounted yet — owed with the popup (MK-4
  builds it, MK-6 its plates)" and named Discover's empty plate "No plugin registry yet". MK-4a
  mounted it with its plates (DESIGN.md §8's own correction, MK-4a's Q7), and Discover's words are
  "Nothing to discover yet" since MK-O5 (James's pick, 2026-11-11 22:34:14Z).*
  *Added 2026-11-28 (BP mend 3; BP-S6 and BP mend 2 built them):* the BP plates. The Browser's page with its two
  host-served rows (this Mac's browser profiles, Clear all browsing data) mounts the shipping page over
  `plugins-fixtures.ts`'s fixture main (`BROWSER_SETTINGS_ROWS`, `PLUGINS_FIXTURE_BROWSER_SNAPSHOT`), as
  `sections/PluginsSection.tsx` holds them. The badge's list (`PaneProfileMenuPreview.tsx`, in
  `sections/ChromeSection.tsx`) mounts the shipping `PaneProfileMenu` over a fixture `BROWSER_PROFILES` door and a list
  that stands open, binding none of the window's closers and taking no focus. And the selection bar's Browser profile
  cell rides `SelectionBarPreview.tsx`'s pane fixture through the product's model. None is a copy of its markup or CSS
  (`ui-system-boundaries.test.ts` holds both).
- the desk's selection bar (DK-11; redrawn 2026-12-16, OM-D4 … OM-D9): `SelectionBarView` over fixture selections, a plate per
  state — the clock (its dials in a track, its seconds hand lit), the note and its pens, a print, two with Clean up, taped with its
  lift in Duplicate's place, a missing face ("Clock · plugin off"), an act with no glyph and a name the set lacks, the browser pane;
  and its small menu: More up, down near the top, with what the pane's track leaves out, with Custom size's fields open, scrolling
  where it fits neither way, and a choice's — its cells and rows read by the product's own model (`barCells`, `menuGroups`,
  `choiceGroups`); and the status line's notices — a missing face's word, and its place under the tools in hand
- the tools in hand (DK-12): the same `SelectionBarView` in its hand's role (`HandPlate`) under the
  head at y 64, over the specimens' fixture hands — the notebook (‹ › · its four pens as dots in
  the product's inks · undo, "Page 1"), the whiteboard (four markers · the eraser · its tips · wipe · undo · redo), the
  calendar (‹ › · today · the pen, "September"), the example clock (its dials, its two switches, its
  time) and the browser pane (its devices, and the hand's own More) — the held object's stand-in in the reading fit's band (116 under
  the top, 100 over the foot); its cells read by the product's own model (`handCells`, `handMenu`)
- the pegboard's chrome (DK-13; redrawn at BD-2…BD-6, 2026-12-05): `PegboardView` over a fixture
  tray — a plain board in the wood's colour standing in where the desk draws its own drawer behind
  the line, edge to edge — a plate per state: out (All, the field at rest), a category chosen, the
  filters past the band's room (the end where more lies fading), rising at 80 % of the slide (fading
  in), a specimen in the keyboard's focus (ringed, its name chip under the ring), a word typed (the
  matches laid, the best ringed and named, no filter chosen), an empty search (its sentence and
  offer on the empty face) and a plate by night (a `.dark` plate, whatever the page's theme); the
  band, the empty words and the chip placed by the product's own model (`placeBand`, `placeEmpty`,
  `chipUnderFit`, `filterOptions`), the stand-ins searched by its own match (`searchBoard`); and
  the line's create in hand, faint, "Put it down first"
- Make a card (CS-D11 A; it was Copy, HN-3, which replaced Send to…, DK-14): the selection bar's
  Make a card on the shipping `SelectionBarView` (its plates read the product's model), and the
  cards it deals — a note's words as a text card, two objects as a picture card — on the shipping
  `CardFace`. Send to…'s plates (the chip in the draft, `ChipFlierView`, `SendFlightPlate`) left with
  the line's draft (*amended 2026-11-14, item 400: this said "Copy (HN-3; it replaced Send to…,
  DK-14): the selection bar's Copy"; the act, its ⌘C and its plates are the same*)
- the peers on the mat (DK-16): `PeersLayerView` and `PeerCursorView` over fixture peers on a stand-in
  for the lit mat (`--vf-mat-ground`, where the desk draws its own) — a peer, and two with one at the
  mat's edge — each arrow placed by the product's own model through a fixture camera (`arrowBoxAt`)
  and each chip's words its face, then its name (`peerLabel`); in the product the same views are
  placed by a reflector, never re-rendered per frame (`PeersPlate`)
- when the desk can't draw (DK-3, DK-4, DK-16): the shipping `DeskUnavailableView` in the Status
  section, a plate per shape — the lost device and any other refusal (each with its Reload), no
  WebGPU and no adapter (no Reload: a reload cannot help), and a board from before the desk — the
  kit's card (the primitives layer, above) on the plain ground, in the product's own words
  (`desk-words.ts`); and the status line's notices (`StatusLineView`): a missing face's word said
  once, its place under the tools in hand, and a degraded desk holding ICE's message and its Reload
- an agent's notify (CP-3, DESIGN.md §8 "The status line" and §9): among the status line's notices
  in the Status section, the shipping `StatusLineView` with a notify longer than the line, on one
  line cut at its width, said through the window's own notice (`needsNoticeStatus`) over a fixture
  notice
- the desk itself (`DeskPreview`, DK-3; named so at DK-17): the field's own layer (`fieldDeskLayer`)
  on a disposable engine with an empty board, under the canvas-ground workbench, the field chrome's
  playground and the view frame — and where a page has no WebGPU, the specimen says so

*Checked against the catalog as it stands, 2026-10-08 (DK-19, the desk landing):* every desk plate
named above is mounted by the catalog's sections; the Status section's desk plates were missing
from this list and are added above.

The pre-desk plates retired with their subjects at DK-17 (the migration's retire table, §6): the
"Living cards" plate (the DOM card's content surfaces and its resting, selected, lifted, accept and
reject projection — `CardShell` and its overlap knobs are gone), the terminal mirror's fixture (the
mirror surface is gone; the deck owns terminals), and the workbench's World grid, Magnet grid and
Overlap feedback controls (the 0.11 ground and the DOM card's glow and rim) — the workbench tunes the
plain ground alone, the appearance document's v4.

Runtime-free adapters replace only data or controllers. For example, Artifact Hub receives a
fixture product client and the head receives a fixture document manager and canvas door; their
DOM, interaction state, accessibility, and CSS are production code. Engine-rendered desk content
(object-kind faces) is represented by deterministic fixtures, while its stable visual identities come
from shared content tokens and the plugin-owned stylesheets. *(Corrected 2026-10-28, the housekeeping
pass: this said "widget content" and "card fixtures"; the widgets and cards retired at DK-17.)*

Godview mounts the shipping SDK views through `MonitorViewHost`, one at a time. `GodviewPreview`
mounts the product `GodviewMonitor` with `godview-model-fixture.ts` supplying the model board; it
replaces the data source, never the view or host markup. `SwarmBodiesPreview` mounts the same
`swarmMonitorView` over SDK fixtures to show the state matrix. The view owns its physics worker,
canvas, accessibility and lifecycle; field-app no longer supplies a physics context or circle CSS.
Each Godview window and catalog stage keeps its own Swarm layout in memory. On return, surviving
bubbles resume at their last drawn positions and new agents animate in. Closing the stage releases
the worker and renderer. While Swarm is visible, the GPU positions cached bitmap labels relative
to their bubbles. New label text and decoded icons update the affected atlas region.
Each view's sheet is scoped to `.mv-<id>` and reads only its own custom properties and the finite
SDK `MONITOR_SKIN` (DESIGN §8). Host CSS names no view class. The head reads marks and focus keys
from manifests (`godview/GodviewHeadView.tsx`, its sheet beside it; DESIGN §8 "Godview's head —
Stories"). Every host chrome piece has its own `ChromeBoundary` — the head, the profiles column
(`Profiles`; `Usage`, puppeteer-views' column, until UM-3, 2026-11-06), the profile notice and the
claims in `GodviewMonitor`; System control and the deck in `GodviewOverlay`;
the deck's edge in `GodviewStage`; each pane's frame, the frames and the launchers in `GodviewDeck` —
so a throw names that piece unavailable where it stood without unmounting the monitor or its view,
and each is tried again only for a fact it reads (its `retryKey`), at most once per window: 1 s,
doubling to 30 s while it keeps failing. The head and the
profile notice have no `retryKey`, as they read only the window's own state: they are not tried
again until the monitor remounts (M192). The `godview-monitor`,
`godview-overlay-boundaries` and `godview-deck-frames` tests hold each piece, on a held clock
(`chrome-clock-fixture.ts`). *(Made true 2026-10-07, MV-8b: the deck, System control and the
claims had no boundary before. The window: 2026-10-08, the package's boundary since M179.
Corrected 2026-10-11, GV-D1: this paragraph said "the bar" where it says the head — the views
package's instrument bar left VibeField for the head that day — and still listed Find, whose
sheet left at P2, 2026-10-09. System control's toggle went with the bar to the palette, through
`frame/system-control-door.ts`; its panel and its boundary are where they were.)*
Agent/profile glyphs and shared mark data come from the SDK's `/react` and `/toolkit`.

When a staged view or content token lives in another workspace package, the catalog composes it
through that package's `./design-system` export — a fixture-adapter door beside the shipping code
(`@vibefield/plugin-browser/design-system` was the template until FL-2 moved that panel into field-app,
2026-11-09, and no package exports one today; the widgetlab plugin's content-token door retired with the
plugin at DK-8, and the catalog's weather card carries DESIGN.md §2.2's gradient as its
own content). Catalog code imports another workspace package only through
that door, the design-kit foundation, or `@vibefield/contracts` types; any other internal path is
rejected by the ownership test. A future package that owns a whole viewport — a History or
Assistant plugin, an extracted spine library — ships its specimens behind the same entry, so this
catalog stays the single composition root without ever owning foreign markup. (Added 2026-08-28.)

## Rules for new UI

- Add or change visual constants in `DESIGN.md`, then project them into `tokens.css`.
- Sound has the same rule with a different projection: its constants change in `DESIGN.md` §14 first, then in
  `@vibefield/sound` (`packages/sound/src/score.ts` and the voice's `VOICE`), never in the kit or `tokens.css`, because
  Electron main composes the voice and wall R2 keeps the kit out of main. `packages/sound/test/design-md.test.ts`
  reads §14 and holds every number it states to the package. (Added 2026-11-05, SD-1.)
- Main-process code can't read CSS. A colour Electron needs before the page paints (a window's
  `backgroundColor`) is a named projection of its token: the literal stands beside a comment naming
  the token and DESIGN.md's value, DESIGN.md's token row names the file that projects it, and a test
  holds the two equal. (Added 2026-10-29, FG-D25: `--vf-field-ground` in
  `electron-shell/src/main/windows.ts`, held by `wearing-the-mat.test.tsx`.)
- Reuse a shell primitive before creating domain-specific control anatomy.
- An icon is a `FieldGlyph` from the kit's `/glyphs` leaf (DESIGN.md §13; plugins reach it through
  `@vibefield/plugin-sdk/ui`). An inline `<svg>` that is an icon fails `glyphs.test.tsx`; the
  allowlist is geometry that is not an icon, such as the coin's marks and the catalog's fixture
  stills (the edge tray's notch and drawer were, until HN-8 retired them).
- Put static styling in CSS. Inline styles are reserved for runtime geometry, progress, user data,
  or CSS custom-property projection.
- Give domain selectors a namespace and keep their CSS beside the component. Do not add another
  monolithic app stylesheet.
- For runtime-bound UI, export a controller-free `View`, `Frame`, or `Stage`; keep subscriptions,
  services, and engine operations in the controller.
- Add the real view to the catalog with a deterministic adapter. Never copy its markup or CSS into
  a `vf-ds-*` replica.
- A package that owns product views or shared content tokens ships a `./design-system` entry
  exporting its fixture adapters and tokens; the catalog composes that entry and never reaches
  package internals.
- Show meaningful states, including empty, loading, unavailable, disabled, and failure states.
- Verify light/dark, keyboard focus, reduced motion, and narrow layout before considering a
  component cataloged.
- **Import kit leaves from boot-reachable code, never the barrel.** The kit's GL card once pulled
  three and the 3D world into the splash through one class-name import (the 2026-08-10 incident),
  and its DOM card reached `@vibecook/ice` core (→ loro). DK-17 deleted the kit's card dressing —
  the kit imports no ICE at all now — but the rule stands as the cheap habit that keeps it so:
  boot-reachable code imports the deep entries (`@vibefield/design-kit/primitives`, `/glyphs`)
  and leaves the rest of the kit to lazy chunks. The kit declares `"sideEffects": ["*.css"]` so
  the barrel is survivable — every JS module in it must stay pure for that to hold, and a module
  that needs real import-time side effects belongs outside the kit. `pnpm bundle:assert` (inside
  `pnpm verify`) is the tripwire; it caught this four days late once because it only ran in
  `smoke:canvas` (2026-08-10).

## Working loop

Run `pnpm dev:design` for the canonical single-page catalog inside VibeField Studio. Studio and the
real product share one supervised development host and Vite server, while remaining separate
sandboxed windows with separate preloads and sessions. A second invocation attaches to the active
runner and opens or focuses Studio; it does not start another stack. Studio receives only the
bounded live-appearance preview capability and never receives product preload, user, daemon,
plugin, tray, or diagnostic capabilities. Use `pnpm dev:design:web` when a catalog-only browser HMR
loop with no live-product authority is sufficient.

Appearance proposals coalesce to the latest snapshot on an animation frame, with a timer fallback
when a covered or hidden Studio stops painting. Transport must keep progressing without a repaint;
window background throttling remains enabled. The physical Studio gate publishes while hidden,
then checks replay after the product reloads and restoration when Studio closes.

Use `pnpm --filter @vibefield/field-app test` for DOM and ownership guards, and
`pnpm --filter @vibefield/electron-shell build:design` for an ignored standalone browser-catalog
bundle. That build lands under `.vibefield/studio/catalog-renderer/`; it never replaces the
production renderer output. The normal renderer build has only `index.html` as a document entry
and runs a leakage check that fails if a catalog or Studio document/marker reaches
`dist/renderer`. Desktop packaging then applies its existing exact stage allowlist as a second
boundary.

The ownership test intentionally rejects old catalog-only replicas and production selector
definitions in catalog CSS. That makes fidelity a maintained boundary rather than a one-time
cleanup.

## Test environments

Renderer-side suites run under happy-dom: field-app's and the browser plugin's (vitest's
`happy-dom` environment), and the plugin playground's, which installs its own happy-dom window.
Every one of them loads the repo's shared shim, `@vibefield/test-env` (`tooling/test-env`) —
through `setupFiles` (`@vibefield/test-env/happy-dom/setup`), or, in the playground, on the window
it creates before binding its classes. The reason: happy-dom 20 holds a `MutationObserver`'s
report callback only in a `WeakRef`, so a garbage collection between `observe()` and the mutation
deafens the observer for good — no record, no error. A loaded `pnpm test` collects often enough to
land there (DK-3: godview-monitor's no-GPU row failed four whole runs in six, never alone). The shim
makes `observe()` hold its listener strongly, as a browser does. Its forced-GC witness runs once, in
`tooling/test-env`; each suite carries a one-line wiring row. A new happy-dom suite loads the same
setup file. Drop the shim when happy-dom holds the callback itself.

The package owns every environment shim (DK-7): the Node-26 `localStorage` shim lives beside it
(`@vibefield/test-env/local-storage`, `holdLocalStorage()`), called by field-app's test setup and the
playground's boot. Node 26 defines an own `localStorage` that evaluates to `undefined` without
`--localstorage-file`, so happy-dom's real Storage never lands over it; the shim puts an in-memory
Storage there, deciding from the property's descriptor so it never reads Node's (reading it prints
an ExperimentalWarning). Its witness runs in `tooling/test-env` too.
