// Playground states (plugin spec §24.2 "every state render fixture") — object type → state name → the props that state
// draws. The SDK's kind-conformance harness (`pnpm playground plugins/browser-pane`, and test/kind.test.ts) validates each
// state's props against the manifest's declared schema FIRST, then drives the kind through it in every mode it declares
// (idle, selected, held, open — it opens: ICE's pick-up) at every zoom the desk's LOD names. `--still` draws each one on
// Dawn by day and by night, at the row's size (a laptop's pane), held to test/still.golden.json.
//
// Authoring-time only: this directory never enters a `.vfplugin`, the same way `scripts/` and `test/` do not.
export default {
  "vibefield.browser-pane": {
    // a new pane, low-iron glass: no address yet, so the start page (PK-3) — dark, one white globe — the same by day and
    // by night, and nothing cut in its head at rest
    default: {},
    // smoked glass, its page's scheme fixed light (the start page takes none: it is no web page)
    smoke: { finish: "smoke", scheme: "light" },
    // bronze glass, its page's scheme fixed dark
    bronze: { finish: "bronze", scheme: "dark" },
    // an address the desk does not open (a file's — the host's browser opens http and https): the dark film, the file's
    // name in the head
    film: { url: "file:///notes.html" },
    // PT-2 — a web page: a LIVE face the host fills; in a still, a page invented for the stills through the live path
    // (playground/live.ts)
    live: { url: "https://live.example/reader" },
    // WO-5 (2026-11-27) — a pane on a desktop it does not live on: its own body, its screen covered, naming the Mac mini it
    // lives on (DESIGN.md §8). Its still is lent the desk's homes saying so (playground/services.ts); the harness, which lends
    // none, draws it as the pane its board says
    covered: {},
    // BP-S5a — a new pane, opened in a browser profile: its glass wears the profile's lit badge, "Work" in violet, where the
    // address would lead — what its host tells it, not a prop (playground/services.ts lends it this state alone)
    badge: {},
  },
};
