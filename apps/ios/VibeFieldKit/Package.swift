// swift-tools-version: 6.0
// VibeFieldKit — all product code for the VibeField iOS companion.
// The Xcode project at ../VibeField.xcodeproj is a thin composition shell;
// features, design tokens, physics, and domain logic live here as library
// targets so they stay testable without a simulator where possible and the
// pbxproj never grows source references.
import PackageDescription

// RD-3 (thinking-release-deps.md §2/§3, RD-D6) — truffle's Swift coordinate in each shape, as ONE rendered line.
// `truffleRelease` is written by `node scripts/siblings.mjs` from siblings.lock.json's truffle `release.swift`, never
// by hand. While it is nil the dependency is the RFC 025 window's path package (`.window/truffle`), exactly as before;
// once a ghosttea Swift release pins the same truffle (G28) the lock records the version, `render --prod` writes it
// here and the committed shape is that exact version (recorded 2026-10-23 at ghosttea 0.13.1: "0.7.19"; 2026-10-25,
// the EL8 to ghosttea 0.13.4: "0.7.22", which ghosttea #85 declares too; 2026-10-27, the EL8 to ghosttea 0.13.7: "0.7.23",
// which 0.13.7 declares too; it STAYS "0.7.23" at the truffle 0.7.24 split of 2026-10-27, decided (a): ghosttea 0.13.7
// declares it exact, 0.7.24 changes no Swift, and the cargo plane and the npm sidecars moved alone). The dev overlay (`pnpm siblings use truffle`) renders this line
// nil again — the file then shows modified, the one-line diff being the overlay's own evidence — and `use --none`
// renders the lock's value back. The line itself, not a file this manifest reads and not the environment: SwiftPM
// caches a manifest's evaluation keyed on its contents plus its environment, never a file it reads, so a file flips
// nothing until the cache misses, and Xcode's GUI evaluates with a fixed environment (§3, measured 2026-10-15).
// EL8 2026-11-02: Ghosttea 0.14.0 and Swift Truffle 0.7.26 publish canonical DNS metadata.
// Desktop Rust/core and npm sidecars retain 0.7.24; this Swift dependency has no sidecar.
// *2026-11-07 (the Drive's EL8-TRUFFLE):* the desktop core and sidecars moved to 0.7.27; this line stays 0.7.26,
// which ghosttea 0.14.0 declares exact, until a ghosttea declares 0.7.27.
// *2026-11-12 (the EL8 to ghosttea 0.15.0, libghostty-vt 1.0):* it still stays 0.7.26, which 0.15.0 declares exact too.
// *2026-11-18 (the EL8 to ghosttea 0.16.0):* it still stays 0.7.26, which 0.16.0 declares exact too.
// *2026-11-21 (the EL8 to ghosttea 0.16.1):* it moves to 0.7.29, which 0.16.1 declares exact (ghosttea #109); the
// desktop's core and sidecars stay 0.7.28.
// Ghosttea 0.16.4 and VibeFieldKit both require Truffle 0.8.0.
let truffleRelease: Version? = "0.8.0"
let truffleDependency: Package.Dependency =
  if let release = truffleRelease {
    .package(url: "https://github.com/vibecook-dev/truffle.git", exact: release)
  } else {
    .package(path: ".window/truffle")
  }

// The EL8 to ghosttea 0.13.1 (2026-10-22/23) — ghosttea's Swift coordinate as the same kind of rendered line, written from
// siblings.lock.json's ghosttea `release.swift`, never by hand: the exact tag in the committed shape, and the checkout
// (`../ghosttea-0.11.2`, reached through `.window/ghosttea` so the path package keeps the package's own identity, as
// `.window/truffle` does) while `pnpm siblings use ghosttea` renders it nil.
let ghostteaRelease: Version? = "0.16.4"
let ghostteaDependency: Package.Dependency =
  if let release = ghostteaRelease {
    .package(url: "https://github.com/vibecook-dev/ghosttea.git", exact: release)
  } else {
    .package(path: ".window/ghosttea")
  }

