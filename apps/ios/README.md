# VibeField iOS

The iPhone/iPad companion. The home screen is the **agent field**: every
session a physical body — the swarm of puppeteer's Godview (RFC 005, design
locked 2026-09-09), drawn on one Metal surface by a transcription of its
WebGPU renderer, ranked by what it is doing. Tapping a body raises its session
card; the card's terminal area is the seam where the Ghosttea Metal surface
draws frames a desktop's terminal CELL rendered — reached since TM-5 by the
routed T1 client, two WebSocket legs to that cell's doors on the tailnet, with a
ticket fieldd minted for this device and this session.

Design record: `draft/thinking-ios-app.md` (v1 shape, physics decision,
aesthetic mapping, Ghosttea/Truffle integration plan, slice plan) and, for the
field's port of the reference, `draft/thinking-ios-swarm.md` (IOS-6, D-i11…D-i17).
The corpus laws that bind this surface: design-00 §3.1 (observe / approve /
attach / artifacts — canvas editing is desktop-only), design-04 §8.6 (one fieldd
connection, whole mesh through it), EL3/EL7 as ever.

## Layout

The app icon is the reviewed `vibefield-icon-collection-v2` family (2026-11-03).
`App/Assets.xcassets/AppIcon.appiconset` contains its default, dark, and grayscale tinted
1024 px RGB exports. Both build configurations already select `AppIcon`. The desktop
packaging icon generator installs and checks these exact files from the shared reviewed
collection; see [icon sources and regeneration](../desktop/packaging/icons/README.md).