// SP-7b D6, the EL8 to rosetta 0.1.5 (2026-11-08): rosetta's Swift client (`RosettaClient`, `clients/swift`, the
// root manifest RO-39 added) as the same kind of rendered line, written from siblings.lock.json's rosetta
// `release.swift`, never by hand. Its tag is the revision rosettad is built from and the npm rows were
// published from (RD-5a: rosettad and its clients never name two revisions); `pnpm siblings use rosetta` renders
// it nil, and the path package is `../rosetta-pin` through `.window/rosetta`.
// (Corrected 2026-11-30, the EL8 to rosetta 0.1.12's Swift plane: from 2026-11-14 to that day the row named 0.1.6
// while rosettad and the npm rows moved on to 0.1.7 … 0.1.12, none of 0.1.7 to 0.1.11 changing a Swift path: the
// split, DECISIONS RD. 0.1.12 changes the Swift client, and the three name one revision again.)
// (2026-12-04, the EL8 to rosetta 0.1.13's Swift plane: 0.1.13 changes no Swift path over 0.1.12, so the kit reads
// nothing new; the row moves so that rosettad, the npm rows and the kit name one revision, v0.1.13 = a9f256ac8.)
// Rosetta 0.1.14 (3e9677292) matches the managed History daemon.
// (2026-12-17, the EL8 to rosetta 0.1.15's Swift plane: 0.1.15 changes no Swift path over 0.1.14, so the kit reads
// nothing new; the row moves so that rosettad, the npm rows and the kit name one revision, v0.1.15 = 6dc921dc2.)
// (2026-12-19, the EL8 to rosetta 0.1.16's Swift plane: 0.1.16 changes no Swift path over 0.1.15 either, so the
// kit again reads nothing new; the row moves for the same reason, v0.1.16 = ad8258adf.)
// (2026-12-23, the EL8 to rosetta 0.1.17's Swift plane: 0.1.17 changes no Swift source over 0.1.16, only a golden test
// that now reads `usage_moved` by its tag, so the kit reads nothing new; the row moves so that rosettad, the npm rows
// and the kit name one revision, v0.1.17 = 85b1f4a10.)
let rosettaRelease: Version? = "0.1.17"
let rosettaDependency: Package.Dependency =
  if let release = rosettaRelease {
    .package(url: "https://github.com/vibefield/rosetta.git", exact: release)
  } else {
    .package(path: ".window/rosetta")
  }

let package = Package(
  name: "VibeFieldKit",
  platforms: [
    // Floor matches the pinned TailscaleKit binary the Ghosttea/Truffle stack
    // requires (GhostteaApp README); raising it later is a deliberate event.
    .iOS("18.1")
  ],
  products: [
    .library(name: "FieldDesign", targets: ["FieldDesign"]),
    .library(name: "SwarmPhysics", targets: ["SwarmPhysics"]),
    .library(name: "FieldAgents", targets: ["FieldAgents"]),
    .library(name: "FieldProduct", targets: ["FieldProduct"]),
    .library(name: "FieldWeb", targets: ["FieldWeb"]),
    .library(name: "FieldMesh", targets: ["FieldMesh"]),
    .library(name: "FieldTerminal", targets: ["FieldTerminal"]),
    .library(name: "FieldRoutedTerminal", targets: ["FieldRoutedTerminal"]),
    .library(name: "FieldFreeway", targets: ["FieldFreeway"]),
    .library(name: "FieldInput", targets: ["FieldInput"]),
    .library(name: "FieldSwarm", targets: ["FieldSwarm"]),
    .library(name: "FieldSplash", targets: ["FieldSplash"]),
    .library(name: "FieldLock", targets: ["FieldLock"]),
    .library(name: "FieldHome", targets: ["FieldHome"]),
    .library(name: "FieldHistory", targets: ["FieldHistory"]),
    .library(name: "FieldWorkspace", targets: ["FieldWorkspace"]),
    .library(name: "FieldSettings", targets: ["FieldSettings"]),
  ],
  dependencies: [
    // The Ghosttea Apple stack — the terminal RENDERER (FieldTerminal's three products). Exact pin, EL8: a bump is
    // a deliberate upgrade event, moved with field-native's ghosttea and the npm rows, and rendered from the lock
    // (`ghostteaDependency`, above).
    //
    // **RETIRED 2026-10-22 (the EL8 to 0.13.1): the rationale for `exact: "0.10.1"` that stood here.** It read:
    // 0.10.0 was THE meeting point — the TC petition bump (2026-08-18) moved every desktop plane to it when G15–G21
    // landed upstream in one release, its resolved revision 43361e53 the commit every published 0.10.0 artifact was
    // built from — and 0.10.1 (ad97fdb, 2026-08-18) carried G13's Windows env-strip fix with no Apple-plane delta,
    // moving "for the one-version law". Its TM-5 erratum (2026-09-14) stays true: this kit takes no
    // `GhostteaTruffle`, and the pin's whole job is the renderer. The row then stayed at 0.10.1 while the desktop
    // planes moved through 0.11.0, 0.11.1 and 0.12.0; the comment recorded no reason for that, so this note states
    // none. At 0.13.1 the one-version law holds on this plane again: v0.13.0's manifest first declared truffle
    // exact 0.7.19, the version VibeField's truffle-core pins (G28), and v0.13.1's still does. The Swift API delta from 0.10.1 is additive
    // with defaults (light adaptation, minimum contrast, the TRF1 style palette), and this kit's sources name none of
    // the changed symbols. 0.13.1 also CARRIES 0.10.2's two Swift-only APIs (`focusesInputOnScroll`,
    // `gridAlignment`, forward-ported from the 0.10 line), which this kit does not use yet.
    ghostteaDependency,
    // Truffle, DIRECTLY since TM-5 — declared here instead of arriving
    // transitively through `GhostteaTruffle`.
    //
    // The phone's node was always truffle's (`MeshNode.startTailscale`,
    // `MeshConfiguration`, `Peer`, `MeshPhase`); what ghosttea's product added
    // was the TSP1 attach path, which retired with the protocol. Dropping the
    // product from `FieldMesh` therefore drops the only row that was carrying
    // truffle into this graph, so the dependency has to be stated rather than
    // inherited. EL8 binds it to field-native's `truffle-core`: two planes, ONE
    // revision, and the manifests are the authority for the number.
    //
    // **ERRATUM (2026-09-16).** The sentence that stood here — "EL8 unchanged:
    // `0.7.12` is field-native's `truffle-core` pin and the revision
    // `Package.resolved` already carries" — described a state this file did not
    // have: the RFC 025 petition window had moved the Rust pin to `=0.7.13` and
    // taken this row to a PATH package reached through `.window/truffle`, and a
    // path package records no revision, so `Package.resolved` carried no truffle
    // row at all. The rule the sentence stated was intact throughout; its
    // numbers were not.
    //
    // **THIS PLANE CLOSED ON 2026-10-23 (the EL8 to ghosttea 0.13.1 — G28's exit).** ghosttea v0.13.1 (ee3b721e)
    // declares `let truffleVersion: Version = "0.7.19"`, the crate's pin, so the forward jaw of the vice recorded below
    // opened. siblings.lock.json records truffle's `release.swift` = "0.7.19", `render --prod` writes `truffleRelease`
    // above, and this row is the exact URL package at 0.7.19, which ghosttea's own exact declaration now agrees with.
    // `Package.resolved` carries a truffle row (0.7.19, 1218b64) for the first time since 2026-09-16. `.window/truffle`
    // stays, as the dev overlay's link (`pnpm siblings use truffle`, thinking-release-deps.md §12/§13): with
    // `../truffle-rfc025` absent it dangles, and it is read only while that overlay stands, so this plane needs no
    // truffle checkout to build. What follows is the vice as it stood, kept for its measurements.
    //
    // **THE WINDOW CLOSED ON 2026-09-16 (UA-P-X) — BUT NOT ON THIS PLANE.**
    // truffle 0.7.14 published RFC 025's login-scoped nodes (tag `v0.7.14`,
    // commit 9f0d6287), and cargo and npm both took it, then moved together
    // again to 0.7.19 on 2026-10-17 (the truffle bump): `truffle-core` is a
    // registry pin and apps/desktop installs the 0.7.19 sidecars, which speak
    // protocol 8. This row could not follow, and the reason is a VICE, not a
    // choice — both ways out are closed, each measured rather than assumed.
    //
    // Forward to 0.7.14 is UNSATISFIABLE. `ghosttea` declares
    // `.package(url: truffleRepository, exact: "0.7.12")` of its own, and every
    // published ghosttea Swift tag through v0.11.1 still reads
    // `let truffleVersion: Version = "0.7.12"` (checked at v0.10.1, v0.11.0 and
    // v0.11.1). Two EXACT requirements at different versions cannot both hold:
    //
    //     error: Dependencies could not be resolved because root depends on
    //     'truffle' 0.7.14. 'truffle' 0.7.12 is required because 'ghosttea'
    //     0.10.1 depends on 'truffle' 0.7.12 and root depends on 'ghosttea'
    //     0.10.1.
    //
    // Back to the released 0.7.12 DOES resolve — and then does not COMPILE,
    // because UA-P-5a (`77a771c7`) taught this kit the login API that shipped in
    // RFC 025 and exists in no 0.7.12:
    //
    //     FieldTruffleRuntime.swift:91: value of type 'MeshConfiguration' has no
    //       member 'loginAllow'
    //     FieldTruffleRuntime.swift:135: extra argument 'loginAllow' in call
    //     FieldTruffleRuntime.swift:143,179: 'MeshNode' has no member 'loginName'
    //     FieldTruffleRuntime.swift:157: 'MeshNode' has no member 'loginAllow'
    //     FieldStoreDoors+Mesh.swift:140: 'Peer' has no member 'loginName'
    //
    // At the 0.7.19 pin the vice holds in the same shape: forward to
    // `exact: "0.7.19"` is unsatisfiable, because ghosttea's newest Swift tag
    // (v0.12.0), its pinned 218e11f and this kit's `exact: "0.10.1"` all still
    // declare `let truffleVersion: Version = "0.7.12"`.
    //
    // So the path package STAYS until the one thing that can free it lands: a
    // ghosttea Swift release whose `truffleVersion` is the crate's pin, 0.7.19
    // (a later pin needs a matching later release), and `truffleRelease` stays
    // nil until it does. That is GT-4's cargo conflict in the other direction
    // and it resolves upstream the same way — nothing in this repo can do it.
    // Filed as the Apple plane's exit precondition; the root Cargo.toml's
    // closure note names it too.
    //
    // What the window's remaining half still is, and why it is shaped this way:
    // a path package's identity is its DIRECTORY NAME, so reaching the checkout
    // through a symlink named `truffle` is what lets this root-local package
    // OVERRIDE ghosttea's remote edge — pointed straight at `../truffle-rfc025`
    // the graph gets two packages and SwiftPM refuses ("multiple similar targets
    // 'TailscaleKit', 'Truffle', … appear in package 'truffle-rfc025' and
    // 'truffle'"). A path package records no revision, so `Package.resolved`
    // carries NO truffle row while this stands; that absence is the window's
    // shape, not a missing pin, and siblings.lock.json's SHA is the pin. SwiftPM
    // warns about the URL-vs-path identity conflict on every resolve and says it
    // will one day be an error — that warning is the cost of the override.
    //
    // The checkout this reads is the RELEASED code, not a pre-release:
    // siblings.lock.json pins `../truffle-rfc025` at 1218b64, the commit tagged
    // `truffle-v0.7.19` (an EL8 event — and the one sibling pin that raises no
    // unpushed-revision warning, because it IS a published tag). So all three
    // planes read 0.7.19; this one just reaches it through a path package
    // instead of a version, because ghosttea's exact pin will not let a version
    // through. That is the whole residue of the window, and the ghosttea release
    // is what ends it. (RD-3: the row is `truffleDependency`, above — the path package while `truffleRelease` is
    // nil, in the committed dev shape and under the overlay; the exact release once the lock records one.)
    //
    // Under this plane, 0.7.19's `apple/Sources` and `Package.swift` products
    // are byte-identical to 0.7.14's; only TailscaleKit's binary target differs
    // (`ts1.104.1-go1.27.2`, checksum `f8a61a74…`), so the kit downloads a new
    // xcframework, which only a run on a phone exercises.
    truffleDependency,
    // rosetta's Swift client, for FieldHistory's direct History read (SP-7b's 7b-2).
    rosettaDependency,
  ],
  targets: [
    // Design tokens and shared chrome — the godview monochrome language.
    // The chrome's glyph set rides as template SVGs (DESIGN.md §13; generated by
    // tooling/glyphs from the same drawings the desktop draws).
    .target(name: "FieldDesign", resources: [.process("Resources")]),
    // Matter.js-parity 2D solver for the bubble field. Pure Swift, no UI
    // imports, deterministic under an injected RNG — unit-tested headless.
    .target(name: "SwarmPhysics"),
    // Agent domain: chopsticks-shaped state, status classification, identity
    // color, and the scripted mock fleet that stands in for the daemon feed.
    .target(name: "FieldAgents", dependencies: ["SwarmPhysics"]),
    // The product-API client (IOS-4a, H-D3): JSON-RPC 2.0 over one WebSocket
    // to a desktop's capability URL, the tolerant readers for the shapes the
    // phone reads, and the subscription state machine. No UI and NO Ghosttea
    // product — the wall is the manifest's, not a habit: this target is what
    // the phone knows about fieldd, and the mesh leg below depends on IT for
    // the wire shapes rather than the other way round.
    .target(name: "FieldProduct"),
    // SP-4b/4c — the phone web host (cp-landing, 2026-11-13): an app's origin, where its page may go, MA-L7 as a
    // content rule list, and the host itself, which compiles only under DEBUG or VF_WEB_RELAY (item 373: SP-4d's
    // land adds that define). FieldProduct for the wire's root-URL rule and its declared hosts.
    .target(name: "FieldWeb", dependencies: ["FieldProduct"]),
    .testTarget(name: "FieldWebTests", dependencies: ["FieldWeb"], exclude: ["Host/make-rig-identity.sh"]),
    // The mesh leg: the in-process Truffle/Tailscale runtime, login flow, peer
    // roster (IOS-2), the synced stores and the product-door join (IOS-4b).
    //
    // NO Ghosttea product since TM-5. It held one for exactly one reason — the
    // TSP1 peer directory and dialer the old attach path used — and the attach
    // is a routed T1 client now. What the mesh leg needs is truffle's node, so
    // truffle is what it names.
    .target(
      name: "FieldMesh",
      dependencies: [
        "FieldDesign",
        "FieldAgents",
        "FieldProduct",
        // F1 — the freeway link's byte stream is a raw dial of the node's, made here
        "FieldFreeway",
        .product(name: "Truffle", package: "truffle"),
        .product(name: "TruffleTailscale", package: "truffle"),
      ],
      // PG-3a's WITNESS remote board (`agent-remote-mesh-open.witness.json`),
      // byte for byte, so `-vf-demo-field-slice` draws the swarm over
      // REAL-shaped rows through the real home path and the real fold (PG-3e;
      // corrected 2026-11-02: from DS-8 it was the contracts' golden FIELD mesh
      // board, `agent-mesh-open.valid.json`, and before that the golden
      // `field.agents.v1` slice until DS-D14 retired that reader). Only DEBUG
      // code reads it (`FieldLink.goldenFixture`); resources are not
      // conditional, so ~10 KB of inert JSON rides along in Release, which is
      // the price of a screenshot gate with provenance.
      resources: [.copy("Fixtures")]
    ),
    // The terminal leg (IOS-3, re-footed at TM-5): everything that knows
    // Ghosttea's RENDERER exists — appearance → presentation config, the
    // attachment, the frame sink, the Metal surface. Kept apart from FieldHome
    // so the card composes a terminal without the field learning how one works.
    //
    // `GhostteaTruffle` left at TM-5 with the TSP1 lifecycle it was here for
    // (the peer directory, the compact dialer, the replica sink, the banner
    // presenter). What remains of Ghosttea in this target is the RENDERER and
    // nothing else; the wire is `FieldRoutedTerminal`'s, and `FieldProduct` is
    // named for the one type a ticket arrives as (`JSONValue`) — which is what
    // lets the composition layer hand one over without either side importing
    // the other's vocabulary.
    .target(
      name: "FieldTerminal",
      dependencies: [
        "FieldDesign",
        "FieldProduct",
        "FieldRoutedTerminal",
        .product(name: "GhostteaTerminal", package: "ghosttea"),
        .product(name: "GhostteaCore", package: "ghosttea"),
        .product(name: "GhostteaAppearance", package: "ghosttea"),
      ]
    ),
    // The ROUTED T1 client (TM-4): the phone's half of the terminal pipeline —
    // two `URLSessionWebSocketTask` legs to one cell's doors, the grant-carrying
    // handshake, per-session activation, byte credits, the presentation envelope
    // and its transfers. It takes FieldProduct for the tolerant-reader
    // vocabulary (`JSONValue`/`WireObject`) and NOTHING else: no Ghosttea
    // product, no design kit, no mesh. That is the manifest enforcing TM-D4 —
    // this code is written to move upstream into GhostteaKit as the third
    // routed-client core (petition G27), and the two FieldProduct types are the
    // whole of what such a move would have to take or replace.
    .target(name: "FieldRoutedTerminal", dependencies: ["FieldProduct"]),
    // The FREEWAY (F1, draft/thinking-freeway.md v0.3): the phone's one link to a desktop — a
    // WebSocket of VibeField's own over a raw tailnet stream (`MeshNode.dial`, FW-DF-11), its frame
    // codec, and the link that multiplexes the terminal legs and the host's tickets onto it. It
    // takes FieldProduct for the tolerant-reader vocabulary and FieldRoutedTerminal for the one
    // seam a leg rides (`RoutedLegTransport`) — never the other way round: the routed client stays
    // free to move upstream knowing nothing of the freeway. The byte stream is a protocol here, and
    // the mesh leg hands it a dialed connection, so truffle stays FieldMesh's to import.
    .target(name: "FieldFreeway", dependencies: ["FieldProduct", "FieldRoutedTerminal"]),
    // The input card (IOS-5a): the composer, the rail, the latch — K-D1's own
    // target rather than more of FieldHome. The IOS-3 review's finding was that
    // every serious bug it found lived in the one module with no test target,
    // and a keyboard is state machines all the way down (a latch, two modes,
    // two first responders). It takes FieldTerminal for the KEYSTROKE
    // VOCABULARY ONLY and lists no Ghosttea product, which is what makes
    // "the card composes a terminal without knowing how one works" a fact the
    // manifest enforces rather than a habit.
    .target(name: "FieldInput", dependencies: ["FieldDesign", "FieldAgents", "FieldTerminal"]),
    // The swarm on Metal (IOS-6c, D-i11): the renderer — a transcription of
    // the reference's WebGPU swarm (puppeteer `packages/views`, RFC 005) —
    // its glyph and mark atlases, the stage that drives it from the physics,
    // the SwiftUI face the home screen mounts, and the design lab behind
    // `-vf-swarm-lab`. The six shaders ride as resources and compile at first
    // use (D-i14); the mark atlas is the reference's own png, byte for byte.
    // Takes FieldAgents for the body model and SwarmPhysics for the world and
    // names no Ghosttea product: the field knows nothing of terminals.
    .target(
      name: "FieldSwarm",
      dependencies: ["FieldDesign", "SwarmPhysics", "FieldAgents"],
      resources: [.copy("Shaders"), .copy("Resources/marks.png")],
      linkerSettings: [.linkedFramework("Metal"), .linkedFramework("MetalKit")]
    ),
    // The phone's splash (DESIGN.md §8 "The phone's splash"): vibefield-splash's iPhone look —
    // Wormhole · Obsidian by night, Obsidian Light by day — drawn natively from its Metal bake,
    // which apps/ios/scripts/vendor-splash.mjs vendors into `Splash/` at a pin (the shaders and the
    // numbers generated, the runtime the splash project's own source; never edited here), and the
    // gate that stands it over the home at launch. Unlike the swarm's shaders (D-i14) these are
    // compiled with the app into the target's default.metallib: a splash is the one surface that
    // cannot wait for a compile at first use. It names no other kit target but the design tokens.
    .target(
      name: "FieldSplash",
      dependencies: ["FieldDesign"],
      resources: [.process("Splash/SplashShaders.metal")],
      linkerSettings: [.linkedFramework("Metal"), .linkedFramework("QuartzCore")]
    ),
    // The splash's runtime held to runtime.js's own phases, sizes and uniforms (the bake's
    // `clock.json`, vendored with the splash at its pin, which `pnpm check:ios-fixtures` holds it to:
    // no contracts directory carries it), and both looks drawn on this device's GPU, the dust among them.
    .testTarget(name: "FieldSplashTests", dependencies: ["FieldSplash"], resources: [.copy("Fixtures")]),
    // Item 362 (R2, decided 2026-11-12) — a spark's words drawn (`ChatMarkdownView`,
    // `ChatInk`), moved out of FieldHome so the History tab can draw a recorded reply with the same view: FieldHome
    // depends on FieldHistory, so History could not reach them where they stood.
    .target(name: "FieldMarkdown", dependencies: ["FieldDesign", "FieldProduct"]),
    // The History tab (IOS-9b, H-D4): the ledger, a project, a session's
    // document and search — chrome family only, over VALUES (`HistoryCorpus`)
    // that today only the mock fills (`-vf-mock`) and the index reads will.
    // Takes FieldDesign for the tokens and FieldAgents for the dealt project
    // colour; names no mesh and no Ghosttea product, so the tab's decisions
    // (`FieldHistoryModel`) test without a simulator.
    // SP-6 — the reads over a desktop's door (`HistoryDesktopReader`) take
    // FieldProduct for the client's two verbs and the tolerant readers; the
    // contracts' goldens under `Fixtures/` feed `-vf-demo-history-door`, the
    // real reads over an in-process door (byte-identical copies, the gate
    // keeps the word "copy" true). Still no mesh and no Ghosttea product.
    .target(
      name: "FieldHistory",
      dependencies: [
        "FieldDesign",
        "FieldAgents",
        "FieldProduct",
        "FieldMarkdown",
        // SP-7b D6 — the session read by grant, over the netstack the composition injects (7b-2)
        .product(name: "RosettaClient", package: "rosetta"),
      ],
      resources: [.copy("Fixtures")]
    ),
    // The home screen: the field's composition, bubble chrome, session card —
    // and since IOS-9a the tab bar the two views stand under.
    .target(name: "FieldWorkspace", dependencies: ["FieldProduct", "FieldDesign"], resources: [.copy("Fixtures")]),
    // PJ-7 — the witness runs the phone's own History reader beside the launch
    // sheet, so the test target takes FieldHistory too (test-only).
    .testTarget(
      name: "FieldWorkspaceTests", dependencies: ["FieldWorkspace", "FieldProduct", "FieldHistory"],
      resources: [.copy("Fixtures")]),
    // IOS-10a — the phone's Settings: a sheet headed by you, your desktops as
    // glances, this phone's own preferences. It draws what FieldHome hands it
    // (`SettingsAccount`) and asks nothing of the mesh, so it takes no mesh
    // product; FieldTerminal is here for its Terminal page.
    // WI-3 — and its Lock page, which reads and changes the lock (FieldLock).
    .target(name: "FieldSettings", dependencies: ["FieldDesign", "FieldTerminal", "FieldLock"]),
    // IOS-13a — Fixtures holds a trimmed copy of L5's acknowledgements (`acknowledgements-l5.lane.json`), which the
    // acknowledgements reader is tested against
    .testTarget(
      name: "FieldSettingsTests", dependencies: ["FieldSettings", "FieldDesign"], resources: [.copy("Fixtures")]),
    // WI-3 — the lock (DESIGN.md §9 "The lock"; WI-D3…D7, WI-L5…L7): its rules and its words, over
    // LocalAuthentication's `.deviceOwnerAuthentication`, so the passcode is iOS's own fallback. No UI and no mesh:
    // the curtain that draws it is FieldHome's, so every rule (the time away, the cover, the ask before a change,
    // the stand-down) tests without a simulator, against its own clock and a fake ask.
    .target(name: "FieldLock"),
    .testTarget(name: "FieldLockTests", dependencies: ["FieldLock"]),
    .target(
      name: "FieldHome",
      dependencies: [
        "FieldDesign", "SwarmPhysics", "FieldAgents", "FieldMesh", "FieldTerminal", "FieldInput",
        "FieldWeb",
        "FieldSwarm", "FieldHistory", "FieldWorkspace", "FieldProduct", "FieldFreeway",
        "FieldRoutedTerminal", "FieldSettings", "FieldSplash", "FieldLock", "FieldMarkdown",
      ],
      // IOS-12b — `Fixtures`: the contracts' own sparks and needs lists, which Chat's demo door answers under
      // `-vf-mock` (`ChatFixtureDoor`, DEBUG only); `pnpm check:ios-fixtures` keeps them byte for byte.
      resources: [.process("Resources"), .copy("Fixtures")]
    ),
    .testTarget(name: "SwarmPhysicsTests", dependencies: ["SwarmPhysics"]),
    // The face (IOS-8a, DESIGN.md §2.8): the deal, the hash, the tilt and the
    // edge pinned to goldens computed from the contracts' own TypeScript, and
    // the die-cut witnessed on pixels.
    .testTarget(
      name: "FieldDesignTests",
      dependencies: ["FieldDesign"],
      // IOS-8f — the contracts' face-deal vector, copied in (EL9 on the third plane): the deck, the hash and the
      // deal the desktop computes are the ones these read. `pnpm check:ios-fixtures` keeps the word "copy" true.
      // IOS-12a — beside it the design kit's spark-DNA golden, which the phone's spark face is held to (IOS-12b).
      resources: [.copy("Fixtures")]
    ),
    .testTarget(
      name: "FieldAgentsTests",
      dependencies: ["FieldAgents"],
      // PJ-7 — the project ink's golden table, the design kit's OWN bytes
      // (`packages/design-kit/fixtures`), which the TypeScript test reads too.
      // `pnpm check:ios-fixtures` keeps the word "copy" true.
      resources: [.copy("Fixtures")]
    ),
    .testTarget(
      name: "FieldProductTests",
      dependencies: ["FieldProduct"],
      // The contracts' OWN goldens, copied in (EL9 on the third side): the
      // bytes the TypeScript tests parse are the bytes these tests parse.
      resources: [.copy("Fixtures")]
    ),
    .testTarget(
      name: "FieldRoutedTerminalTests",
      dependencies: ["FieldRoutedTerminal"],
      // The contracts' OWN goldens, copied in (EL9 on the third side): the bytes
      // the TypeScript tests parse and the Rust cell's fixture tests parse are
      // the bytes these tests parse. `pnpm check:ios-fixtures` is what keeps the
      // word "copy" true.
      resources: [.copy("Fixtures")]
    ),
    .testTarget(
      name: "FieldFreewayTests",
      dependencies: ["FieldFreeway", "FieldProduct", "FieldRoutedTerminal"],
      // The contracts' OWN frame vector, copied in (EL9 on the third side): the bytes the
      // TypeScript tests and the host's `freeway::frame` tests decode are the bytes these do.
      // `pnpm check:ios-fixtures` keeps the word "copy" true.
      resources: [.copy("Fixtures")]
    ),
    .testTarget(
      name: "FieldMeshTests",
      dependencies: ["FieldMesh"],
      // UA-P-5 — the contracts' OWN goldens, copied in (EL9 on the third
      // side). The store bus is live again on a gated node, so the slice
      // readers this target drives sit on a wire seam once more — and a reader
      // pinned by JSON a lane typed out by hand is pinned to that lane's idea
      // of the shape. `pnpm check:ios-fixtures` keeps the word "copy" true.
      resources: [.copy("Fixtures")]
    ),
    .testTarget(
      name: "FieldTerminalTests",
      dependencies: ["FieldTerminal", "FieldRoutedTerminal"],
      // TM-5's witness needs two kinds of bytes. `tp-remote-open-ticket.valid`
      // is the contracts' OWN golden, copied in (EL9 on the third side) and
      // kept byte-identical by `pnpm check:ios-fixtures`; `trf1-frames.lane` is
      // a LANE fixture — two real frames from the repo's terminal-perf corpus,
      // which no contracts directory carries and the gate therefore ignores.
      resources: [.copy("Fixtures")]
    ),
    .testTarget(name: "FieldInputTests", dependencies: ["FieldInput"]),
    .testTarget(
      name: "FieldSwarmTests",
      dependencies: ["FieldSwarm"],
      // AC-5 — the contracts' OWN catalog golden, copied in (EL9 on the third
      // side): the mark atlas is held to the agents the catalog decides on,
      // not to a roster of its own. `pnpm check:ios-fixtures` keeps the word
      // "copy" true.
      resources: [.copy("Fixtures")]
    ),
    // The home screen's DECISIONS, which is all of it that is testable without
    // a simulator — and, until this target existed, all of it that was
    // untested: the integrator carried three state-machine bugs (the parked
    // poll, the card's ended face, the double attach) that no other target
    // could have caught.
    //
    // PG-4s — and the Godview views' bundle (PG-5…8): PG-3a's witness, which every view suite replays, the toolkit's
    // golden (`phone-toolkit.golden.json`) and one golden per view (`phone-<view>.golden.json`), copied in byte for
    // byte; `pnpm check:ios-fixtures` keeps the word true.
    .testTarget(
      name: "FieldHomeTests",
      dependencies: ["FieldHome"],
      resources: [.copy("Fixtures")]
    ),
    // The History tab's DECISIONS (H-D4): ranking, the scope line, the search's
    // matching and counts, where a hit lands, the stepper's ring.
    .testTarget(
      name: "FieldHistoryTests",
      dependencies: [
        "FieldHistory", "FieldProduct", "FieldMarkdown",
        // SP-7b's 7b-2b — the direct reader's tests script rosetta's socket seam
        .product(name: "RosettaClient", package: "rosetta"),
      ],
      // SP-6 — the contracts' OWN goldens, copied in (EL9 on the third side):
      // the fold reads the same bytes the TypeScript tests parse.
      resources: [.copy("Fixtures")]
    ),
  ]
)