| Path | What |
|---|---|
| `VibeField.xcodeproj` | thin composition shell — hand-authored pbxproj (synthetic IDs, the GhostteaApp convention; objectVersion 60 since Xcode touched it); no product code |
| `App/` | `@main`, bundle configuration, assets, and privacy manifest |
| `VibeFieldKit/` | the real code, one SPM package, with source targets separated by owner |
| `VibeFieldKit/Sources/FieldDesign` | the FACE (IOS-8a, DESIGN.md §2.8: `FaceDeck` — the contracts' 48 and the same FNV-1a deal; `StickerRenderer` — the die-cut through Core Image, `CIMorphologyMaximum` as §2.8 prescribes; `UserFaceView` — the sticker and the coin) beside two token sets and one motion table: the **godview** monochrome tokens (`FieldPalette`, `FieldType` — palette light+dark, mono type ramp, grid/scanlines/vignette), scoped to the swarm field and the terminal surface by DESIGN.md §1.1, and the **chrome** tokens (`ChromeType`, `ChromePalette`, `ChromeMaterial`, `ChromeControls`) every other surface wears — SF type, the glass card recipe, the radii and the two pill buttons |
| `VibeFieldKit/Sources/SwarmPhysics` | Matter.js-parity solver — pure Swift, no UI imports, seedable, headless-tested; since IOS-6b it steps on the reference's fixed schedule (`advance(now:)`: 30 Hz behind an accumulator, the 15 Hz floor and the 0.2 air-friction ceiling clamped at every entry, a stall cap, every body's last two solved positions for the renderer's blend) |
| `VibeFieldKit/Sources/FieldAgents` | the agent model — since IOS-6a a SUBSET of puppeteer's monitor mirror, field names kept (usage samples, effort with its intent, the latest reply, the blockers, the clocks) — the status classifier (`idle · working · blocked`, core's word), the body model (`SwarmBodyModel`: the reference's `bubble-model.ts` transcribed — the five drawn states, the copy lines with the folder in the project's colour and the state line in the name's place, the figures, the ring, the burn ladder, the state's light), `SwarmWeight` (one ink at eight weights), the project ledger (`ProjectLedger` + `ProjectTint` — record §02's colours, goldens generated from the TypeScript), `FieldAssembly` (the fold: each row's colour and the open card's pane), and the scripted mock fleet, which burns tokens along the reference lab's four shapes and prices them the way RFC 008 does (claude · codex priced, the rest unavailable). *Corrected 2026-11-02 (PG-3e, the review's [7]/[17]): it listed `UsageLedger` (RFC 008's run-keyed USD display history, since IOS-7a) and `UnreadLedger` among the ledgers the field folds every projection. Both retired with PG-3e: the owner keeps the ledger, and its cost and unread mark ride the row (`AgentCost`, `FieldBubble.unread`).* |
| `VibeFieldKit/Sources/FieldMesh` | the mesh leg (IOS-2): the in-process Truffle/Tailscale runtime, login sheet, peer roster, the mesh chip — plus (IOS-4b) the synced stores and the product-door join. Since IOS-4i the runtime is `FieldTruffleRuntime`, so the node joins the namespace `FieldMeshContract.appID` names — the contracts' `APP_ID`, the one every desktop floor joins — rather than ghosttea's `ghosttea-terminal`, which is what a node's app id decides and nothing downstream can. Since **TM-5** it names NO Ghosttea product: the peer directory and the TSP1 dialer left with the protocol, and `truffle` is a direct package dependency (the same exact `0.7.12` pin it always resolved to) rather than one inherited through `GhostteaTruffle`. The per-host `list-sessions` discovery went with them — a session is named by the fold's `terminal.runtimeSessionId` now, and `terminal.v1.hosts` retired at TM-1. Since **TM-5a** a desktop row also carries `DeviceCapabilities.terminalMesh` from `device.list`, so a card can say a missing attach's reason BEFORE the tap rather than only after the mint refuses |
| `VibeFieldKit/Sources/FieldTerminal` | the terminal leg (IOS-3, re-footed at TM-5): appearance → presentation config, the attachment over the ROUTED T1 client, the frame sink that hands a cell's own TRF1 to the Metal surface (and enforces the frame-identity rule on the way), the Metal surface. The per-host mirror-write key store IOS-3c added was DELETED at TM-3 (2026-09-14) |
| `VibeFieldKit/Sources/FieldRoutedTerminal` | the ROUTED T1 client (TM-4): the phone's half of the terminal pipeline, and the first target that speaks a desktop CELL rather than the mesh. Two `URLSessionWebSocketTask` legs to one cell's `/control` and `/frames` doors over `MeshNode.urlSession(configuration:)`, a `ConnectionHello` carrying the transport grant VERBATIM (the MAC covers what the cell receives, unknown fields included, so a typed re-serialization would break one this device cannot compute), per-session activation on both legs under an id this client mints, receiver-advertised BYTE credits with the spec's seven laws, the `PresentationEnvelope` decoded to a TRF1 payload the renderer's own frame path takes, seed and catch-up transfers, the two-dimensional lease as values (`PresentationReady` ≠ `InputAllowed`), input and the explicit geometry lease. It takes `FieldProduct` for the tolerant-reader vocabulary and names NO Ghosttea product and no design kit — the manifest enforcing TM-D4, because this code is written to move upstream into GhostteaKit as the third routed-client core (petition G27). `TerminalAttachment` has mounted it since **TM-5** — this row said "nothing mounts it yet" until TM-r10 (2026-09-14), and there were TWO rows for this target saying it at different lengths; one row, and the mount is real |
| `VibeFieldKit/Sources/FieldProduct` | the product door's vocabulary: `JSONValue`, the TOLERANT `WireObject` reader (unknown fields named, never fatal), the JSON-RPC codec and transport, `FieldProductClient`, and the wire shapes the field and the terminal both read. Depended on by every target that parses a daemon's answer, and it names no UI |
| `VibeFieldKit/Sources/FieldInput` | the input card (IOS-5a…5e): a composer row over a rail of nine terminal keys in two modes — a local draft sent as one bracketed paste, or the terminal itself holding the keyboard — with one sticky Ctrl reaching through both, the long-press fans, the reply and paste chips, the closed row, a mic that dictates into the draft and never onto the wire, the `+` doors (scan, snippets, clipboard history) and the `⋯` keypad's three pages, every one of them sized for the reader's text size and spoken to a screen reader; its own target on purpose (K-D1) because a keyboard is state machines all the way down and the IOS-3 review found every serious bug living in the one module with no test target, and it takes `FieldTerminal` for the keystroke vocabulary only and names no Ghosttea product. Since IOS-5v it wears DESIGN.md's **chrome family** as the KeyboardLab canvas draws it — SF type in sentence case, a glass card with a hairline over the sheet's own glass, 44 pt keys at radius 9, round pills — while the swarm field and the terminal surface keep the godview instrument palette that §1.1 scopes to them |
| `VibeFieldKit/Sources/FieldSwarm` | the swarm on Metal (IOS-6c, D-i11): the six shaders transcribed from the reference's WGSL (they ride as resources and compile at first use, D-i14), `SwarmRenderer` (the same five pipelines in painter's order, the same buffer layouts, one upload a frame), the glyph atlas (CoreText at the screen's scale into an `r8` shelf-packed texture; the folder outlined and solid, the state marks, the dot and the two flames drawn from paths into it), the mark atlas (the reference's `marks.png` with every tile but Claude Code's and Codex's blanked in place, LP-4: `scripts/blank-unkept-marks.mjs`), `SwarmTheme` (one surface and one ink resolved from `FieldPalette` per scheme, the state hues fit to be read, lit and grounded — the reference's `readable` · `vivid` · `stateGlow` · `stateGround`, tuned by the STATE GLOW parameters), `SwarmStage` (the loop: the blend, the radius spring, the arrival curve, the lens's recede weight — SE-2n, the host's `SwarmRecede` — draw order, hit testing, drag / tap / hold, VoiceOver focus), `SwarmMetalView`, the SwiftUI `SwarmField` with its chrome slot and `.swarmObstacle()`, and the design lab behind `-vf-swarm-lab` (D-i15) |
| `VibeFieldKit/Sources/FieldSplash` | the phone's SPLASH (DESIGN.md §8 "The phone's splash"): vibefield-splash's iPhone look, Wormhole · Obsidian by night and Wormhole · Obsidian Light by day, the field and its living mark and nothing else, drawn natively. `Splash/` is VENDORED, never edited: the look's Metal bake (`splash/bake-metal.mjs` there: `SplashShaders.metal`, the bake's WGSL written as Metal and compiled with the app into the target's `default.metallib`; `SplashBake.swift`, the numbers; `SplashRuntime.swift`, `runtime.js` in Swift — the passes, the phases, the sizes), pinned by sha256 in `scripts/vendor-splash.mjs`. Beside it, ours: `SplashSurfaceView` (a `CAMetalLayer` drawn by a `CAMetalDisplayLink` on a thread of its own at 60 a second, so the main thread's launch work never stops it, with the launch still fading once its first GPU frame completes) and `SplashGate` (the launch: the content is mounted under the field once it is up, and the live field opens over 700ms with the desktop shader as soon as its entrance finishes, the content is frame-stable and the app is visible after any unlock). The launch screen is the splash's first frame without its field (`App/Assets.xcassets`: `SplashGround`, and `SplashMark`, drawn by this runtime, `scripts/splash-stills.mjs`). `FieldHome.HomeRoot` stands it over `HomeScreen`, the window wearing the phone's Appearance from the first frame |
| `VibeFieldKit/Sources/FieldHistory` | the HISTORY tab (IOS-9b, H-D4): the ledger (`HistoryLedgerView` — large title, the scope line in the record's three states, Live now, projects by spend or recency with the tint wash and the sparkline), a project (`HistoryProjectView` — the four figures, the 53-week ribbon, sessions under their days), a session's document (`HistorySessionView` — the prompt as the one filled panel, response heads, runs folded to a sentence of nouns with the failed count red, the day pill, the live line) and the match stepper that rides the bar; `PhoneSearch` is the phone's search as values (SE-2: Live now over the field's live sessions, Everything over each desktop's index or your latest sessions, the chips, tokens, offers, feet and empty words — the sheet that draws them is FieldHome's; search's page, `HistorySearchView`, retired with it); `FieldHistoryModel` is every decision as a pure function, `HistoryRouter` the shared stack a hit lands into, `HistoryCorpus` the VALUES all of it reads — today filled only by the mock (`-vf-mock`); the index reads (H-1) fill the same values. Chrome family only, never the godview ink |
| `VibeFieldKit/Sources/FieldWorkspace` | FS-2's folder picker and launch sheet: Recent places, home and volumes on a selected desktop; confined list/search rows with exact absolute Copy path, paging and honest offline/partial states; `agent.spawn {cwd}` through that desktop's existing product door using its catalog and default profile. Hold empty ground to create; the folder chooser opens above a single-height launch sheet. No file bodies and no additional phone connection budget. |
| `VibeFieldKit/Sources/FieldSettings` | the phone's SETTINGS (IOS-10a, DESIGN.md §8 "The phone's Settings"): a sheet on paper headed by you — your desktops as glances in the corner's words, Account (your face and whose word it is, Tailscale's card, Network details, Sign out), This phone's Appearance (Light · Dark · Auto, worn by the window) and Terminal (`FieldTerminal`'s `TerminalSettingsPage`), About and Acknowledgements — over one `NavigationPath` (`SettingsRoute`, `SettingsOpening`); `SettingsModel` holds every word, tested. It draws what FieldHome hands it (`FieldHomeModel.settingsAccount`) and asks nothing of the mesh |
| `VibeFieldKit/Sources/FieldHome` | the home composition: the field mounted over the dressed rows, the session card, the BAR (IOS-9e, `AppBar.swift`: the account circle at the LEFT, Field · History in a capsule at the centre, search at the RIGHT — one 62 pt row of the system's Liquid Glass (`GlassEffectContainer`, `glassEffect`, `glassEffectID` morphs; the chrome family's recipe below iOS 26), every number measured off iOS 26's own tab bar and pinned by `AppBarTests`. It is ours rather than `TabView`'s because the system bar pins its capsule to the left once search is a tab and seats nothing before the tabs; the three pages are stacked under it and kept alive the way a TabView keeps its tabs. History's scroll folds the capsule to its glyph at the left, the match stepper rides above the bar or inline when folded, and the search circle morphs into the field above the keyboard), SEARCH (SE-2, `PhoneSearchSheet.swift`: a glass sheet over the page that stands, in a glass container of its own above the bar's — Live now · Everything, the chips, the field's tokens, the offer, the rows and the foot, which says what is still being asked — under the search scrim; `PhoneSearchWorld` reads the window's rows, the desktops, the lens and how far each desktop has answered into it), the PROFILE TOKEN above search (`ProfileLensToken.swift`: the phone's one lens, `ProfileLens`, beside the search circle in a glass of its own over whichever view the field stands on, the swarm keeping out of its frame, and its menu, led by Agent Profiles… with the Me menu's own circle, which opens the page (SE-P5b); the lens recedes the swarm's bodies and List's, Rain's and Timeline's rows, the toolkit's weights at its pace — SE-2n; a stale body under it weighs the recede's weight alone, as a stale row does in List, never the two multiplied — SE-2q), and since IOS-8 the ACCOUNT CORNER (`AccountCorner.swift`: the owner's face in the bar's left corner, a glass circle the search circle's size, and the menu grown up and to the right of it — you · Agent Profiles (UM-4, while signed in: every plan's Bands circle at 26 and its word, the tightest percent or "reading…", opening the Agent Profiles page) · your desktops · Settings… · Lock now (only while the lock is on, WI-3) · Sign in (only while the tailnet asks) · Sign out — and `FieldHomeModel.accountFace`, the decision behind every word; the mesh chip, its line and the mesh sheet retired into it; held, the face shows your agents' usage), the METERS (UM-4, `Meters/`: `MetersFeed` reads the home's cached usage batch and its profiles through the home's one door and polls nothing; `MeterModel` and `BandsLayout` are the desktop's meter model and Bands geometry, held to the usage bands golden by `BandsParityTests`, and `BandsDial` draws them; `AgentProfilesPage` is the Me menu's row and the Agent Profiles page; `FaceHold` and `FaceHoldOverlay` are the held face — the profiles bloom from it and letting go sets the lens; `ProfileLens` is the phone's one lens) — hold-to-create — plus `FieldHomeModel`, the screen's decisions as pure functions (discovery lifecycle, the card's face, the write claims) so the integrator is testable without a simulator |

**Write keys (IOS-3c) — DELETED at TM-3, 2026-09-14.** This phone held one
Keychain item per host carrying that desktop's mirror-write capability, and a
sheet, an ENTER KEY affordance and a WRITE KEYS settings section around it. All
of it is gone, along with the desktop's mint, its key file, its env var, the
`terminal.mirrorWriteGrant` door and the mgmt verb behind it (TM-D3).

**The right to type is a claim in the ATTACH GRANT** fieldd mints per client per
session — expiring, revocable by generation, and downgraded by the cell if the
cell says so. A WhoIs-verified self peer is minted `[input, read]`; anything else
is minted `[read]` and the attachment says so in its own words ("view only — this
desktop granted read without input"). Nothing durable is stored on this device.

> **Corrected 2026-09-30 (DS-4, DS-D5's note):** a WhoIs-verified self peer is
> minted `[geometry, input, read]` now — the pane focused last takes the geometry
> seat on any device. The kit does not yet speak the lease verbs that would take
> it (DS-4b), so the phone's pane still never resizes the session; the right is
> in the grant, the verb is not in the kit.

**A phone upgrading from an older build** has its Keychain items REMOVED at the
first launch on this build: a one-time delete by service, which never reads a
value (`RetiredWriteKeyCleanup`). Nothing replaces them.

Swift 6 (`SWIFT_STRICT_CONCURRENCY = complete`) · iOS **18.1** floor (the pinned
TailscaleKit binary's floor — GhostteaApp's own) · simulator is arm64-only
(matching the Ghosttea native core, which ships no x86_64 slice) · bundle id
`com.jamesyong.vibefield.ios` under the frozen desktop root (`PKG-ID`).

## Build · test · run

`App/Info.plist` supplies the ATS exception for `ts.net` and its subdomains;
Xcode merges it with the generated bundle metadata in both configurations.
The product and terminal endpoints use HTTP/WebSockets inside Truffle's
authenticated Tailscale transport. ATS cannot observe that transport's
encryption and otherwise rejects the first desktop probe with
`NSURLErrorDomain -1022`. The exception covers MagicDNS hosts only. Requests
still use `MeshNode.urlSession`, the peer endpoint checks, and the account gate;
other domains keep their default ATS requirements. The same reasoning is the
exception's justification for App Store review. See
[Apple's ATS exception guidance](https://developer.apple.com/documentation/security/preventing-insecure-network-connections).

**Host prerequisite — the Metal Toolchain.** `GhostteaTerminal`'s Metal build-tool plugin (below) and the
kit's own shaders run `xcrun metal`, which recent Xcodes ship as a separately downloaded component. A host
without it fails the first build in seconds, before any Swift compiles:
`error: cannot execute tool 'metal' due to missing Metal Toolchain; use: xcodebuild -downloadComponent MetalToolchain`.
Probe a new host with `xcrun metal --version` before arming a kit run there; the download is a system change on
that machine, its owner's to make. *(TS-7a's spike found it on the Mac mini's Xcode 27.1, 2026-10-29 — the
class of desk-gates row 30's 2026-10-23 finding: a host prerequisite nobody probed.)*

**Host Xcodes (item 257, 2026-11-08).** The kit's tests build on Xcode 26.3 and pass under Xcode 27.3's test
runner on vf-m2, all but item 167's one test, which needs a window scene no package-hosted run has; 26.3's own
runner does not connect there (item 260). *(The witness: M233, `b3a5930b2`; LANDED "Item 257".)*
*Corrected 2026-11-14 (item 167): that test asks for no scene now. With none connected it stands its window up
without one, and its own explicit keyboard request is what proves the window can grant focus.*

This machine's `xcode-select` points at CommandLineTools, so every invocation
passes `DEVELOPER_DIR` (the Ghosttea convention). Since IOS-3 the tree also
links `GhostteaTerminal`, which ships a Metal build-tool plugin — SwiftPM asks
for trust before running one, and on the command line that ask is
`-skipPackagePluginValidation` (in Xcode it is a one-time prompt). Both flags
belong on every command here:

```sh
cd apps/ios

# build (unsigned, simulator)
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  xcodebuild -project VibeField.xcodeproj -scheme VibeField \
  -destination 'generic/platform=iOS Simulator' \
  -skipPackagePluginValidation CODE_SIGNING_ALLOWED=NO build

# tests (the package's own scheme; the app scheme builds/launches only)
cd VibeFieldKit && DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  xcodebuild test -scheme VibeFieldKit-Package \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  -skipPackagePluginValidation

# one module at a time (each target has its own scheme — the fast inner loop)
DEVELOPER_DIR=… xcodebuild -scheme FieldTerminal \
  -destination 'generic/platform=iOS Simulator' -skipPackagePluginValidation build

# run in a simulator
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer sh -c '
  xcrun simctl boot "iPhone 17 Pro" 2>/dev/null;
  xcodebuild -project VibeField.xcodeproj -scheme VibeField \
    -destination "platform=iOS Simulator,name=iPhone 17 Pro" \
    CODE_SIGNING_ALLOWED=NO build &&
  xcrun simctl install booted ~/Library/Developer/Xcode/DerivedData/VibeField-*/Build/Products/Debug-iphonesimulator/VibeField.app &&
  xcrun simctl launch booted com.jamesyong.vibefield.ios'
```

Debug builds accept launch arguments (the GhostteaApp opt-in-automation
pattern — none of them compile into Release), so a headless simulator run can
reach states no `simctl` touch can:

| Argument | What it drives |
|---|---|
| `-vf-splash-hold` | the SPLASH, held: it never leaves and nothing is built behind it, for its photograph (`xcrun simctl ui booted appearance dark\|light` gives Obsidian or Obsidian Light). Every other `-vf-` argument but `-vf-mock` stamps a state, and a run that stamps one gets it at once, with no splash in front — `-vf-splash` puts the splash in front of it anyway. A plain launch, and the VibeField-Mock scheme's `-vf-mock` alone, start as the app does |
| `-vf-mock` | the WHOLE PHONE over invented facts and no tailnet (IOS-9d): the account signed in as `me@jamesyong42.com` with 🦊, `studio` answering and `mini` asleep, the scripted fleet on the field, the History records' corpus under the History tab, and search over them (SE-2: Live now reads PG-3a's witness rows, mirrored under `Sources/FieldHome/Fixtures`, with the home's profiles that stand on a circle, the meters' own (`agents-profile-sets.meters` through `MeterModel.hasCircle`: This Mac, Work and Side, the draft left out; SE-P5b), so the lens, the hold's buds, the page and the token's menu name the same ones; Everything reads the corpus). Every act in the corner works and moves the mock's own standing — Sign out takes the phone to the way in (WI-1: the welcome over the splash, with no tabs and no corner), and the welcome's Continue with Tailscale signs it in again with no login page (there is no tailnet to sign in to). There is no Connect or Disconnect (the phone stays connected by itself while signed in, 2026-10-18); `-vf-mock-reconnecting` stamps a lost mesh (History says `studio is asleep · read 11:42`, and search's Everything, with words, `… · the words were not searched · studio is asleep`; *amended 2026-11-13, WI-L2:* with no desktop answering the phone is gated, so this stamp now draws the gate over the splash, **Can’t reach your computer.** at once (the mock's door stands past the grace and the hold), and those two lines are no longer reached through it; its **Try again** is held, as RB-2 holds every way-in act that reaches something real under a scripted run, so a tap does not bring `studio` back). The pixels come from the shipping decisions over these inputs, never a second drawing; nothing here claims a mesh answered. The shared scheme **VibeField-Mock** launches with it, so a device run from Xcode needs no argument typed |
| `-vf-mock-tab=history\|chat\|search` · `-vf-mock-lens=<profile>` · `-vf-mock-search-scope=everything` · `-vf-mock-search-filter=desk:<device>` · `-vf-mock-chat-away` · `-vf-mock-open` · `-vf-mock-signed-out` · `-vf-mock-reconnecting` · `-vf-mock-approval` · `-vf-mock-search=<q>` · `-vf-mock-landed` · `-vf-mock-folded` | ride on `-vf-mock`: open a page or search (SE-2: the sheet over Field with the keyboard up, on Live now, or on Everything with `-vf-mock-search-scope=everything`; `-vf-mock-lens=<profile>` chooses a profile, so the token stands above search on Field and rides into the field as Live now's token — `-vf-mock-lens=native` is the POPULATED lens (This Mac: every home row of the witness runs under it, so Live now lists them and the token's menu counts them; the mock's other views draw empty, as no link stands, and the swarm draws the scripted fleet, whose bodies carry no profile, so under any lens every body recedes to the faintest weight, 0.07, as a lens no session runs under recedes every row — SE-2n), and `-vf-mock-lens=work` the EMPTY one on purpose (no witness row runs under Work: its chip and the menu count 0, and Live now says "No live session in Work runs right now."); `-vf-mock-search-filter=desk:<device>` keeps search to a desktop — with `-vf-mock-lens=work` and the witness's Studio, the empty list says "No live session in Work runs on Studio." with Clear the filters. A Live now row opens no card under the mock (the witness's visual ids are not the scripted fleet's): stills of the sheet are true, a tap there is not; Chat reads the contracts' merged lists through `ChatFixtureDoor`, and `-vf-mock-chat-away` lets its home answer once and then sleep, so the list stands as it last said), grow the corner's menu, start signed out, with the mesh lost and re-dialling, or waiting for an admin's approval (TS-7: the approval page), fill the search field with a query, land its second hit in the session document with the stepper up, fold the bar as a scroll down would — the states a headless run cannot tap, type or scroll its way into |
| `-vf-mock-agent-profiles` · `-vf-mock-hold[=hub\|<profile>\|cancel]` · `-vf-mock-usage=first-read\|refused\|unavailable\|kept-meters` | ride on `-vf-mock` (UM-4): the METERS read `studio`, the mock's home, through `MetersFixtureDoor` — the contracts' own goldens, byte for byte (`agents-profile-sets.meters`: This Mac, Work, Side and a draft; `agent-usage.budget`: a hot five hours, a budget, a kept reading, a shared plan), read at the batch's own stamp, so the corner's Agent Profiles row says `64%` in orange. `-vf-mock-agent-profiles` opens the Agent Profiles page; `-vf-mock-hold` holds the face for its photograph, reaching the hub (bare, or `=hub`), a profile's bud (`=work`, by the fixture's id) or open ground (`=cancel`); `-vf-mock-usage=` picks the home's usage state — `first-read` (the empty batch: every circle breathes, "Reading usage…"), `refused` (an older desktop's `FORBIDDEN_SCOPE`: "studio doesn't share usage yet") `unavailable` (the dashed circles, "Usage unavailable") or `kept-meters` (item 274: `agent-usage.kept-meters`, a push half a minute old over meters kept from earlier reads, so each passed line on the Agent Profiles page says its own read). No agent is named by the app: every id is the fixtures' |
| `-vf-auto-connect` | drives SIGN IN as the welcome's Continue with Tailscale (TS-7; until then it opened the account menu first) — TailscaleKit start → control dial → the system's sign-in sheet over the welcome |
| `-vf-demo-signin=shared\|ephemeral` | TS-7's spike (TS-D11 A, "spike first"): presents `ASWebAuthenticationSession` on Tailscale's sign-in page a second after launch, with Safari's cookies (`shared`, after iOS's consent alert) or without (`ephemeral`), then the APP closes it three seconds later and prints `[signin] …` lines for the run's log — whether the sheet went, and how it ended. It needs no tailnet; it is the witness that the app, not the person, can dismiss the sheet once the node is signed in |
| `-vf-demo-account=<state>` | stamps the ACCOUNT CORNER's inputs (IOS-8e) — and, since WI-1, the way in's page from the same inputs through `FieldHomeModel.doorPage` (TS-7's door, off the Field tab) — so its states can be photographed with no tailnet: `signedin` (the face, the login line, `studio` quiet and `mini` asleep) · `asleep` (the mesh re-dialling, both desktops asleep: since WI-L2's amendment of 2026-11-13 this is the 5s grace's own moment, the only one in which the tabs stand with no desktop answering) · `reaching` · `unreachable` · `unreachable-one` · `offline` (stamped by `AccountFixtures.demo(named:)` for the kit's rows; since RB-2 a launch names only the Developer picker's states, which do not include these four, so `-vf-demo-account=reaching` and its three siblings print "unknown account fixture" and draw no gate: the gate's page is photographed with `-vf-mock -vf-mock-reconnecting`, where it stands at once. They are the gate's screens over the splash, WI-L2 as amended: the hold **Looking for your computer…**; **Can’t reach your computer.** for an account with two desktops, and with one, named in bold; **You’re offline.**; each under the mark, your face in its place once the splash can fade it, WI-G9 B and WI-L3; on the page and on `attention`'s, *Use another account* asks the corner's Sign out question first, WI-G3 A, and the question's **Sign out** does nothing under the stamp, as no act that reaches the account does) · `attention` (sign in again: the dot, the notice) · `noface` (signed in, no desktop has named you: the plain circle) · `guests` (one other account's desktop on the tailnet, as a sentence) · `refused` (a desktop's door refused: the dot and the row word) · `firstrun` (not signed in: the `Sign in` pill and the welcome) · `failed-first` (a first sign-in that failed: the welcome with its reason) · `approval` (signed in, waiting for an admin: the approval page) · `none` (signed in, no desktop yet: No desktops yet) · `none-found` (the found beat, held: Hi and the desktop the phone reached, under the mark — your face takes the mark's place once the splash can fade it, WI-L3) · `joining` and `looking` (WI-1's two holds: joining your network, then looking for your computer) · `tour-1`…`tour-4` (How it works, its four pages over the welcome) · `expecting` (TS-7b: the welcome after a desktop's code, "At Tailscale, pick ‹login›.") · `from-code` (WI-2: the same code by its link on a phone with no account: Connect to ‹desktop›.) · `another` (signed in as another account than a scanned code named: Another account?, Sign in again leading) · `another-link` (the same for a code that came as a link: Keep this account leading) · `lock-offer` and `lock-offer-passcode` (WI-3: the lock offered as the way in's last step, in Face ID's words and a passcode-only phone's). `attention` stamps Sign in again on the way in, under the mark (your face once the splash can fade it, WI-L3). The pixels come from the shipping decisions over invented inputs — never a second drawing — and nothing here claims a mesh answered |
| `-vf-demo-account-open` | grows the corner's menu on launch, which a headless run could not tap |
| (a link, not an argument) `xcrun simctl openurl booted 'vibefield://add-phone?login=me%40example.com&from=Studio'` | TS-7b: the Mac's Add your phone code as iOS's camera hands it over — `onOpenURL` records the account to expect, as a code that came by LINK (drawn as such; it never starts a sign-in by itself). The in-app reader, Scan the code on your computer, needs a camera: every simulator draws its honest absence |
| `-vf-demo-fleet` | runs the SCRIPTED FLEET (`MockAgentField`). Since IOS-4b the mock is no longer the live path — the field's agents come from the daemon through `FieldLink` — so a screenshot that wants invented agents must ask for them. Implied by every `-vf-swarm-lab` page, which draws its own fixtures anyway |
| `-vf-demo-field-slice` | mounts the field over PG-3a's WITNESS remote board (`agent-remote-mesh-open.witness.json`, byte for byte from `packages/contracts/fixtures/`) through the **real** home path (PG-3e): three desktops on a fixture tailnet — Studio, the home; Loft, online, its rows arriving through the home; Attic, offline — the phone homing to Studio and reading the field through its `agent.subscribe {projection: "remote", scope: "mesh"}`: the home's window row for row, Loft's rows wearing their host, Attic's kept rows drawn GREYED. The network is an in-process door answering the witness's own bytes (and, since PG-3f, the phone's `agent.reportShown` for the open card, with `{reported: true}`), so the swarm and the corner can be photographed over real-shaped data in both themes with no desktop and no tailnet. It is not a demo path: nothing downstream of the door knows the difference, which is the whole point. *Corrected 2026-11-02 (PG-3e): from DS-8 (2026-10-01) it served the contracts' golden FIELD mesh board (`agent-mesh-open.valid.json`), four desktops — a home, a live laptop, a sleeping air, a stale mini; until DS-D14 it mounted the golden `field.agents.v1` slice through the store reader, which is retired.* |
| `-vf-demo-field-slice-signed-out[=<seconds>]` | rides on `-vf-demo-field-slice`, as `-vf-mock-signed-out` rides on `-vf-mock` (WI-1's OWED witness, 2026-11-04): the way in's **welcome** stands over the slice from the first frame, through the real decision, and the slice installs its link only once the tabs are down (a launch signed out stands them until the splash covers them), so its board, the witness's open, arrives only under the way in. After the seconds (4 when none are given) the phone signs in by itself, with no input and no board change (`[field-slice] signing in by itself` on the console): the welcome yields, WI-2's found beat holds, and the tabs mount on what the field folded while they were away. Two seconds after the beat the stamp reads the field: `[field-slice] after the sign-in the field holds 11 bodies (pty-h1 drawn)`, or `0 bodies (pty-h1 absent)` if the tabs mounted on nothing (as they did before `12363ac27`'s refold). The witness: `-vf-demo-field-slice -vf-demo-field-slice-signed-out=6 -vf-lock=none -vf-auto-open-card=pty-h1` (the auto-open then opens pty-h1's card, or says `no body`). `-vf-lock=none`, because a sign-in from the welcome offers the lock after the found beat, and the simulator answers as a passcode-only phone. The account corner reads the real mesh, so it says **Sign in** throughout: out of the witness's scope. No wire fixture of its own: the slice's bytes are the witness's |
| `-vf-demo-pane-header=<card>[/<step>…][,<key>=<value>…]` | PF-25: a FIXTURE for the live card's pill and its three cards, so they can be photographed with no desktop (ride it on `-vf-demo-field-slice -vf-auto-open-card`). Any agent's open card is drawn as a run that has been open for 1h 05m, with invented figures, and the card named (`model`, `context`, `spend`; any other word: none) opens by itself two seconds in, and goes into what is named (`context/mcp/figma`, `spend/subagents`). `level=<effort>` is the effort it stands at, `mode=on` puts the agent's setting beside it on, `name=<words>` is its project's name, `agent=<catalog id>` the agent it is drawn as, and `answer=<word>` is what every change is refused with (`working` waits for the turn's end). It reaches no daemon and changes no agent |
| `-vf-demo-terminal-picture=<path>` | PF-4: a terminal's PICTURE on the open card with no desktop, so the band over a painted surface and the card's glass under one can be photographed on a simulator (ride it on `-vf-demo-field-slice -vf-auto-open-card`). The path names a recorded lane, the kit's own `Tests/FieldTerminalTests/Fixtures/trf1-frames.lane.json` (a simulator reads the host's files); its seed and its delta are applied to a scene of the fixture's own, 100 columns wide, so a phone shows its left part. Nothing is attached and nothing can be typed |
| `-vf-demo-remote` | stands a FAKE peer up so remote-bubble rendering can be eyeballed without a desktop serving. A fixture for looking at our own pixels, never a claim that a mesh answered; the real source replaces it the moment the mesh is up |
| `-vf-auto-open-card[=<visual id>]` | opens a session card, preferring one whose join names a terminal (then the DEBUG fixture's remote row, then whatever is working). *Added 2026-11-02 (item 154):* `=<visual id>` opens that body's card once the field draws it (ten seconds at most), and a name the field never holds opens nothing, said on the console as `[auto-open] no body … on the field`; the bare argument keeps its pick. Since FW-D2 (2026-10-17) opening a card IS the attach, so on a phone whose mesh is up against a serving desktop this is the whole path with no finger on the glass: hear the fold, choose, mint a ticket at the product door, dial the cell's two legs; without a mesh it proves the honest-failure path instead |
| ~~`-vf-auto-attach`~~ | RETIRED 2026-10-17 (FW-D2): it carried the run on through ATTACH a second after the card rose; the card has no ATTACH any more and `-vf-auto-open-card` attaches by itself |
| `-vf-open-settings[=<page>]` | opens Settings (IOS-10a) at its root, or at one page: `account`, `desktop:<id>`, `appearance`, `terminal`, `theme` (the dark mode's theme; `theme:light` the light mode's), `effects`, `about`, `acknowledgements`, `lock` (WI-3) |
| `-vf-lock=<faceid\|touchid\|passcode\|none>[-open]` | the LOCK, stamped (WI-3): the lock on, on a phone with that method. Every ask misses, so the curtain after a miss (**VibeField is locked.** and its act) can be photographed in each method's words; with `-open` every ask passes, so Settings › Lock (`-vf-open-settings=lock`) shows the lock on, since no script passes the real ask. `none` is a phone with no passcode: the lock stands down at launch, and Settings › Lock shows its switch dimmed over §9's foot. Any other value stamps nothing. Its settings are kept in memory, never the phone's own. Unstamped, the simulator answers as a passcode-only phone (corrected 2026-11-04: this row said a simulator has no passcode, so the real lock stands down there) |
| `-vf-swarm-lab[=section[:page]]` | covers the field with the **swarm design lab** (IOS-6c, D-i15): the reference's fixture stages — the 26 drawn states, the burn ladder's six readings, the three weights of the pane light, the settled cluster, the sheet of the marks the atlas holds (Claude Code's and Codex's alone since LP-4) — on the production renderer, the pixels the field will paint. Bare, the whole lab scrolls; `=states:3`, `=burn`, `=light`, `=field` or `=marks` shows one page, because a screenshot run cannot scroll and every page is a gate. Six stages a surface: one surface for the whole grid crossed the 8192-pixel texture limit at 3× |
| `-vf-spark-gallery[-scrolled][=light\|dark\|auto]` | the **spark gallery** instead of the app (IOS-12e, its plan's §4): the eight statuses Chat's list can say (Hello, Ready, Thinking, Running, Asking you, Needs your OK, Stuck, Asleep), seed 4211, each live beside still at 48 (a row) and 30 (a thread's head), on one stage. It mounts the shipping `SparkFaceView`, never a copy, so its faces are the ones a row draws; under `-vf-mock` the list itself has no spark at work, so no live face. `-scrolled` puts the rows in a short scroll view scrolled half a row, so faces are cut at both of its edges (the clip). Bare, it wears the system's look; any other value opens nothing |
| `-vf-spark-time=<seconds>` | every spark stage held at that time (IOS-12e, DESIGN.md §2.10): each live face is stepped from 0 to it and stays there, so a screenshot of live faces is the same picture on every run |
| `-vf-spark-flat` | every spark face is the **flat star**, as where Metal cannot build the star (IOS-12e): the fallback, photographed. Never a blank |
| `-vf-reduce-motion` | the whole app under reduced motion (IOS-12e), which simctl cannot turn on: a live face's motions are still, its blinks and status changes stay |
| `-vf-demo-input-card` | mounts the input card over whatever card is open and prints every act it emits instead of sending one. The card's real gate is a live attachment this device may type into (K-D2), which no simulator has — so this forces the face for a look at our own pixels, never a claim that a terminal answered. Pair with `-vf-demo-remote -vf-auto-open-card`; every argument below rides on top of it |
| `-vf-demo-input-live` | the terminal's mode (PF-8, 2026-11-22): the key rail in the composer's place, the terminal holding the keyboard, the switch's prompt half solid. The word "Live" is this spec's name for the mode and never the screen's. The card is one row in each mode; before PF-8 this drew a "Typing into terminal" strip over the rail |
| `-vf-demo-input-locked` | rides on a fixture that shows the rail (`-vf-demo-input-live`, `-fan`, `-meta`, `-keypad`): Ctrl LOCKED, its cap lit with the dot — the keys page's Ctrl with the keypad up, and over the letters the `⋯` key wearing ⌃ (PF-14). Until PF-8 `-vf-demo-input-draft` carried it, over a draft; the composer's row has no Ctrl now |
| `-vf-demo-input-draft` | a filled two-line draft: Send gone prominent, the card grown by one line |
| `-vf-demo-input-closed` | the card with the keyboard down: no row at all, the chips (if any) beside the mode switch standing as the two doors (PF-8; one glass circle wearing the keyboard glyph before it). It is the resting state of a card nobody has typed into, and a screenshot cannot tap its way out of the keyboard to reach it |
| `-vf-demo-input-chips` | stamps one fixture Claude permission's reply chips onto the card — `1 Yes` · `2 Yes, don't ask` · `3 No` · `Esc`, as glass pills with the keystroke in its own circle — so the contextual row above the composer can be looked at. The chips and the acts they emit are the shipping code; the permission they answer is invented, because no bubble the phone can attach to carries an agent facet yet (see below) |
| `-vf-demo-input-fan` | opens ESC's long-press fan three seconds in — the stops, Esc Esc · ⌃C · ⌃D · ⌃Z, anchored above the key, in the terminal's mode (the rail stands there alone since PF-8). Until PF-14 (2026-11-23) it opened the CTRL fan's ten chords, and Ctrl has no key on the rail now. The only way to a fan without a finger, and the fan is the whole of IOS-5b that a screenshot can show |
| `-vf-demo-input-meta` | holds the Meta burst armed by re-arming it once a second, so the rail's `⋯` wears ⌥ in the armed fill (PF-14; ESC said META until then). The burst is a 3 s window BY DESIGN and a screenshot run is slower than that, so the fixture keeps re-arming rather than pretending the window is longer; the state in the picture is the real one |
| `-vf-demo-input-dictating` | forces the mic's listening look — the prominent circle, breathing unless Reduce Motion is on — and seeds the draft through the same `appendDictation` a real partial would use. Listening otherwise wants two permission alerts answered by a finger and a voice to speak into a simulator, so this is the only way to a picture of the state; it opens no audio session and asks Speech for nothing. Our own pixels, never a claim that anything was heard |
| `-vf-demo-input-keypad[=combos\|=functions]` | brings the `⋯` keypad up three seconds in — on **Navigate**, or **Shortcuts** / **Fn** with the optional suffix. The keypad replaces the system keyboard. It waits because the card has to be on screen first: a keypad needs a responder to rise under. Since PF-8 it is always in the terminal's mode, riding the hidden responder (K-D5), with the plus at the rail's head |
| `-vf-demo-input-profile=<profile id>` | PF-17: stands in for the agent catalog a simulator never receives. The open card's agent is taken to name that profile of shortcuts (`keypad.claude`, `keypad.codex`, …), so the keys page's Shortcuts opens on it over whatever profile was last chosen by hand. Ride it on `-vf-demo-input-keypad=combos`. A profile the kit does not have is passed over, as a real catalog's would be |
| `-vf-demo-input-plus` | opens the `+` menu — Scan text · Snippets · Clipboard history, with the glyph rotated 45° to `×` (and not rotated under Reduce Motion). The attach items the design also lists are ABSENT rather than greyed out (K-D6, below) |
| `-vf-demo-input-snippets` | opens the Snippets sheet holding ONE fixture snippet (`STATUS` · `git status --short`, sends Enter) in a scratch `UserDefaults` suite that is wiped at launch — a fixture must never write into, or read out of, what a real user saved |
| `-vf-demo-input-history` | opens the Clipboard History sheet on two fixture entries in the same scratch suite. The real ring is fed only by pastes made THROUGH this card; nothing in the app ever reads the pasteboard's contents on its own |
| `-vf-demo-input-scan` | opens the Scan Text cover. On every simulator this is the honest-missing face — `DataScannerViewController.isSupported` is false without a camera — which is precisely the state worth looking at, since it is the one a screenshot run can ever reach |
| `-vf-demo-paste-review` | opens the paste-review sheet on fixture text. The sheet is otherwise reachable only by tapping a SYSTEM paste control with five lines or more on the pasteboard, and a headless run can do neither |
| `-vf-demo-landscape` | asks the window scene to turn on its side (IOS-5e). `xcrun simctl ui` sets appearance, contrast and text size and nothing that rotates a device, so a headless sweep of the card's landscape and iPad layout — where the width cap at 720 pt is the whole question — has no other door. The system may refuse the request, in which case the picture is portrait and says so |

The two accessibility settings the sweep also drives are the simulator's, not
ours: `xcrun simctl ui <id> content_size accessibility-extra-extra-extra-large`
takes the card to its 52 pt step, and `appearance dark|light` gives the review
ritual its two themes. Reduce Motion has **no** `simctl` switch — it is set in
the simulator's own Settings app, or read from the code paths that branch on it.

Device runs: open the project in Xcode — automatic signing with the committed
team (`DEVELOPMENT_TEAM` landed in IOS-1a, the desktop's frozen-identity
precedent; a Team ID is public material).

**Reading an attach on a device** (fix8, 2026-10-15). Every phase of a
terminal attach writes one line: the tap, the mint asked and answered, the leg
slot, each leg dialing, the mesh's session asked for and made (with its
milliseconds), the hello sent, accepted or refused, control and frames
acknowledged, the first frame, a step's deadline (`stopped waiting at dial
after 20 s`), a run's end. They go to the unified log as subsystem
`com.jamesyong.vibefield.kit`, category `attach` — Console.app with the phone
selected, filtered `subsystem:com.jamesyong.vibefield.kit category:attach` —
and a Debug build also prints each as `[attach] …` on stdout, which is what a
`devicectl … --console` capture carries (it does not carry the unified log). A
Debug build also watches its main thread: one that has not answered for 2 s
writes `main thread stalled N s, last attach phase: …` through the same path,
and `main thread answered again after N s` when it does. No line carries a
grant, a MAC, a nonce, a URL or a login — a door's cell boot id, a session id,
a refusal's code and an error's domain and number are the most it says.

For installation and updates on an iPhone away from the Mac, follow
[the TestFlight setup](TESTFLIGHT.md). The release helper builds a signed
device archive with Xcode's Apple account and uploads it, authenticated by an App
Store Connect API key (its IDs in `ASC_KEY_ID` and `ASC_ISSUER_ID`, the key in the
login keychain and decoded for the export alone; TESTFLIGHT.md says how and what
that file's lifetime exposes; LP-4,
2026-11-05 — until then the upload used Xcode's Apple account, whose command-line
lookup failed as "Failed to Use Accounts"). It refuses to read the key while a
`claude`, `codex` or `fieldd` runs as you, a guard against accidents and no
boundary. Releases run in James's own account, with every agent CLI, VibeField and any `pnpm dev` stopped for
the upload (TESTFLIGHT.md):

```sh
# From the repository root. Two archives of the same code per release, each its own
# unused build number (TESTFLIGHT.md names them): the review build, then TestFlight's.
bash apps/ios/scripts/testflight.sh archive N review       # what App Review sees
bash apps/ios/scripts/testflight.sh archive M testflight   # with TestFlight's own rows
bash apps/ios/scripts/testflight.sh upload N store         # the App Store and external TestFlight
bash apps/ios/scripts/testflight.sh upload M internal      # internal TestFlight only
```

**The splash** (FieldSplash; DESIGN.md §8 "The phone's splash") uses vibefield-splash's iPhone look
(`splash/look-iphone.json`). The vendor script takes the reveal functions from the desktop's shipping
`vibefield-splash.js` and translates them into the phone's dark and light Metal shaders with the upstream
compiler. The script pins the upstream bake, desktop reveal source and installed bytes.
A new look reaches the app as a deliberate move of the pins, in three steps:

```sh
# in vibefield-splash: the Metal splash against the lab's own window, both appearances (Chrome, xcrun metal)
npm run check:splash:metal
# here: the pins a fresh bake there needs (paste them into SOURCE), then the copies, then the launch still
node apps/ios/scripts/vendor-splash.mjs --pin --from ../vibefield-splash
node apps/ios/scripts/vendor-splash.mjs --from ../vibefield-splash
node apps/ios/scripts/splash-stills.mjs
node apps/ios/scripts/vendor-splash.mjs --check   # the kit's copies against the pins, no checkout needed
```

`FieldSplashTests` hold the Swift runtime to `runtime.js`'s own phases, sizes and uniforms (the bake's
goldens), count the dust and check the rendered alpha before, during and after the tear in both looks.
A Debug build prints the launch's beats as
`[splash] …` lines (the time since the process started, the pipelines, the field's first frame, the home
under it and frame-stable, the splash leaving) and the GPU's time a frame once a second. *Witnessed
2026-11-01 on the iPhone 18 Pro simulator (iOS 27), Debug and Release, both appearances: the icon opens
onto the mark, which holds through the app's start; the field comes up around it 0.08 s after the app's
first view with its pipelines in Metal's cache, 0.26–0.44 s on a fresh install (they compile cold in
0.23–0.38 s there); the home is built under it, the field moving all the while; and the splash leaves at
its floor, the field having stood 1.23 s in every run. Not witnessed on a device:* a phone's cold pipeline compile (76 ms
on an M4, cold), its GPU time a frame (4.3–4.5 ms on an M4 at an iPhone 17 Pro's 1206 × 2622 for the look
as tuned on 2026-11-01, Rows 400, measured with other work running; the simulator's GPU timestamps say nothing), the sRGB-tagged layer on a P3 panel, and a 120 Hz panel at the splash's 60.

This app is deliberately **outside `pnpm verify`** (the gate must not require
Xcode); the commands above are its gate until an iOS lane exists in CI.
No Swift formatter is configured — neither Ghosttea nor Truffle carries one;
the de facto style is 2-space / ~100 col (swift-format defaults). Introducing a
checked tool is a deliberate future event, not an inheritance.

## What is real vs honest-missing (v0)

Real: the full-screen field on Metal (IOS-6 and the IOS-7 catch-up with the
reference's one-ink revision: RFC 005's five drawn states at the locked sizes
— one surface and one ink at the weights of `SwarmWeight`'s ladder in both
themes; the hollow with its dashed rim and comet; the idle body with its
context gauge climbing in weight as it fills; a reply that arrived unseen or
a blocker's own evidence (the tool, the question as asked, the adapter's line)
in the NAME's place behind its mark, the name above it, the body lit blue or
orange from inside in waves; the working body grown by its share of estimated
USD, the burn ladder of up to four flames on RFC 008's absolute scale — one
hollow flame where nothing prices the work, which today's wire is (D-i18) —
the figures and the breathing mark; the project's colour worn by the folder
before the name and nowhere else, dealt by record §02; the open card's body
wearing the phone's one pane as a band and a light, the
physics at 30 Hz blended to the display's rate, drag, tap-and-nudge,
hold-to-create, the arrival curve, VoiceOver elements per body), both themes,
the session card with live status, the mock fleet driving the **same**
snapshot shape and classifier the daemon feed will drive; since IOS-2 the mesh leg: `ghosttea` pinned
`exact: "0.10.1"` (truffle 0.7.12, lockstep with field-native — *corrected
2026-10-17: lockstep no longer holds by version. field-native is at truffle 0.7.19,
and the kit reaches that same code through the path package `.window/truffle`,
because ghosttea's Swift tags still declare truffle exact 0.7.12; see
`VibeFieldKit/Package.swift`* — *corrected again 2026-10-23, the EL8 to ghosttea 0.13.1:
lockstep holds by version once more. The kit pins ghosttea exact 0.13.1 and truffle exact
0.7.19, the same versions field-native and the npm rows name, and `.window/truffle` is
only the dev overlay's link now* — *and again 2026-10-26, the EL8 to ghosttea 0.13.4: the kit
pins ghosttea exact 0.13.4 and truffle exact 0.7.22, which ghosttea 0.13.4 declares too; lockstep
by version still holds* — *and once more 2026-10-26, the EL8 to ghosttea 0.13.5 (the harfrust
shaper): the kit pins ghosttea exact 0.13.5, truffle stays exact 0.7.22, which 0.13.5 declares
too* — *and that evening, the EL8 to ghosttea 0.13.6: the kit pins ghosttea exact 0.13.6, truffle
stays exact 0.7.22, which 0.13.6 declares too* — *and 2026-10-27, the EL8 to ghosttea 0.13.7 with
truffle 0.7.23: the kit pins ghosttea exact 0.13.7 and truffle exact 0.7.23, which 0.13.7 declares
too; lockstep by version holds*), the in-process
Tailscale runtime, kept up by itself while signed in (2026-10-18; a deliberate CONNECT act until then) — since IOS-4i in VibeField's
own truffle namespace, the only one a desktop is visible in — in-app login
(Safari sheet), the online-peer roster, and the mesh chip the bubbles
physically flow around
(`.swarmObstacle()` — the desktop obstacle pattern); and since IOS-3 the
terminal leg — re-footed at **TM-5**: ATTACH is a routed T1 client dialing a
desktop CELL's two doors with a ticket fieldd minted, the cell's own TRF1 into
the Ghosttea Metal surface (no replica, no on-device encode), 602 themes + 4
shader ports in Settings › Terminal (the settings sheet until IOS-10a), and our
own banner. What went with TSP1: the
per-host discovery that put every peer's session on the field as a bubble (the
field's rows are the FOLD's agent runs now), and upstream's reconnect banner
with the connection it described;
IOS-3c gave the write key a home — a per-host Keychain store, ENTER KEY on the
card's invitation, the sheet that took it, the WRITE KEYS settings section — and
TM-3 DELETED all of it on 2026-09-14, TM-5 having already left it unread by any
attach (the right to type is the attach grant's); and since IOS-5a…5e the input card, which is
finished: a composer row over a rail of nine terminal keys, in two modes that
nothing but a tap on `>_` ever changes. Draft holds a local draft — the kit's
own trait set on the field, so no autocorrect, no smart quotes and no
predictive bar — and Send
puts it through as one bracketed paste followed by Enter, an empty draft going
as Enter alone, because "run it" is a real act with nothing left to type. The
other mode hands the keyboard to the terminal itself (the Metal view IS the
`UITextInput`, so it is one `becomeFirstResponder` and the draft waits where it
was), and one sticky Ctrl serves both — tap to arm, again to lock, again to
release — because in that mode the attachment asks the card what the next key
carries and shapes the keyboard's own event with it, so `^C` means the same
thing whichever responder is holding the keys. Every rail key but the mode
toggle opens a fan under a 0.35 s press: ten chords under CTRL, each arrow's far
end, ⇧Tab under `Tab`, and the Meta burst under `Esc`, which says `Meta` on a lit
cap while it is armed. Above the composer is the one row of context — reply chips
derived from the agent feed's own pending permissions, and the paste chip built
on the system paste control so there is no "allow paste" alert, with five lines
or more held back for a review that says what SEND will do — and with the
keyboard down the whole card collapses to that row beside one glass circle. The
composer's other two controls are the mic, which dictates into the DRAFT and
never onto the wire (a misheard word would already be a command down there;
recognition stays on the device where the device supports it, the audio is
streamed and stored nowhere, no transcript is logged), and `+`, which opens
Scan Text, Snippets and Clipboard History; `⋯` at the end of the rail replaces
the system keyboard with three terminal-only pages — Navigate, Shortcuts, Fn —
and `ABC` gives the letters back. The expanded rail holds the mode switch,
Escape, Control, Alt, Shift, and ABC; navigation appears only in the larger pad.
The arrow cluster keeps its spatial arrangement, Backspace and Enter are taller,
and F1–F12 have their own page. Common shell shortcuts lead; Claude, tmux, Emacs,
and Screen profiles are available, with a configurable tmux Control prefix.
These are manually selected terminal-key profiles, independent of the session's
agent identity. The picker reads ComboCatalog's profile data; saved IDs use the
`keypad.` namespace and earlier unqualified selections still resolve.
The native keyboard owns letters, numbers, and symbols. Keypad keys always send
terminal events, preserving any unsent draft. Docked native keyboard measurements
are retained per window size, rather than guessing the keypad height; its hosting
view draws inside that frame without applying another keyboard safe area. The
composer stays mounted when switching input modes, allowing the incoming responder
to take focus without dismissing and reopening the keyboard. Its custom input view
also stays in place until that handoff finishes. The
first ABC switch after rotating an already-open keypad can recalibrate the new
orientation's height; subsequent switches use the measured size. The
Live keypad responder forwards hardware typing and shortcuts through the normal
input sink. All of it answers the reader as well as the
terminal: at accessibility text sizes the rail and the composer step from 44 pt
to 52 pt and their key labels from 13 to 15 (`InputCardMetrics`). Keypad labels
grow from 15 to 17 within the existing keyboard frame. Reduce Motion stops the `+` glyph turning, the mic
breathing and the fan scaling out of its key, leaving the cross-fades that carry
no movement; VoiceOver hears "Control armed" / "Control locked" / "Control
released", "Meta armed for the next key", "Typing into terminal" / "Drafting"
and "Terminal keys" / "System keyboard" at the moment each happens, reads the
rail as one container named "Terminal keys" and the chips as "Replies for the
waiting agent", and is told by a hint what a three-phase Ctrl will do next;
eleven transitions carry a haptic each, the table written out at the top of
`Haptics.swift`; and on an iPad — or a phone on its side — the card caps at
720 pt and centres, because nine equal keys across a 1024 pt inset are buttons
in the middle of the screen rather than keys under a thumb. 331 headless tests.

Honest-missing (each says so on screen where it shows): **the swarm on Metal
has been witnessed on the simulator only** — the lab's every page in both
themes and the live field over the mock — and three numbers are a device's to
give: the five shaders' compile at first use (1,073 ms on the iPhone 17 Pro
simulator, whose compiler is not a phone's; the `.metal`-in-target route is
the move if a device shows it), the feel of 30 Hz physics under a 120 Hz blend
(James's thumb; `physicsHz` is a parameter), and the type at 7 pt on a real
panel. Two of the design's facts have no phone analogue and are recorded as
deltas, not gaps: there are no panes beyond the open card (D-i12), and there
is no hover, so the body's title is its VoiceOver label and the card's
header. The project colour is dealt on this device (D-i13); the same project
can wear a different hue here and on the desktop until a fieldd door carries
the sequence. **The keyboard track is built and none of it has been witnessed
on a device.** IOS-5v re-skinned every
surface of it into the chrome family and changed no behaviour, so every device
gate below is still open and still says the same thing; what the simulator
witnessed of the re-skin is our own pixels in both themes, which is all a
screenshot can ever witness. **The rest of the phone's chrome has moved
since:** the mesh sheet retired into the account corner (IOS-8), and the
settings sheet became Settings › Terminal in the chrome family's voice
(IOS-10a); the session card's header still speaks godview, which is right for
the terminal deck it sits on. Typing is the gate that
proves the whole of it — type into a desktop's session and watch it land — and
it wants a phone, a tailnet and a serving desktop, so it is a device run that no
simulator can stand in for; the same run is what would prove IOS-5b's encodings
(`Ctrl-R` then text, `Ctrl-X Ctrl-S` through a lock, vim's `Esc :q!`, ⇧Tab, a
Meta-arrow tmux binding), IOS-5d's (`|` and `~` from Symbols reaching a shell,
`^B c` opening a tmux window, a snippet with Enter running and one without not),
and that a three-line draft arrives in zsh as one block. A phone holding no key
for a host says so before the tap as well as after, because the session being
shared read-write is a different fact from this device being granted writes, and
conflating them was a review finding; the card is therefore **not on screen at
all** on an attachment this device cannot type into (K-D2) — a rail that cannot
reach a terminal is the disabled affordance D-i6 forbids, and the honest
view-only line already says why. **No chip has been tapped against a real
agent**, for the reason the paragraph below gives. **Dictation has not been
heard**: a headless run has no voice to speak into a simulator and no finger for
the two permission alerts, so nothing about a real transcript, the grants, or
whether recognition stayed on the device is witnessed — what the simulator
witnessed is the face, forced by `-vf-demo-input-dictating`; a device with no
audio input at all reports a zero-channel format, which `installTap` traps on
rather than throws, and that case is guarded and equally unwitnessed. **The `+`
menu ships without Photo, Take Photo and Choose File (K-D6)** and without a
greyed row where they would go: moving a file from this phone to a desktop needs
a mesh verb VibeField does not have — EL2 keeps bytes off the control plane and
no ticketed socket has ever been minted for a phone-to-host file — so the three
text sources ship and the attach half arrives with the verb. **The keypad in
Live rides a hidden responder (K-D5)**: ghosttea's Metal view is `final` and
exposes no input view of its own, so a zero-size `UIKeyInput` takes the keyboard
off it and brings the keypad up in its place; the keys still reach the terminal
through the card's own sink. Since the 2026-11-02 redesign, that responder also
forwards ordinary text, deletion, and hardware shortcuts through the same sink;
Command shortcuts remain in UIKit's responder chain. The keypad's "Record" —
the design's fourth combo entry, which would
capture a sequence off the rail into a new key — is not built. Two shapes of the
design are ours rather than its: a fan opens on the long press and its keys are
TAPPED (the design's slide-and-release wants the fan drawn inside the card's own
hierarchy, which wants the card out of the safe-area inset it lives in), and the
`+` glyph's rotation is decoration we drop rather than replace under Reduce
Motion. **Two of IOS-5e's three accessibility answers cannot be photographed.**
Dynamic Type can: `xcrun simctl ui <id> content_size` drives it and the 52 pt
rail is in the sweep. Reduce Motion has no `simctl` switch at all — it lives in
the simulator's own Settings app — so its branches are witnessed as code paths
and by their tests, and not by a picture. VoiceOver announcements are audible
and therefore photograph as nothing: the words are pinned by
`InputAnnouncementTests` and the posting sites are one line each, but that a
screen reader actually speaks them at the right moment is a device gate like the
rest. Landscape and iPad are witnessed on the simulator through
`-vf-demo-landscape`, because `xcrun simctl` cannot rotate a device and the
alternative was not to look.

Approvals render as facts, never as buttons, until the approvals track lands.

**The agent feed is the daemon's since IOS-4b.** `FieldLink` (in `FieldMesh`)
is the join: the mesh node → `field.devices.v1`, which names every desktop and
carries its `productEndpoint.url` → one `FieldProductClient` per desktop that
has one, `system.hello` with no token (WhoIs is the grant) → the board, from
the HOME's `agent.subscribe {projection: "remote", scope: "mesh"}` (PG-3e): the
home's window row for row, every desktop's rows on their own chains, routed by
the home. *Corrected 2026-11-02 (PG-3e, the review's [17]): this said the board
came from `field.agents.v1` where the floor publishes it and over
`agent.subscribe {projection: "field", minIntervalMs: 250}` where it does not,
§5's hybrid with the store winning where it had a live slice, and that rows past
their slice's `expiresAt` stopped drawing. The store leg retired at DS-D14 and
the field ask with PG-3e (C7, C12).* `MockAgentField` has retired
from the live path and runs only behind `-vf-demo-fleet` and the lab, because a
preview that cannot be told from a daemon is the demo path the corpus forbids —
so **a phone with no mesh now shows an empty field**, which is a real answer
rather than a missing feature, and the mesh chip is what says why.

**The chips are witnessed on the fixture only, and that is a fact about the feed
rather than about the chips (IOS-5c).** A reply chip is derived from the card
bubble's own pending permissions (`AgentFacet.permissions`), and only an AGENT
bubble carries those. This was written when the bubbles this phone could attach
to were remote TERMINALS discovered over the mesh, which carry no agent facet
and so derive no chips. **TM-5 moved the ground:** the field's rows are the
fold's AGENT runs and an attach goes through the join, so the two halves now
meet on the same bubble — a live agent with permissions pending and a terminal
to answer in. What is still unwitnessed is that pairing on a real desktop, which
is Phase 0's; `-vf-demo-input-chips` remains the only place the row renders
here, and this paragraph is the disclaimer until a live run replaces it. Structured approvals — codex,
grok and acp, which resolve over a product API instead of by typing — are
**absent** rather than inert for as long as that API does not exist
(`thinking-ar-agent-plane.md` §7); the card's "approve at the desktop" line stands
in their place. The design's password-prompt chip is not buildable here at all: it
wants the last row's TEXT, and a frame reaches this phone as bytes only the Metal
renderer can read.

Vendor glyph geometry: LobeHub Lobe Icons v5.14.0 (MIT), the set the desktop
godview embeds.

### Files picker witness (FS-2)

The DEBUG flags `-vf-demo-workspace=roots`, `folder`, `new`, `launch`, `refused`, `spawning`, and `offline`
mount the shipping sheets over mirrored contract fixtures. They do not launch
an agent. Run them through `simctl launch` for headless screenshots.

For the optional real worker test, start
`node --import ./packages/contracts/node_modules/tsx/dist/loader.mjs packages/fieldd/test/fixtures/ios-workspace.ts`
from the repository root, then run the package tests above. The fixture writes
its ephemeral loopback endpoints to `/private/tmp/vibefield-fs2-loopback.json`
(mode 0600). `WorkspaceLoopbackTests` walks a temporary tree, copies the exact
answered path and spawns `/bin/cat` through real fieldd and the native PTY.
Its authentication bridge supplies a minted renderer participant; this is
not a tailnet or on-device witness. Stop the fixture afterward (SIGTERM cleans
its daemons, temporary files and endpoint file). Without that file the row is
explicitly disabled; fixture-only tests always run.
