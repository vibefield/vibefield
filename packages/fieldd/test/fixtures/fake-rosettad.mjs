// A scripted rosettad for the supervisor rows: speaks the daemon's REAL
// readiness contract (`serve … --json --announce --announce-dir DIR` → one JSON
// line `{event:"ready", origin, protocol_version, announce}`), writes the
// announce file the way rosetta's announce.rs does (`<dir>/<pid>.json`, removed
// on a clean SIGINT exit), answers `GET /api/status` with the
// `x-rosetta-protocol-version` header the way the real server does (the
// supervisor's orphan pass identifies a daemon by it), and misbehaves on
// request through FAKE_ROSETTAD_MODE:
//   ok                 ready, then serve forever
//   wrong-protocol     ready with protocol_version 1
//   bad-origin         ready with a non-loopback origin
//   silent             never says ready
//   crash-after-ready  ready, then a line on stderr and exit 3 shortly after
//   crash-on-start     a line on stderr and exit 2 before saying anything
//   no-auth            ready, but the line says nothing about access (pre-RO-1)
//   old-binary         `rosettad: unknown flag --token-file`, exit 2 (pre-RO-1)
// (and, whatever the mode, the schema stamp and the `rebuild` subcommand below)
// The supervisor never sees this file's name — it spawns whatever `bin` it was
// given, so the test passes `process.execPath` with this script as `bin` via
// the spawnProcess seam.
//
// AR-1: it also reads `--enroll FILE` the way rosetta's enroll.rs does — once,
// before binding; a missing file, the wrong format, or a runtime whose
// data_root is not an existing directory is a refusal (stderr + exit 2) — and
// serves the three routes the index doors read: `/api/discoveries` (a roll
// call of two kinds, claude-code installed and codex not), `/api/runtimes`
// (the consented discovered runtime plus one row per enrolled root, labelled,
// `provenance: "enrolled"`), and a `/api/status` whose `daemon.ingest.phase`
// is `awaiting_consent` while nothing is consented and `live` otherwise.
//
// AR-4: `/api/sessions?native_session_id=a,b` — the rows fieldd's
// resume-when-idle reads (`SessionRow[]`, filtered by native id), scripted by
// FAKE_ROSETTAD_SESSIONS: a JSON file re-read on every request, so a test can
// move a session's `activity.last_at` while the daemon polls. When
// FAKE_ROSETTAD_REQUEST_LOG names a file, one line is appended there per
// READ request: a window in which the fold did NOT change is only evidence if
// the poller actually ASKED during it, and this is the counter a test reads to
// say so — and for AR-5e it is also how a test asserts the exact query string
// fieldd sent (the scope, `prefix`, `kind`, `limit`).
//
// QL (the native resume's provenance check): FAKE_ROSETTAD_RUNTIMES, a JSON
// file of extra `/api/runtimes` rows re-read per request, so a test can say
// which kind a scripted session's `runtime_id` names.
//
// QL: `/api/projects` (every `project_id` the scripted session rows name, as
// a project rooted at the first such row's cwd — rosetta's own grouping in
// miniature) and `/api/sessions?project=…` (the rows of one project, as the
// real server filters them) — `index.recent`'s reads.
//
// AR-5e: `/api/search` and `/api/sessions/<id>` — the find sheet's seam,
// scripted by FAKE_ROSETTAD_SEARCH, a JSON file re-read per request like the
// sessions one:
//
//   {
//     "readiness": "ready",            // rosetta SearchReadiness; default ready
//     "canonical_ready": true,          // the /api/status flag; default true
//     "progress": { "documents_done": 1, "documents_total": 2 },   // optional
//     "hits": [ { "timeline_id", "session_id", "kind", "at", "snippet" } ]
//   }
//
// The route answers the way the real server does: `sessions=` scopes (a hit
// whose session is not named is not answered), `q` matches case-insensitively
// inside the snippet, `kind` and `after_ts` filter, `limit` truncates (which
// is how a test makes fieldd's `clipped` true), and a readiness that is not
// `ready`/`catching-up` WITHHOLDS every hit — rosetta returns the state
// explicitly rather than serving an empty success, and fieldd must answer
// `answered: false` over it. A hit is passed through as written, so a
// deliberately malformed one reaches fieldd's parser.
//
// DS-6: `/ws/meta` — rosetta's topology stream as it is at the pin (d3cf325,
// crates/server/src/ws.rs run_meta_stream): `{frame:"hello"}`, ONE
// `{frame:"meta_snapshot", runtimes, projects, sessions}` of the whole mirror
// (children included), then unstamped `{frame:"mutation", mutation:{type, …row}}`
// frames carrying FULL rows of type session | project | runtime. The scripted
// files are polled while a meta socket is open and every row that CHANGED is
// sent as a mutation; a row that DISAPPEARS is sent as nothing at all — the
// real surface "has no removal event" (store/src/hot.rs refresh_meta), and
// the follower must find the removal by diffing a fresh snapshot.
// FAKE_ROSETTAD_PROJECTS scripts `/api/projects` and the stream's project rows
// (`git_repo` included); unset, projects are derived from the session rows as
// before (git_repo null). FAKE_ROSETTAD_META_CONTROL is a JSON file polled the
// same way: `{"resync": n}` sends `{frame:"resync"}` + a fresh snapshot each
// time n changes (the barrier a subscriber 1,024 items behind gets), and
// `{"drop": n}` closes every meta socket each time n changes (a daemon that
// dropped the stream), and `{"artifactsChanged": n}` sends rosetta's
// `artifacts_changed` mutation, revision n, each time n changes; `{"usageMoved": {"n": n, "root": id|null}}` sends its
// `usage_moved` (rosetta 0.1.17's) the same way. The upgrade answers with the protocol header, and a
// browser Origin that is not loopback is refused 403, as the real guard does.
// Bare `/api/sessions` answers the ROOTS (no parent) newest first, 100 by
// default, and every list clamps its limit to rosetta's 1..1,000.
//
// AR-8b — ACCESS CONTROL, as the pin's daemon has it (rosetta docs/AUTH.md,
// `ee6724e`): `--token-file F` requires a credential on every route and every
// upgrade; `--grant-key-file K` (only beside a token) admits a grant on the
// session routes and the assets — never the lists, search, `/ws/meta` or the
// aggregates; `--allow-origin O` adds browser origins. RO-13 (2026-10-04,
// rosetta main `856bd80`): the session's recorded-file read
// (`/api/sessions/{id}/timeline/{t}/read/{n}`) admits a grant for its session
// that carries `files` beside `read` — a read grant there is `wrong-scope` —
// and, the scripted index recording no file, answers rosetta's honest 404. The
// files are read ONCE before binding and refused (stderr + exit 2) the way
// rosetta refuses them: a token outside 32..1,024 visible ASCII, a key under
// 32 bytes, a key without a token, any group/other permission bit. The ready
// line carries `auth: {bearer, grants, origins}`; with no flags the daemon is
// open, as before (the catalog's own rows spawn it that way). A refusal is a 401 with
// `x-rosetta-auth: <reason>` beside the protocol header, which is how a test
// tells "wrong credential" from "wrong daemon"; FAKE_ROSETTAD_AUTH_LOG names a
// file that gets one line per decision (`<METHOD> <path> <credential> <verdict>`,
// never the credential itself). Grants verify with `@vibefield/rosetta-protocol/grants`.
// Modes: `no-auth` (a ready line with no `auth` — a daemon from before RO-1),
// `old-binary` (`rosettad: unknown flag --token-file` and exit 2, as an older
// binary answers the flag).
//
// AR-8b — the project aggregates `index.project` and `index.projectDay` fold:
// `/api/projects/{id}/heatmap|usage|contribution` and `…/usage/day?day=…`,
// scripted by FAKE_ROSETTAD_AGGREGATES (a JSON file re-read per request:
// `{heatmap, usage, contribution, day_usage}` bodies, each optional with a
// golden-shaped default, and `status` — e.g. 503 — to answer every aggregate
// with). And `/ws/sessions/{id}`: a session socket that opens (a `hello` frame,
// then a `snapshot`) once the upgrade passes the Origin rule and the credential.
//
// TL (protocol 27) — `/api/activity?since_ms&until_ms[&gap_ms][&sessions][&limit]`,
// bearer-only like the aggregates: the scripted ROOT sessions whose activity
// touches the window, newest first, each with the turns FAKE_ROSETTAD_ACTIVITY
// scripts for it (a JSON file re-read per request: `{turns: {<session id>:
// TurnSpan[]}, withheld?: string[], truncated?: boolean, status?: number}` —
// `status` answers every ask with it, e.g. 404 for a daemon without the
// route). A window that holds no time is the route's own 400.
//
// MA-3a — rosetta's LIBRARY as the pin has it (0.1.4, protocol 30; rosetta
// crates/store/src/html_artifacts.rs `list`, crates/server/src/http/artifacts.rs):
// `GET /api/artifacts?q&agent&project&artifact_id&cursor&limit`, bearer-only
// (a grant is `wrong-route`: `grantRoute` admits no list), scripted by
// FAKE_ROSETTAD_ARTIFACTS, a JSON file re-read per request:
//
//   {
//     "entries": [ ArtifactEntry … ],   // EVERY presentation, passed through as written
//     "canonical_ready": true,           // default true
//     "revision": 1,                     // the library's revision; default 1
//     "status": 503,                     // optional: answer every list with it
//     "content": { "<publication id>": "<html>" }   // the content route's bytes
//   }
//
// The list answers as the real one does: without `artifact_id` the newest
// presentation of each artifact, with it that artifact's whole history; `q`
// matches the title, the file name and the session title case-insensitively;
// `agent` (rosetta's kind) and `project` filter; the order is `sort_at DESC, id
// DESC` with `sort_at = published_at ?? 0`; `limit` is 50 when absent and
// clamped to 1..100 (a limit that is not a number is axum's 400). The cursor is
// the server's own JSON, `{epoch, revision, query, at, id}` (0.1.4's also says
// whether the page was read behind the admission barrier, `hidden`; the fake
// has no barrier): one that is not a cursor, or was minted for another ask, is
// the 400 `bad_request` "invalid artifact filter or cursor"; one minted under
// another `revision` is the 410 `cursor_expired` — how a test moves the library
// under a walk is to rewrite the file with the next revision. The bounds are
// rosetta's (q ≤ 512, each filter ≤ 256, the cursor ≤ 4,096; else 400). Each
// list is a request-log line.
// `/api/sessions/{sid}/artifacts/{publication}/content` answers the scripted
// bytes as INERT octets with rosetta's headers (octet-stream, attachment,
// nosniff, `sandbox; default-src 'none'`, no-store), and rosetta's 404 for a
// publication that is not that session's or has no bytes. It is matched BEFORE
// the `/api/sessions/` prefix, which would read the rest of the path as an id.
// MA-3f — the export door (RO-32, by digest): `POST …/{publication}/export {into}`
// places the scripted bytes as `<into>/index.html` when `into` is below
// `--export-root`, and answers rosetta's shape with the library's digest and a
// fixed environment. No `--export-root` is rosetta's 503, an `into` outside it a
// 400, and a publication with no asset a 404.
//
// Item 65 — FAKE_ROSETTAD_LATE_STDERR_MS: the last words reach stderr AFTER this process has exited. A refusal
// (crash-on-start), the old binary's flag error and the schema mismatch are then written by a grandchild that holds
// the inherited stderr pipe, that many milliseconds after this process exits (item 92: measured from the exit, the
// helper already running): the order a loaded host can give any child, made deterministic. Unset, they are written
// before the exit, as before.
//
// HR-V2 (2026-11-26) — the enrollment record in FORMAT 2 (S1): `{format: 2, stores: [{name, sources: [{kind, root?,
// label?, include?, exclude?}]}], delete?: [name]}`, read once before binding, unknown fields ignored at every
// level. A refused record prints ONE stderr line in rosetta's form and exits 2 before the ready line: `rosettad:
// --enroll <path>: <where>: <reason>`, `<where>` = `store "<name>"`, `store "<name>" source #<n> (kind "<kind>", root
// "<root>")` (`<n>` 1-based; the kind's `~` form when `root` is absent, `""` for an unknown kind) or `delete #<n>
// ("<name>")`; a refusal of the whole record (another format, format 1's keys, a value of another shape) has no
// `<where>`. The checks run in rosetta's order (the record's shape, as serde reads it; format 1's keys; each store's
// name, reserved before grammar; duplicates; `delete`'s grammar, then a name both kept and deleted; then each source:
// its kind, its root's form, the kind's own root, a shared (kind, root), nesting, its filters) and say rosetta's
// reasons. Kinds: rosetta's nine and `scripted`, each with its layout's `~` form, as rosetta's adapters spell it
// (`~/.claude`, `~/.local/share/opencode`, `~/.gemini/antigravity-cli`, `~/.kimi-code`, …; `scripted` `~/.scripted`),
// and its own root that form over the home (`--home`, else this process's home). HR-V2 (mend of 2026-11-27): roots
// are compared with `.` and `..` resolved, as rosetta's `normalize_root` does, never read from the disk, and a root
// keeps its spelling for its runtime id, for the listing and for "shares its kind and root". The shape is serde's: a
// `root`, `label` or `include` of null is absent, and a list, a filter, a name, a kind, a root or a label of another
// type refuses the whole record as `--enroll <path>: not a valid enrollment file: <what>` (the fake's words after
// the colon are serde's manner without its line and column, never its text to the letter).
// A root that does not exist, or is not a folder, is a WARNING: `rosettad: warning: --enroll <path>: <where>: root
// does not exist yet; its source reads missing` (`root is not a directory; …`), a line that never begins `--enroll`,
// and its source reads `missing`. Nothing waits for consent under format 2: the ingest phase is never
// `awaiting_consent`, no "no enrolled agents" line is printed, and `/api/discoveries` answers as before.
// Ids, deterministic: one runtime per (kind, root) of the record, `rt-<kind>-native` for the kind's own root
// (format 1's discovered id) and `rt-<kind>-<the first 12 hex of sha256("<kind>\0<root as spelled>")>` for a root;
// a session's rosetta id is the sha256 hex of `"<runtime id>\0<native id>"`. The routes, bearer only (a grant is
// `wrong-route`), each ask a request-log line:
//   GET  /api/stores                  S2.1: `{format: 2, stores, legacy, split}`: the named stores in record order,
//                                     then the unnamed (retired by a reload, or scripted); a name in `delete` is
//                                     deleted at start and never listed. Format 1: one store `_home`
//   GET  /api/stores/{name}/sessions  S2.2: `?limit` 1..5,000 (default 5,000, else 400), `?cursor` a page's own
//                                     `next`; rows by `session_id`; 404 for a store not listed. Format 1's `_home`
//                                     is FAKE_ROSETTAD_SESSIONS' root rows
//   POST /api/enrollment/reload       S3: `?wait_ms` 0..10,000 (else 400); re-reads `--enroll`: a refusal is 400
//                                     with its line and changes nothing, a record of format 1 is 409, a format-1
//                                     daemon answers 400; applied, the status and the lists read the new record
//   POST /api/stores/{name}/delete    S4.1: 409 while the record names the store, 400 for `_home`, 409 for `_legacy`
//                                     while the split runs, 404 for a name not listed; the store leaves the list
// The two POSTs refuse a browser Origin that is not loopback (403), as the upgrades do. `/api/status` gains
// `daemon.stores`, a `store` on every runtime row (one row per store with a source over the runtime) and a phase and
// `canonical_ready` folded over the named stores (S5 items 3 and 4); format 1's status is as before, byte for byte.
// FAKE_ROSETTAD_STORES scripts them (a JSON file re-read per request; every member optional):
//
//   {
//     "stores": { "<name>": { "state": "live", "phase": "live", "canonical_ready": true, "metadata_ready_at": 1,
//                             "sessions": [StoreSession…], "bytes": null, "measured_at": null, "error": null,
//                             "search": {…}, "sources": [] } },
//     "legacy": { "state": "serving", "bytes": 1, "sessions": [StoreSession…] },   // default null
//     "split": { "state": "running", "stores_done": 1, … },                        // default null
//     "reload": { "states": { "<native id>": "pending" }, "status": 503, "hold_ms": 0 },
//     "status": 503            // answers every stores route with it (404 as a daemon without the routes answers)
//   }
//
// A named store defaults to `live` (its phase `live`, else `backfilling`), `canonical_ready`, no sessions, `bytes`
// null; a reload's newly named ids read `listed`. A name the record does not name is an unnamed row (`named: false`,
// default `retired`, its `sources` as scripted): how a test scripts a retired or a `deleting` store, since the fake
// has no folders to list. `sessions` are S2.2's rows, passed through as written.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { Socket } from "node:net";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep, win32 } from "node:path";
import { verifyGrant } from "@vibefield/rosetta-protocol/grants";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { spendAnswer } from "./fake-spend.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const mode = process.env.FAKE_ROSETTAD_MODE ?? "ok";
const announceDir = args.includes("--announce") ? flag("--announce-dir") : undefined;
const db = flag("--db");
const enrollPath = flag("--enroll");
const protocol = Number(process.env.FAKE_ROSETTAD_PROTOCOL ?? PROTOCOL_VERSION);
// the real daemon prints `ready` BEFORE it walks the roots: its census (the
// roll call) is empty and its ingest phase `discovering` until the walk ends.
// This knob reproduces that window for as many milliseconds as it says.
const censusDelayMs = Number(process.env.FAKE_ROSETTAD_CENSUS_DELAY_MS ?? "0");
const lateStderrMs = Number(process.env.FAKE_ROSETTAD_LATE_STDERR_MS ?? "0");

/** Last words, then the exit — or, under FAKE_ROSETTAD_LATE_STDERR_MS, the exit first and the words after it.
 *
 * *Item 92 (2026-10-29):* the words were written by a `node -e` spawned at the exit, so its own boot rode the
 * trail, and at load 250 it carried them past the supervisor's 1 s drain bound: an older binary retried as a crash.
 * The helper now says it is running (a line on its stdout) before this process exits, takes this process's exit as
 * the EOF of its stdin, and writes the words `lateStderrMs` after it: no boot rides the trail. *Corrected
 * 2026-10-29:* this said "the trail is exactly the delay the rows name"; it is the delay plus the helper's wake
 * after the exit, which a load of 362 at nice 19 stretched past 0.7 s (the 07:41Z re-run). The rows' drain bound
 * holds that wake (LATE_DRAIN in rosettad-supervisor.test.ts). A `sh`, so the wait for its line costs no node boot
 * inside the startup bound. Windows has no `/bin/sh`, so there the helper is a node on the same protocol, its boot
 * inside that bound. */
const LATE_SH = 'echo; cat >/dev/null; sleep "$1"; printf "%s" "$2" >&2';
const LATE_NODE = [
  'process.stdout.write("\\n");',
  "process.stdin.resume();",
  'process.stdin.on("end", () =>',
  " setTimeout(() => process.stderr.write(process.argv[2]), Number(process.argv[1])));",
].join("");
const sayThenExit = async (words, code) => {
  if (lateStderrMs > 0) {
    const [command, helperArgs] =
      process.platform === "win32"
        ? [process.execPath, ["-e", LATE_NODE, String(lateStderrMs), words]]
        : ["/bin/sh", ["-c", LATE_SH, "late", String(lateStderrMs / 1000), words]];
    const helper = spawn(command, helperArgs, {
      stdio: ["pipe", "pipe", "inherit"],
      // A Windows child in Node's job is terminated when its parent exits.
      // This writer must survive that exit to exercise the real pipe drain.
      detached: process.platform === "win32",
      windowsHide: true,
    });
    await new Promise((resolve) => {
      helper.stdout.once("data", resolve);
      helper.once("error", resolve);
    });
  } else {
    process.stderr.write(words);
  }
  process.exit(code);
};

if (mode === "crash-on-start")
  await sayThenExit("fake rosettad: refusing to start (scripted)\n", 2);

// DEBTS (fix7) — rosetta's schema stamp (store/src/schema.rs at the pin): `serve`
// opens the projection and FAILS CLOSED on another schema version, in rosettad's
// own words (`rosettad: opening progressive <db>: SchemaVersionMismatch { found,
// expected }`, main.rs's Debug form, exit 1); `rebuild --db PATH [--home DIR]
// [--enroll FILE]` replays the ledger into a private sibling and installs it.
// FAKE_ROSETTAD_SCHEMA_FILE names the projection's stamp: absent, or the
// expected version, opens; any other number refuses. FAKE_ROSETTAD_REBUILD
// scripts the rebuild: `ok` (stamps the expected version, exit 0), `fail`
// (rosetta's own "no ledger at …", exit 1, the stamp untouched) or `noop`
// (exit 0, the stamp untouched — a rebuild that did not take). Each run appends
// `{pid, args}` to FAKE_ROSETTAD_REBUILD_LOG; FAKE_ROSETTAD_REBUILD_MS holds it
// open that long (a SIGINT ends it early, as a person's quit would).
const SCHEMA_EXPECTED = 27;
const schemaFile = process.env.FAKE_ROSETTAD_SCHEMA_FILE;
const schemaFound = () =>
  schemaFile === undefined || !existsSync(schemaFile)
    ? SCHEMA_EXPECTED
    : Number(readFileSync(schemaFile, "utf8").trim());
if (args[0] === "rebuild") {
  const log = process.env.FAKE_ROSETTAD_REBUILD_LOG;
  if (log !== undefined) appendFileSync(log, `${JSON.stringify({ pid: process.pid, args })}\n`);
  const finish = () => {
    const how = process.env.FAKE_ROSETTAD_REBUILD ?? "ok";
    if (how === "fail") {
      // rosetta's ledger root drops the projection's extension (`rosetta.ledger`)
      process.stderr.write(`rosettad: no ledger at ${db.replace(/\.[^./]+$/, "")}.ledger\n`);
      process.exit(1);
    }
    if (how === "ok" && schemaFile !== undefined) writeFileSync(schemaFile, `${SCHEMA_EXPECTED}\n`);
    process.exit(0);
  };
  const hold = Number(process.env.FAKE_ROSETTAD_REBUILD_MS ?? "0");
  if (hold > 0) {
    process.on("SIGINT", () => process.exit(130));
    setTimeout(finish, hold);
  } else {
    finish();
  }
  // the rebuild is the whole process: nothing below (the server) runs
  await new Promise(() => {});
}
if (schemaFound() !== SCHEMA_EXPECTED) {
  await sayThenExit(
    `rosettad: opening progressive ${db}: SchemaVersionMismatch { found: ${schemaFound()}, expected: ${SCHEMA_EXPECTED} }\n`,
    1,
  );
}

// AR-8b — the access flags, read once before binding (AUTH.md §4)
const tokenPath = flag("--token-file");
const grantKeyPath = flag("--grant-key-file");
const allowOrigins = args.flatMap((arg, at) =>
  arg === "--allow-origin" && args[at + 1] !== undefined ? [args[at + 1].toLowerCase()] : [],
);
if (mode === "old-binary" && tokenPath !== undefined) {
  // an older daemon's own words for a flag it does not know (main.rs)
  await sayThenExit("rosettad: unknown flag --token-file\n", 2);
}
/** rosetta's file rule: a regular file, at most 4 KiB, owner-only on Unix */
const readSecretFile = (path, what) => {
  let stat;
  try {
    stat = statSync(path);
  } catch (error) {
    process.stderr.write(`rosettad: reading ${what} ${path}: ${error.message}\n`);
    process.exit(2);
  }
  if (!stat.isFile() || stat.size > 4096) {
    process.stderr.write(`rosettad: ${what} ${path} is not a regular file of at most 4 KiB\n`);
    process.exit(2);
  }
  if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
    process.stderr.write(
      `rosettad: ${what} ${path} is readable by others (mode ${(stat.mode & 0o777).toString(8)}); chmod 600 it\n`,
    );
    process.exit(2);
  }
  return readFileSync(path);
};
let bearer = null;
let grantKey = null;
if (tokenPath !== undefined) {
  const token = readSecretFile(tokenPath, "--token-file").toString("latin1").trim();
  if (!/^[\x21-\x7e]{32,1024}$/.test(token)) {
    process.stderr.write("rosettad: --token-file must hold 32 to 1024 visible ASCII characters\n");
    process.exit(2);
  }
  bearer = token;
}
if (grantKeyPath !== undefined) {
  if (bearer === null) {
    process.stderr.write("rosettad: a grant key needs a bearer token\n");
    process.exit(2);
  }
  const key = readSecretFile(grantKeyPath, "--grant-key-file");
  if (key.length < 32) {
    process.stderr.write(
      `rosettad: the grant key is ${key.length} bytes; at least 32 are required\n`,
    );
    process.exit(2);
  }
  grantKey = new Uint8Array(key);
}
/** AUTH.md §5.4 — what a grant opens, by route: the session's own routes (the
 * id the grant's `sid`) and the assets; everything else needs the bearer.
 * RO-13: the recorded-file read is its session's route that also needs
 * `files` (it reads the disk NOW, which is more than the transcript). */
const FILE_READ = /^\/api\/sessions\/[^/?]+\/timeline\/[^/?]+\/read\/[^/?]+$/;
const grantRoute = (method, path) => {
  if (method !== "GET" && method !== "HEAD") return null;
  const session = /^\/(?:ws\/sessions|ws\/collaboration|api\/sessions)\/([^/?]+)(?:\/[^?]*)?$/.exec(
    path,
  );
  if (session !== null) return { sid: decodeURIComponent(session[1]), files: FILE_READ.test(path) };
  if (/^\/api\/assets\/[^/?]+$/.test(path)) return { sid: null, files: false };
  return null;
};
const authLog = (line) => {
  const log = process.env.FAKE_ROSETTAD_AUTH_LOG;
  if (log === undefined) return;
  try {
    appendFileSync(log, `${line}\n`);
  } catch {
    // a decision log that cannot be written is not worth a refusal
  }
};
/** One request's credential decision: null = admitted, else the 401 reason.
 * `carrier` is the Authorization header, else the WebSocket subprotocol pair. */
const credentialRefusal = (method, rawUrl, headers) => {
  const path = (rawUrl ?? "/").split("?")[0];
  if (bearer === null) return null;
  let scheme = null;
  let value = null;
  const authorization = headers.authorization;
  if (typeof authorization === "string" && authorization.trim() !== "") {
    const match = /^(\S+)\s+(\S+)$/.exec(authorization.trim());
    if (match === null) return "malformed";
    scheme = match[1].toLowerCase();
    value = match[2];
  } else if (typeof headers["sec-websocket-protocol"] === "string") {
    const offered = headers["sec-websocket-protocol"].split(",").map((p) => p.trim());
    const entries = offered.filter((p) => p.startsWith("rosetta."));
    if (entries.length > 1) return "malformed";
    if (entries.length === 1) {
      if (entries[0].startsWith("rosetta.bearer.")) {
        scheme = "bearer";
        value = Buffer.from(entries[0].slice("rosetta.bearer.".length), "base64url").toString();
      } else if (entries[0].startsWith("rosetta.grant.")) {
        scheme = "rosetta-grant";
        value = entries[0].slice("rosetta.grant.".length);
      } else return "malformed";
    }
  }
  const decide = (credential, verdict) => {
    authLog(`${method} ${path} ${credential} ${verdict}`);
    return verdict === "ok" ? null : verdict;
  };
  if (scheme === null) return decide("none", "missing");
  if (scheme === "bearer") return decide("bearer", value === bearer ? "ok" : "bad-token");
  if (scheme !== "rosetta-grant") return decide("unknown", "malformed");
  if (grantKey === null) return decide("grant", "grants-disabled");
  const route = grantRoute(method, path);
  if (route === null) return decide("grant", "wrong-route");
  const verdict = verifyGrant(grantKey, value, Date.now());
  if (!verdict.ok) return decide("grant", verdict.reason);
  if (route.sid !== null && verdict.claims.sid !== route.sid)
    return decide("grant", "wrong-session");
  if (
    !verdict.claims.scope.includes("read") ||
    (route.files && !verdict.claims.scope.includes("files"))
  )
    return decide("grant", "wrong-scope");
  return decide("grant", "ok");
};
/** the 401 rosetta answers (AUTH.md §6) */
const refuse = (res, reason) => {
  res.statusCode = 401;
  res.setHeader("x-rosetta-protocol-version", String(protocol));
  res.setHeader("x-rosetta-auth", reason);
  res.setHeader(
    "www-authenticate",
    grantKey !== null
      ? 'Bearer realm="rosetta", Rosetta-Grant realm="rosetta"'
      : 'Bearer realm="rosetta"',
  );
  res.setHeader("cache-control", "no-store");
  res.setHeader("content-type", "text/plain");
  res.end(`rosetta: unauthorized (${reason})`);
};
/** the Origin rule (AUTH.md §2): loopback any port, the app shells, the extras */
const originAllowed = (origin) =>
  origin === undefined ||
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin) ||
  origin === "tauri://localhost" ||
  origin === "rosetta://app" ||
  allowOrigins.includes(origin.toLowerCase());

// --enroll: rosetta's refusals, mirrored (a refused file never binds)
const INSTALLED = new Set(["claude-code"]);
// …and `scripted`, fieldd's test agent (agent-catalog-fixture.ts), so a suite
// can enroll a scripted persona's root and file conversations under it — the
// one kind here real rosetta would refuse (PJ-7: a resume adopts the persona
// the index files its conversation under)
const KNOWN = new Set([
  "claude-code",
  "codex",
  "copilot",
  "pi",
  "opencode",
  "kimi-code",
  "grok",
  "scripted",
]);
// HR-V2 — format 2's reading (the header): rosetta's checks, in its order and its words (rosettad stores/spec.rs)
const KINDS_2 = new Set([...KNOWN, "antigravity", "hermes"]);
const home = flag("--home") ?? homedir();
// Shared fixtures use POSIX absolute paths. Windows integration cases also
// exercise drive-qualified paths passed to the native daemon.
const absoluteRoot = (p) =>
  p.startsWith("/") || (process.platform === "win32" && win32.isAbsolute(p) && /^[a-z]:/i.test(p));
/** HR-V2 (mend of 2026-11-27) — each kind's own root as rosetta's layouts spell it (each adapter's `spec.rs`,
 * `doc().data_root`), and the fake's `scripted`: the `~` form a source with no root prints and lists */
const LAYOUTS = {
  "claude-code": "~/.claude",
  codex: "~/.codex",
  copilot: "~/.copilot",
  grok: "~/.grok",
  hermes: "~/.hermes",
  "kimi-code": "~/.kimi-code",
  opencode: "~/.local/share/opencode",
  pi: "~/.pi",
  antigravity: "~/.gemini/antigravity-cli",
  scripted: "~/.scripted",
};
const tildeOf = (kind) => LAYOUTS[kind];
/** the folder a source with no root stands at: its layout over the home, as rosetta's `expand_data_root` puts it */
const ownOf = (kind) => join(home, LAYOUTS[kind].slice("~/".length));
const STORE_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const STORE_NAME_GRAMMAR = "a store name matches ^[a-z0-9][a-z0-9-]{0,62}$";
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const runtimeIdOf = (kind, root) =>
  root === undefined
    ? `rt-${kind}-native`
    : `rt-${kind}-${sha256(`${kind}\0${root}`).slice(0, 12)}`;
const sessionIdOf = (runtimeId, native) => sha256(`${runtimeId}\0${native}`);
const listOf = (value) => (Array.isArray(value) ? value : []);
/** HR-V2 (mend of 2026-11-27) — a path's components as rosetta's `normalize_root` reads them, lexically (nothing is
 * read from the disk): `\` is `/`, empty and `.` parts drop, and `..` takes the part before it (at an absolute path's
 * top it drops; a relative path keeps it) */
const partsOf = (path) => {
  const portable = path.replaceAll("\\", "/");
  const absolute = portable.startsWith("/");
  const parts = [];
  for (const part of portable.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length > 0 && parts.at(-1) !== "..") parts.pop();
      else if (!absolute) parts.push(part);
      continue;
    }
    parts.push(part);
  }
  return parts;
};
/** one path is the other or lies inside it, on component boundaries, compared with `.` and `..` resolved (rosetta's
 * `nests`); a root keeps its spelling everywhere else */
const nests = (a, b) => {
  const [x, y] = [a, b].map(partsOf);
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((part, i) => part === long[i]);
};
/** serde's name for a value of the wrong type (its `Unexpected`) */
const unexpected = (value) => {
  if (value === null) return "null";
  if (typeof value === "boolean") return `boolean \`${value}\``;
  if (typeof value === "number")
    return Number.isInteger(value) ? `integer \`${value}\`` : `floating point \`${value}\``;
  if (typeof value === "string") return `string ${JSON.stringify(value)}`;
  return Array.isArray(value) ? "sequence" : "map";
};
/** HR-V2 (mend of 2026-11-27) — the record read in the shapes rosetta's serde reads it in (spec.rs `RecordFile`,
 * `StoreFile`, `SourceFile`, `FilterFile`), before any check: the first value of another shape, in serde's manner
 * without its line and column, or null. Unknown fields are ignored; a `root`, `label` or `include` of null is absent;
 * `exclude`, `delete` and a filter's lists may be absent but never null. */
const shapeOf = (parsed) => {
  const invalid = (value, expected) => `invalid type: ${unexpected(value)}, expected ${expected}`;
  const isMap = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const strings = (value) => {
    if (!Array.isArray(value)) return invalid(value, "a sequence");
    const at = value.findIndex((entry) => typeof entry !== "string");
    return at === -1 ? null : invalid(value[at], "a string");
  };
  const filter = (value) => {
    if (!isMap(value)) return invalid(value, "struct FilterFile");
    for (const list of ["projects", "sessions"]) {
      const wrong = list in value ? strings(value[list]) : null;
      if (wrong !== null) return wrong;
    }
    return null;
  };
  if (!("stores" in parsed)) return "missing field `stores`";
  if (!Array.isArray(parsed.stores)) return invalid(parsed.stores, "a sequence");
  const deleted = "delete" in parsed ? strings(parsed.delete) : null;
  if (deleted !== null) return deleted;
  for (const store of parsed.stores) {
    if (!isMap(store)) return invalid(store, "struct StoreFile");
    if (!("name" in store)) return "missing field `name`";
    if (typeof store.name !== "string") return invalid(store.name, "a string");
    if (!("sources" in store)) return "missing field `sources`";
    if (!Array.isArray(store.sources)) return invalid(store.sources, "a sequence");
    for (const source of store.sources) {
      if (!isMap(source)) return invalid(source, "struct SourceFile");
      if (!("kind" in source)) return "missing field `kind`";
      if (typeof source.kind !== "string") return invalid(source.kind, "a string");
      for (const key of ["root", "label"])
        if (source[key] != null && typeof source[key] !== "string")
          return invalid(source[key], "a string");
      const include = source.include == null ? null : filter(source.include);
      if (include !== null) return include;
      const exclude = "exclude" in source ? filter(source.exclude) : null;
      if (exclude !== null) return exclude;
    }
  }
  return null;
};
/** one filter `{projects, sessions}`, or the reason it is refused (`clause` is `include` or `exclude`) */
const filterOf = (filter, clause) => {
  const projects = listOf(filter?.projects);
  const sessions = listOf(filter?.sessions);
  if (projects.length > 4096)
    return { reason: `${clause}.projects: ${projects.length} projects in one list; at most 4096` };
  const project = projects.findIndex(
    (p) => typeof p !== "string" || !absoluteRoot(p) || p.includes("\0"),
  );
  if (project !== -1)
    return { reason: `${clause}.projects[${project}]: a project is an absolute path` };
  if (sessions.length > 100_000)
    return {
      reason: `${clause}.sessions: ${sessions.length} session ids in one list; at most 100000`,
    };
  const bad = (id) =>
    typeof id !== "string" || id === "" || Buffer.byteLength(id) > 256 || /[/\0]/.test(id);
  const session = sessions.findIndex(bad);
  if (session !== -1)
    return {
      reason: `${clause}.sessions[${session}]: a session id is 1 to 256 bytes with no "/" and no NUL`,
    };
  return { filter: { projects, sessions } };
};
/** S1 over a parsed format-2 record: `{record: {stores, delete}, warnings}`, or `{refusal}` (one line, no head) */
const readRecord = (parsed, path) => {
  const refuse = (where, reason) => ({
    refusal: `--enroll ${path}: ${where === null ? "" : `${where}: `}${reason}`,
  });
  const storeAt = (name) => `store ${JSON.stringify(name)}`;
  // serde reads the whole record before any check (HR-V2, mend of 2026-11-27)
  const shape = shapeOf(parsed);
  if (shape !== null) return refuse(null, `not a valid enrollment file: ${shape}`);
  if (["enabled_kinds", "runtimes", "exclude_cwds"].some((key) => key in parsed))
    return refuse(null, "enabled_kinds, runtimes and exclude_cwds are format 1's");
  for (const store of parsed.stores) {
    const name = store?.name;
    if (typeof name === "string" && name.startsWith("_"))
      return refuse(storeAt(name), `names beginning "_" are rosetta's own`);
    if (typeof name !== "string" || !STORE_NAME.test(name))
      return refuse(storeAt(name), STORE_NAME_GRAMMAR);
  }
  const names = parsed.stores.map((store) => store.name);
  for (const [i, name] of names.entries())
    if (names.indexOf(name) < i)
      return refuse(storeAt(name), `duplicates store #${names.indexOf(name) + 1}`);
  const deleted = listOf(parsed.delete);
  for (const [i, name] of deleted.entries())
    if (typeof name !== "string" || !STORE_NAME.test(name))
      return refuse(`delete #${i + 1} (${JSON.stringify(name)})`, STORE_NAME_GRAMMAR);
  const kept = names.find((name) => deleted.includes(name));
  if (kept !== undefined) return refuse(storeAt(kept), "is also named in delete");
  const stores = [];
  const warnings = [];
  for (const store of parsed.stores) {
    const sources = [];
    for (const [i, file] of listOf(store.sources).entries()) {
      // a root of null is absent, as serde reads an `Option` (HR-V2, mend of 2026-11-27)
      const { kind } = file;
      const root = file.root ?? undefined;
      const known = KINDS_2.has(kind);
      const shown = root ?? (known ? tildeOf(kind) : "");
      const where = `${storeAt(store.name)} source #${i + 1} (kind ${JSON.stringify(kind)}, root ${JSON.stringify(shown)})`;
      if (!known) return refuse(where, "unknown agent kind");
      if (root !== undefined && !absoluteRoot(root))
        return refuse(where, "root must be an absolute path (`~` forms are refused)");
      const own = ownOf(kind);
      if (root !== undefined && nests(root, own))
        return refuse(where, "is the kind's own root or inside it; leave `root` out");
      const same = (earlier) => earlier.kind === kind && earlier.root === root;
      const shared = sources.findIndex(same);
      if (shared !== -1)
        return refuse(where, `shares its kind and root with source #${shared + 1}`);
      const walk = root ?? own;
      for (const [owner, list] of [
        ...stores.map((s) => [s.name, s.sources]),
        [store.name, sources],
      ]) {
        const at = list.findIndex(
          (earlier) =>
            walk !== undefined &&
            earlier.walk !== undefined &&
            !same(earlier) &&
            nests(walk, earlier.walk),
        );
        if (at !== -1)
          return refuse(
            where,
            `is nested with ${storeAt(owner)} source #${at + 1}; one root is walked by one source`,
          );
      }
      const include = file.include == null ? { filter: null } : filterOf(file.include, "include");
      if (include.reason !== undefined) return refuse(where, include.reason);
      const exclude = filterOf(file.exclude, "exclude");
      if (exclude.reason !== undefined) return refuse(where, exclude.reason);
      const state =
        root === undefined
          ? null
          : !existsSync(root)
            ? "root does not exist yet"
            : !statSync(root).isDirectory()
              ? "root is not a directory"
              : null;
      if (state !== null)
        warnings.push(`warning: --enroll ${path}: ${where}: ${state}; its source reads missing`);
      sources.push({
        kind,
        root,
        label: typeof file.label === "string" ? file.label : undefined,
        include: include.filter,
        exclude: exclude.filter,
        walk,
        runtimeId: runtimeIdOf(kind, root),
        missing: state !== null,
      });
    }
    stores.push({ name: store.name, sources });
  }
  return { record: { stores, delete: deleted }, warnings };
};
let enrollment = { format: 1, enabled_kinds: [], runtimes: [] };
/** HR-V2 — the format-2 record this daemon serves (null under format 1); a reload replaces it */
let record = null;
if (enrollPath !== undefined) {
  let text;
  try {
    text = readFileSync(enrollPath, "utf8");
  } catch (error) {
    process.stderr.write(`reading --enroll ${enrollPath}: ${error.message}\n`);
    process.exit(2);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    process.stderr.write(`--enroll ${enrollPath}: not a valid enrollment file: ${error.message}\n`);
    process.exit(2);
  }
  const format2 = parsed !== null && typeof parsed === "object" && parsed.format === 2;
  if (!format2 && parsed.format !== 1) {
    // HR-V2 — a refusal of the whole record, in main.rs's head like every other
    process.stderr.write(
      `rosettad: --enroll ${enrollPath}: unsupported enrollment format ${parsed.format}\n`,
    );
    process.exit(2);
  }
  if (format2) {
    const read = readRecord(parsed, enrollPath);
    if (read.refusal !== undefined) {
      process.stderr.write(`rosettad: ${read.refusal}\n`);
      process.exit(2);
    }
    for (const warning of read.warnings) process.stderr.write(`rosettad: ${warning}\n`);
    record = read.record;
  }
  const runtimes = !format2 && Array.isArray(parsed.runtimes) ? parsed.runtimes : [];
  runtimes.forEach((spec, i) => {
    // the real daemon's shape: main.rs prints every top-level error as
    // `rosettad: <message>`, and the message begins `--enroll <file>: …`
    const entry = (message) =>
      `rosettad: --enroll ${enrollPath}: runtime #${i + 1} (kind ${JSON.stringify(spec.kind)}, data_root ${JSON.stringify(spec.data_root)}): ${message}\n`;
    if (!KNOWN.has(spec.kind)) {
      process.stderr.write(entry("unknown agent kind"));
      process.exit(2);
    }
    if (typeof spec.data_root !== "string" || !spec.data_root.startsWith("/")) {
      process.stderr.write(entry("data_root must be an absolute path (`~` forms are refused)"));
      process.exit(2);
    }
    if (!existsSync(spec.data_root) || !statSync(spec.data_root).isDirectory()) {
      process.stderr.write(entry("data_root is not a directory"));
      process.exit(2);
    }
  });
  enrollment = {
    format: format2 ? 2 : 1,
    enabled_kinds: !format2 && Array.isArray(parsed.enabled_kinds) ? parsed.enabled_kinds : [],
    runtimes,
  };
}
/** HR-V2 — the stores this daemon deleted (at start, by a reload, by the door), and the ones a reload retired */
const deletedStores = new Set(record?.delete ?? []);
const retiredStores = [];
const consentedKinds = enrollment.enabled_kinds.filter((k) => INSTALLED.has(k));
const enrolledRows = enrollment.runtimes.map((spec, i) => ({
  id: `rt-${spec.kind}-enrolled-${i + 1}`,
  kind: spec.kind,
  data_root: spec.data_root,
  enabled: true,
  account: null,
  config: null,
  skills: null,
  versions_seen: null,
  discovered_at: 1,
  ...(spec.label !== undefined ? { label: spec.label } : {}),
  provenance: "enrolled",
}));
const discoveredRows = consentedKinds.map((kind) => ({
  id: `rt-${kind}-native`,
  kind,
  data_root: `~/.${kind === "claude-code" ? "claude" : kind}`,
  enabled: true,
  account: null,
  config: null,
  skills: null,
  versions_seen: null,
  discovered_at: 1,
}));
// HR-V2 — a format-2 record never waits for consent (S1 rule 12)
const phase =
  record === null && consentedKinds.length + enrolledRows.length === 0
    ? "awaiting_consent"
    : "live";
const backfill = (row) => ({
  kind: row.kind,
  runtime_id: row.id,
  label: row.label ?? null,
  state: "done",
  files_total: 3,
  bytes_total: 300,
  files_skimmed: 3,
  bytes_streamed: 300,
  sessions_total: 1,
  records: 7,
});
const live = (row) => ({
  kind: row.kind,
  runtime_id: row.id,
  label: row.label ?? null,
  ticks: 1,
  events: 2,
  polls: 3,
  rescans: 0,
  admissions: 0,
  live_rows: 4,
  last_activity_ms: 1_700_000_000_000,
});
const json = (res, body) => {
  res.setHeader("x-rosetta-protocol-version", String(protocol));
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
};

/** a JSON file re-read per request (undefined when unset or unreadable) */
const scripted = (name, fallback) => {
  const file = process.env[name];
  if (file === undefined || !existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};
const sessionRows = () => {
  const rows = scripted("FAKE_ROSETTAD_SESSIONS", []);
  return Array.isArray(rows) ? rows : [];
};
// SP-6 — the timeline: rosetta `TimelineEntry` rows for any session, scripted
// by FAKE_ROSETTAD_TIMELINE (a JSON array re-read per request and per poll),
// filtered by `session_id` and ordered by `ordinal`. FAKE_ROSETTAD_TIMELINE_CONTROL
// scripts the projection's generation: `{watermark}` (every page and the
// socket's snapshot carry it; a cursor minted under another one is 410
// `cursor_expired`, as the real server answers a rewrite), `{resync: n}` (a
// change sends `resync` then a fresh `timeline_snapshot` on every open session
// socket — rosetta's barrier), `{drop: n}` (a change closes every session
// socket, 1011 — a daemon that went away mid-stream).
const timelineRows = (sessionId) => {
  const rows = scripted("FAKE_ROSETTAD_TIMELINE", []);
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row !== null && typeof row === "object" && row.session_id === sessionId)
    .sort(
      (a, b) => a.ordinal - b.ordinal || String(a.timeline_id).localeCompare(String(b.timeline_id)),
    );
};
const timelineControl = () => {
  const control = scripted("FAKE_ROSETTAD_TIMELINE_CONTROL", {});
  return control !== null && typeof control === "object" ? control : {};
};
const timelineWatermark = () => {
  const control = timelineControl();
  return typeof control.watermark === "string" ? control.watermark : "w-1";
};
/** rosetta's `read_timeline_page`: the newest `limit` rows before `before`,
 * oldest first within the page; a cursor to the next older page when the page
 * filled; the cursor's spelling is the server's own JSON */
const timelinePage = (sessionId, limit, before) => {
  const watermark = timelineWatermark();
  const rows = timelineRows(sessionId).filter((row) => before === null || row.ordinal < before);
  const entries = rows.slice(Math.max(0, rows.length - limit));
  const cursor =
    entries.length === limit && entries.length > 0
      ? JSON.stringify({ session_id: sessionId, before: entries[0].ordinal, watermark })
      : null;
  return { entries, cursor, watermark };
};
const SNAPSHOT_LIMIT = 200;
/** AR-5e — the scripted search answer, with the real server's defaults */
const searchScript = () => {
  const script = scripted("FAKE_ROSETTAD_SEARCH", {});
  const source = script !== null && typeof script === "object" ? script : {};
  return {
    readiness: typeof source.readiness === "string" ? source.readiness : "ready",
    canonicalReady: source.canonical_ready !== false,
    progress: source.progress ?? null,
    hits: Array.isArray(source.hits) ? source.hits : [],
  };
};
// MA-3a — the library (see the header)
const ARTIFACTS_EPOCH = "library-1";
const artifactScript = () => {
  const script = scripted("FAKE_ROSETTAD_ARTIFACTS", {});
  const source = script !== null && typeof script === "object" ? script : {};
  return {
    entries: (Array.isArray(source.entries) ? source.entries : []).filter(
      (entry) =>
        entry !== null &&
        typeof entry === "object" &&
        entry.publication !== null &&
        typeof entry.publication === "object",
    ),
    canonicalReady: source.canonical_ready !== false,
    revision: Number.isInteger(source.revision) ? source.revision : 1,
    status: typeof source.status === "number" ? source.status : null,
    content: source.content !== null && typeof source.content === "object" ? source.content : {},
  };
};
/** rosetta's `sort_at`: `published_at.unwrap_or(0)` */
const artifactSortAt = (entry) =>
  typeof entry.publication.published_at === "number" ? entry.publication.published_at : 0;
const artifactId = (entry) => String(entry.publication.id);
/** `ORDER BY sort_at DESC, id DESC` */
const artifactsNewestFirst = (a, b) =>
  artifactSortAt(b) - artifactSortAt(a) ||
  (artifactId(a) < artifactId(b) ? 1 : artifactId(a) > artifactId(b) ? -1 : 0);
/** rosetta's `html_artifacts::list` over the scripted entries: `{status: 200, body}` or an
 * error's `{status, code, message}` */
const artifactList = (params) => {
  const script = artifactScript();
  if (script.status !== null && script.status !== 200) {
    return { status: script.status, code: "internal", message: "scripted" };
  }
  const query = {
    q: params.get("q"),
    agent: params.get("agent"),
    project: params.get("project"),
    artifact_id: params.get("artifact_id"),
  };
  const cursorText = params.get("cursor");
  const limitText = params.get("limit");
  const invalid = {
    status: 400,
    code: "bad_request",
    message: "invalid artifact filter or cursor",
  };
  if (
    (query.q !== null && query.q.length > 512) ||
    [query.agent, query.project, query.artifact_id].some((v) => v !== null && v.length > 256) ||
    (cursorText !== null && cursorText.length > 4096) ||
    (limitText !== null && !/^\d+$/.test(limitText))
  ) {
    return invalid;
  }
  const limit = limitText === null ? 50 : Math.min(Math.max(Number(limitText), 1), 100);
  let after = null;
  if (cursorText !== null) {
    let cursor = null;
    try {
      cursor = JSON.parse(cursorText);
    } catch {
      cursor = null;
    }
    if (
      cursor === null ||
      typeof cursor !== "object" ||
      typeof cursor.at !== "number" ||
      typeof cursor.id !== "string" ||
      JSON.stringify(cursor.query) !== JSON.stringify(query)
    ) {
      return invalid;
    }
    if (cursor.epoch !== ARTIFACTS_EPOCH || cursor.revision !== script.revision) {
      return {
        status: 410,
        code: "cursor_expired",
        message: "the library moved under the cursor; refetch from the head",
      };
    }
    after = { at: cursor.at, id: cursor.id };
  }
  const q = query.q === null ? null : query.q.toLowerCase();
  let rows = script.entries.filter((entry) => {
    const publication = entry.publication;
    if (query.artifact_id !== null && publication.artifact_id !== query.artifact_id) return false;
    if (query.agent !== null && entry.agent !== query.agent) return false;
    if (query.project !== null && entry.project_id !== query.project) return false;
    if (
      q !== null &&
      ![publication.title, publication.filename, entry.session_title].some(
        (text) => typeof text === "string" && text.toLowerCase().includes(q),
      )
    ) {
      return false;
    }
    return true;
  });
  rows.sort(artifactsNewestFirst);
  if (query.artifact_id === null) {
    // the newest presentation of each artifact
    const seen = new Set();
    rows = rows.filter((entry) => {
      if (seen.has(entry.publication.artifact_id)) return false;
      seen.add(entry.publication.artifact_id);
      return true;
    });
  }
  if (after !== null) {
    rows = rows.filter(
      (entry) =>
        artifactSortAt(entry) < after.at ||
        (artifactSortAt(entry) === after.at && artifactId(entry) < after.id),
    );
  }
  const entries = rows.slice(0, limit);
  const last = entries.at(-1);
  const nextCursor =
    rows.length > limit && last !== undefined
      ? JSON.stringify({
          epoch: ARTIFACTS_EPOCH,
          revision: script.revision,
          query,
          at: artifactSortAt(last),
          id: artifactId(last),
        })
      : null;
  return {
    status: 200,
    body: { entries, next_cursor: nextCursor, canonical_ready: script.canonicalReady },
  };
};
/** rosetta's error body (`{error: {code, message}}`) beside the protocol header */
const apiError = (res, status, code, message) => {
  res.statusCode = status;
  res.setHeader("x-rosetta-protocol-version", String(protocol));
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ error: { code, message } }));
};
const ARTIFACT_CONTENT = /^\/api\/sessions\/([^/?]+)\/artifacts\/([^/?]+)\/content(?:\?.*)?$/;
const ARTIFACT_EXPORT = /^\/api\/sessions\/([^/?]+)\/artifacts\/([^/?]+)\/export$/;
const exportRoot = flag("--export-root");
/** MA-3f — rosetta's export door, as far as fieldd's exporter reads it (the header). */
const answerExport = (res, sessionId, publicationId, body) => {
  if (exportRoot === undefined) {
    apiError(res, 503, "not_ready", "this daemon has no export root");
    return;
  }
  let into;
  try {
    into = JSON.parse(body).into;
  } catch {
    apiError(res, 400, "bad_request", "expected a JSON {into}");
    return;
  }
  const child = typeof into === "string" && isAbsolute(into) ? relative(exportRoot, into) : "";
  if (!child || child === ".." || child.startsWith(`..${sep}`) || isAbsolute(child)) {
    apiError(res, 400, "bad_request", "the export directory must be inside the root");
    return;
  }
  const script = artifactScript();
  const entry = script.entries.find(
    (candidate) =>
      candidate.publication.session_id === sessionId && candidate.publication.id === publicationId,
  );
  if (entry?.asset === undefined || entry.asset === null) {
    apiError(res, 404, "not_found", "no captured artifact content");
    return;
  }
  const bytes = script.content[publicationId] ?? "<!doctype html><title>exported</title>";
  mkdirSync(into, { recursive: true, mode: 0o700 });
  writeFileSync(join(into, "index.html"), bytes);
  res.setHeader("x-rosetta-protocol-version", String(protocol));
  res.setHeader("content-type", "application/json");
  res.end(
    JSON.stringify({
      page: { path: "index.html", blake3: entry.asset.digest, bytes: bytes.length },
      members: [],
      captured_at: null,
      method: "copy",
      environment: {
        hosts: { "script-src": ["cdn.jsdelivr.net"] },
        variables: { "--color-text-primary": "#111" },
      },
    }),
  );
};

const logRequest = (url) => {
  const log = process.env.FAKE_ROSETTAD_REQUEST_LOG;
  if (log === undefined) return;
  try {
    appendFileSync(log, `${Date.now()} ${url}\n`);
  } catch {
    // a counter that cannot be written is not worth failing a request over
  }
};

/** DS-6 — the project rows: scripted (with `git_repo`), or derived from the
 * session rows the way the first QL fake did (a project rooted at its first
 * session's cwd, no remote) */
const projectRows = () => {
  const scriptedProjects = scripted("FAKE_ROSETTAD_PROJECTS", undefined);
  if (Array.isArray(scriptedProjects)) return scriptedProjects;
  const projects = new Map();
  for (const row of sessionRows()) {
    if (typeof row.project_id !== "string" || projects.has(row.project_id)) continue;
    const root = typeof row.cwd === "string" ? row.cwd : `/${row.project_id}`;
    projects.set(row.project_id, {
      id: row.project_id,
      name: root.split("/").filter(Boolean).at(-1) ?? row.project_id,
      root_paths: [root],
      git_repo: null,
    });
  }
  return [...projects.values()];
};
/** rosetta's `clamp_limit`: absent → the default, else 1..MAX_LIMIT */
const clampLimit = (raw, fallback) => {
  const value = raw === null ? fallback : Number(raw);
  return Number.isFinite(value) ? Math.min(Math.max(Math.trunc(value), 1), 1_000) : fallback;
};
/** `SessionRow::compare_recent`: activity.last_at descending (none last), id */
const rootsNewestFirst = (rows) =>
  rows
    .filter((row) => (row.parent_session_id ?? null) === null)
    .sort((a, b) => {
      const at = (row) => (row.activity ? row.activity.last_at : Number.NEGATIVE_INFINITY);
      return at(b) - at(a) || String(a.id).localeCompare(String(b.id));
    });

// Windows has no catchable SIGINT from ChildProcess.kill(). The supervisor
// gives serve a private stdin pipe, closed for shutdown. Some scripted launchers
// supply their own environment, so recognize the pipe even there.
function onStop(stop) {
  process.on("SIGINT", stop);
  if (process.platform === "win32" && process.stdin instanceof Socket && !process.stdin.isTTY) {
    process.stdin.once("end", stop);
    process.stdin.resume();
  }
}

if (mode === "silent") {
  onStop(() => process.exit(0));
  setInterval(() => {}, 1_000);
} else {
  // a real loopback HTTP listener, so the origin is a port the OS actually
  // gave us and the status probe answers like the real server
  const startedAt = Date.now();
  const censusPublished = () => Date.now() - startedAt >= censusDelayMs;
  /** HR-V2 — a source's runtime, listed as an enrolled root is (the kind's own root as a discovered one) */
  const runtimeRowOf = (source) => ({
    id: source.runtimeId,
    kind: source.kind,
    data_root: source.root ?? tildeOf(source.kind),
    enabled: true,
    account: null,
    config: null,
    skills: null,
    versions_seen: null,
    discovered_at: 1,
    ...(source.label !== undefined ? { label: source.label } : {}),
    ...(source.root !== undefined ? { provenance: "enrolled" } : {}),
  });
  /** HR-V2 — every (store, source) of the record, in record order */
  const storeSources = () =>
    (record?.stores ?? []).flatMap((store) =>
      store.sources.map((source) => ({ store: store.name, source })),
    );
  const runtimeRows = () => {
    const extraRuntimes = scripted("FAKE_ROSETTAD_RUNTIMES", []);
    // one row per runtime, at its first source, labelled by the first source that has a label
    const recorded = new Map();
    for (const { source } of storeSources()) {
      const known = recorded.get(source.runtimeId);
      if (known === undefined || (known.label === undefined && source.label !== undefined))
        recorded.set(source.runtimeId, runtimeRowOf(source));
    }
    return [
      ...discoveredRows,
      ...enrolledRows,
      ...recorded.values(),
      ...(Array.isArray(extraRuntimes) ? extraRuntimes : []),
    ];
  };
  // HR-V2 — the stores (the header): the knob, the rows, a store's sessions, the reload and the delete
  const HOME = "_home";
  const LEGACY = "_legacy";
  const SESSIONS_PAGE_MAX = 5000;
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const storesScript = () => {
    const script = scripted("FAKE_ROSETTAD_STORES", {});
    return isObject(script) ? script : {};
  };
  const storeScript = (name) => {
    const stores = storesScript().stores;
    return isObject(stores) && isObject(stores[name]) ? stores[name] : {};
  };
  /** format 1's `_home` sessions: the scripted ROOT rows, as S2.2 spells a row */
  const homeSessions = () => {
    const runtimes = runtimeRows();
    return sessionRows()
      .filter((row) => (row.parent_session_id ?? null) === null && typeof row.id === "string")
      .map((row) => {
        const runtime = runtimes.find((candidate) => candidate.id === row.runtime_id);
        return {
          kind: runtime?.kind ?? "unknown",
          root: runtime?.provenance === "enrolled" ? runtime.data_root : null,
          runtime_id: row.runtime_id,
          native_session_id: row.native_session_id,
          session_id: row.id,
          cwd: row.cwd ?? null,
          first_at: row.activity?.first_at ?? null,
          last_at: row.activity?.last_at ?? null,
          bytes: null,
        };
      });
  };
  const storeSessions = (name) => {
    if (record === null) return name === HOME ? homeSessions() : [];
    if (name === LEGACY) return listOf(storesScript().legacy?.sessions);
    return listOf(storeScript(name).sessions);
  };
  const legacyRow = () => {
    const legacy = storesScript().legacy;
    if (record === null || deletedStores.has(LEGACY) || !isObject(legacy)) return null;
    const { sessions: _rows, ...row } = legacy;
    return row;
  };
  const splitRow = () => (record === null ? null : (storesScript().split ?? null));
  const storeRow = (name, named, sources) => {
    const script = storeScript(name);
    const search = searchScript();
    return {
      name,
      state: typeof script.state === "string" ? script.state : named ? "live" : "retired",
      named,
      sources: named || !Array.isArray(script.sources) ? sources : script.sources,
      sessions: storeSessions(name).length,
      bytes: script.bytes ?? null,
      measured_at: script.measured_at ?? null,
      canonical_ready:
        typeof script.canonical_ready === "boolean"
          ? script.canonical_ready
          : name !== HOME || search.canonicalReady,
      search: script.search ?? {
        readiness: search.readiness,
        progress: search.progress,
        projection_epoch: "epoch-1",
        revision: 42,
      },
      error: script.error ?? null,
    };
  };
  /** S2.1: the named stores in record order, then the unnamed ones; format 1's one `_home` */
  const listedStores = () => {
    if (record === null) {
      const sources = [...discoveredRows, ...enrolledRows].map((row) => ({
        kind: row.kind,
        root: row.provenance === "enrolled" ? row.data_root : null,
        runtime_id: row.id,
        label: row.label ?? null,
        state: "active",
      }));
      return [storeRow(HOME, true, sources)];
    }
    const named = record.stores.map((store) =>
      storeRow(
        store.name,
        true,
        store.sources.map((source) => ({
          kind: source.kind,
          root: source.root ?? null,
          runtime_id: source.runtimeId,
          label: source.label ?? null,
          state: source.missing ? "missing" : "active",
        })),
      ),
    );
    const scriptedNames = isObject(storesScript().stores) ? Object.keys(storesScript().stores) : [];
    const unnamed = [...new Set([...retiredStores, ...scriptedNames])].filter(
      (name) =>
        !name.startsWith("_") &&
        !deletedStores.has(name) &&
        !record.stores.some((store) => store.name === name),
    );
    return [...named, ...unnamed.map((name) => storeRow(name, false, []))];
  };
  const isListed = (name) =>
    name === LEGACY ? legacyRow() !== null : listedStores().some((row) => row.name === name);
  /** S4.1: the store leaves the lists; what it held, `bytes` null until measured */
  const deleteStore = (name) => {
    const bytes = name === LEGACY ? legacyRow()?.bytes : storeScript(name).bytes;
    const answer = {
      deleted: name,
      sessions: storeSessions(name).length,
      bytes: typeof bytes === "number" ? bytes : null,
      removed: true,
    };
    deletedStores.add(name);
    if (retiredStores.includes(name)) retiredStores.splice(retiredStores.indexOf(name), 1);
    return answer;
  };
  /** S5 item 3: each named store's line of the status, in record order (null under format 1) */
  const storeStatus = () =>
    record === null
      ? null
      : record.stores.map((store) => {
          const script = storeScript(store.name);
          const state = typeof script.state === "string" ? script.state : "live";
          return {
            name: store.name,
            state,
            phase:
              typeof script.phase === "string"
                ? script.phase
                : state === "live"
                  ? "live"
                  : "backfilling",
            canonical_ready: script.canonical_ready !== false,
            metadata_ready_at:
              script.metadata_ready_at !== undefined
                ? script.metadata_ready_at
                : state === "live"
                  ? startedAt
                  : null,
          };
        });
  /** S3: re-read `--enroll`, validate it whole, apply the difference: `{status: 200, body}` or an error */
  const reload = (script) => {
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(enrollPath, "utf8"));
    } catch (error) {
      const message = `--enroll ${enrollPath}: not a valid enrollment file: ${error.message}`;
      return { status: 400, code: "bad_request", message };
    }
    if (parsed?.format === 1) {
      const message = "the record is format 1 and this daemon serves format 2: restart it";
      return { status: 409, code: "invalid_transition", message };
    }
    if (parsed?.format !== 2) {
      const message = `--enroll ${enrollPath}: unsupported enrollment format ${parsed?.format}`;
      return { status: 400, code: "bad_request", message };
    }
    const read = readRecord(parsed, enrollPath);
    if (read.refusal !== undefined)
      return { status: 400, code: "bad_request", message: read.refusal };
    for (const warning of read.warnings) process.stderr.write(`rosettad: ${warning}\n`);
    const next = read.record;
    const before = new Map(record.stores.map((store) => [store.name, store]));
    const keyOf = (source) =>
      JSON.stringify([source.kind, source.root, source.label, source.include, source.exclude]);
    const sameSources = (a, b) => a.map(keyOf).join("\n") === b.map(keyOf).join("\n");
    const stores = next.stores.map((store) => {
      const was = before.get(store.name);
      const change =
        was === undefined
          ? "added"
          : sameSources(was.sources, store.sources)
            ? "unchanged"
            : "updated";
      return { name: store.name, change };
    });
    const nextNames = new Set(next.stores.map((store) => store.name));
    for (const store of record.stores) {
      if (nextNames.has(store.name) || next.delete.includes(store.name)) continue;
      stores.push({ name: store.name, change: "retired" });
      if (!retiredStores.includes(store.name)) retiredStores.push(store.name);
    }
    const listed = new Set(listedStores().map((row) => row.name));
    for (const name of next.delete) {
      if (!listed.has(name) || nextNames.has(name)) continue;
      const gone = deleteStore(name);
      const measured = gone.bytes === null ? {} : { bytes: gone.bytes };
      stores.push({ name, change: "deleted", sessions: gone.sessions, ...measured, removed: true });
    }
    for (const name of next.delete) deletedStores.add(name);
    for (const name of nextNames)
      if (retiredStores.includes(name)) retiredStores.splice(retiredStores.indexOf(name), 1);
    const states = isObject(script.reload?.states) ? script.reload.states : {};
    const selected = [];
    for (const store of next.stores) {
      const named = new Set(
        (before.get(store.name)?.sources ?? []).flatMap((source) =>
          listOf(source.include?.sessions).map((native) => `${source.runtimeId}\0${native}`),
        ),
      );
      for (const source of store.sources)
        for (const native of listOf(source.include?.sessions)) {
          if (named.has(`${source.runtimeId}\0${native}`)) continue;
          named.add(`${source.runtimeId}\0${native}`);
          selected.push({
            store: store.name,
            kind: source.kind,
            root: source.root ?? null,
            native_session_id: native,
            session_id: sessionIdOf(source.runtimeId, native),
            state: typeof states[native] === "string" ? states[native] : "listed",
          });
        }
    }
    record = next;
    return {
      status: 200,
      body: { format: 2, stores, selected, removed_sessions: 0, split: splitRow() },
    };
  };
  const SCRIPTED_CODES = { 400: "bad_request", 409: "invalid_transition", 503: "shutting_down" };
  /** a scripted status answers the ask (true when it did); 404 is a daemon without the route */
  const answerScripted = (res, status) => {
    if (typeof status !== "number" || status === 200) return false;
    if (status === 404) {
      res.statusCode = 404;
      res.end();
      return true;
    }
    apiError(res, status, SCRIPTED_CODES[status] ?? "internal", "scripted");
    return true;
  };
  /** the stores' routes (the header); false when the ask is none of them */
  const storesRoute = (req, res) => {
    const url = req.url ?? "";
    const list = req.method === "GET" && /^\/api\/stores(?:\?.*)?$/.test(url);
    const sessions =
      req.method === "GET" ? /^\/api\/stores\/([^/?]+)\/sessions(?:\?(.*))?$/.exec(url) : null;
    const doors = req.method === "POST";
    const remove = doors ? /^\/api\/stores\/([^/?]+)\/delete(?:\?.*)?$/.exec(url) : null;
    const reloadAsk = doors ? /^\/api\/enrollment\/reload(?:\?(.*))?$/.exec(url) : null;
    if (!list && sessions === null && remove === null && reloadAsk === null) return false;
    logRequest(url);
    if ((remove !== null || reloadAsk !== null) && !originAllowed(req.headers.origin)) {
      apiError(res, 403, "forbidden", "this origin is not allowed");
      return true;
    }
    const script = storesScript();
    if (reloadAsk !== null) {
      const wait = new URLSearchParams(reloadAsk[1] ?? "").get("wait_ms");
      if (wait !== null && (!/^\d+$/.test(wait) || Number(wait) > 10_000)) {
        apiError(res, 400, "bad_request", "wait_ms is 0 to 10000");
        return true;
      }
      if (answerScripted(res, script.reload?.status ?? script.status)) return true;
      if (record === null) {
        apiError(res, 400, "bad_request", "a format-1 record is read at start: restart the daemon");
        return true;
      }
      const answer = reload(script);
      if (answer.status !== 200) apiError(res, answer.status, answer.code, answer.message);
      else
        setTimeout(() => json(res, answer.body), Math.max(0, Number(script.reload?.hold_ms) || 0));
      return true;
    }
    if (answerScripted(res, script.status)) return true;
    if (list) {
      json(res, {
        format: record === null ? 1 : 2,
        stores: listedStores(),
        legacy: legacyRow(),
        split: splitRow(),
      });
      return true;
    }
    const name = decodeURIComponent((sessions ?? remove)[1]);
    if (remove !== null) {
      if (name === HOME) apiError(res, 400, "bad_request", "_home is never deleted by name");
      else if (record?.stores.some((store) => store.name === name))
        apiError(res, 409, "invalid_transition", `the record still names store ${name}`);
      else if (name === LEGACY && splitRow()?.state === "running")
        apiError(res, 409, "invalid_transition", "the split is running");
      else if (record === null || !isListed(name))
        apiError(res, 404, "not_found", `no store ${name}`);
      else json(res, deleteStore(name));
      return true;
    }
    const query = new URLSearchParams(sessions[2] ?? "");
    const limitText = query.get("limit");
    const limit = limitText === null ? SESSIONS_PAGE_MAX : Number(limitText);
    if (
      (limitText !== null && !/^\d+$/.test(limitText)) ||
      limit < 1 ||
      limit > SESSIONS_PAGE_MAX
    ) {
      apiError(res, 400, "bad_request", `limit is 1 to ${SESSIONS_PAGE_MAX}`);
      return true;
    }
    let after = null;
    if (query.get("cursor") !== null) {
      try {
        after = JSON.parse(Buffer.from(query.get("cursor"), "base64url").toString()).after;
      } catch {
        after = null;
      }
      if (typeof after !== "string") {
        apiError(res, 400, "bad_request", "this cursor is not one of this list's");
        return true;
      }
    }
    if (!isListed(name)) {
      apiError(res, 404, "not_found", `no store ${name}`);
      return true;
    }
    const idOf = (row) => String(row.session_id);
    const rows = storeSessions(name)
      .filter(isObject)
      .sort((a, b) => (idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0))
      .filter((row) => after === null || idOf(row) > after);
    const page = rows.slice(0, limit);
    const next =
      rows.length > limit
        ? Buffer.from(JSON.stringify({ after: idOf(page.at(-1)) })).toString("base64url")
        : null;
    json(res, { name, sessions: page, next });
    return true;
  };
  const server = createServer((req, res) => {
    // AR-8b — the credential first, on every route (CORS preflights aside,
    // which no native client sends): a 401 still carries the protocol header
    const refused = credentialRefusal(req.method ?? "GET", req.url, req.headers);
    if (refused !== null) {
      refuse(res, refused);
      return;
    }
    const rows = runtimeRows();
    // AR-8b — the project aggregates (bearer-only upstream)
    const aggregate =
      req.url === undefined
        ? null
        : /^\/api\/projects\/([^/?]+)\/(heatmap|usage|contribution|usage\/day)(?:\?.*)?$/.exec(
            req.url,
          );
    if (aggregate !== null) {
      logRequest(req.url);
      const script = scripted("FAKE_ROSETTAD_AGGREGATES", {});
      const source = script !== null && typeof script === "object" ? script : {};
      if (typeof source.status === "number" && source.status !== 200) {
        res.statusCode = source.status;
        res.setHeader("x-rosetta-protocol-version", String(protocol));
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ code: "not_ready", message: "scripted" }));
        return;
      }
      const figures = {
        tokens: 123,
        cost_micro_usd: 4210,
        billed_micro_usd: null,
        unpriced_tokens: 23,
        unrecorded_output: 0,
        reported_cost_adjustment_micro_usd: 0,
      };
      const url = new URL(req.url, "http://127.0.0.1");
      const route = aggregate[2];
      if (route === "heatmap") {
        json(res, source.heatmap ?? { days: [{ day: "2026-08-26", ...figures }] });
      } else if (route === "usage") {
        json(
          res,
          source.usage ?? {
            models: [{ day: "2026-08-26", model: "claude-opus-5", ...figures }],
            hours: [{ hour: 15, ...figures }],
          },
        );
      } else if (route === "contribution") {
        json(
          res,
          source.contribution ?? {
            rows: [
              {
                session_id: "s1",
                project_id: decodeURIComponent(aggregate[1]),
                commits: 1,
                edits: 2,
                loc: 30,
                messages: 41,
                ...figures,
              },
            ],
          },
        );
      } else {
        const day = url.searchParams.get("day") ?? "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
          res.statusCode = 400;
          res.setHeader("x-rosetta-protocol-version", String(protocol));
          res.end(JSON.stringify({ code: "bad_request", message: "Expected a YYYY-MM-DD date" }));
          return;
        }
        json(
          res,
          source.day_usage ?? {
            day,
            models: [{ hour: 16, model: "claude-opus-5-5", tokens: 123 }],
          },
        );
      }
      return;
    }
    // rosetta 0.1.17's, 2026-12-22 — what sessions used: FAKE_ROSETTAD_SPEND, counted by fake-spend.mjs
    if (req.url !== undefined && /^\/api\/spend(?:\?.*)?$/.test(req.url)) {
      logRequest(req.url);
      const query = new URL(req.url, "http://127.0.0.1").searchParams;
      const { status, body } = spendAnswer(scripted("FAKE_ROSETTAD_SPEND", {}), query);
      res.statusCode = status;
      json(res, body);
      return;
    }
    // TL (protocol 27) — the activity route (see the header)
    if (req.url !== undefined && /^\/api\/activity(?:\?.*)?$/.test(req.url)) {
      logRequest(req.url);
      const script = scripted("FAKE_ROSETTAD_ACTIVITY", {});
      const source = script !== null && typeof script === "object" ? script : {};
      if (typeof source.status === "number" && source.status !== 200) {
        res.statusCode = source.status;
        res.setHeader("x-rosetta-protocol-version", String(protocol));
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ error: { code: "not_found", message: "scripted" } }));
        return;
      }
      const url = new URL(req.url, "http://127.0.0.1");
      const since = Number(url.searchParams.get("since_ms"));
      const until = Number(url.searchParams.get("until_ms") ?? Date.now());
      const gap = Number(url.searchParams.get("gap_ms") ?? 900_000);
      if (!Number.isFinite(since) || !(until > since)) {
        res.statusCode = 400;
        res.setHeader("x-rosetta-protocol-version", String(protocol));
        res.end(JSON.stringify({ error: { code: "bad_request", message: "bad window" } }));
        return;
      }
      const named = url.searchParams.get("sessions")?.split(",");
      const turns = source.turns !== null && typeof source.turns === "object" ? source.turns : {};
      const withheld = Array.isArray(source.withheld) ? source.withheld : [];
      const sessions = sessionRows()
        .filter((row) => row.parent_session_id === null || row.parent_session_id === undefined)
        .filter((row) => named === undefined || named.includes(row.id))
        .filter(
          (row) => row.activity && row.activity.last_at >= since && row.activity.first_at <= until,
        )
        .sort((a, b) => b.activity.last_at - a.activity.last_at)
        .map((row) => ({
          session: row,
          turns: withheld.includes(row.id) ? [] : (turns[row.id] ?? []),
          turns_withheld: withheld.includes(row.id),
        }));
      json(res, {
        since_ms: since,
        until_ms: until,
        gap_ms: gap,
        sessions,
        truncated: source.truncated === true,
      });
      return;
    }
    // HR-V2 — the stores (the header)
    if (storesRoute(req, res)) return;
    if (req.url === "/api/status") {
      const search = searchScript();
      // HR-V2 — under format 2: one runtime row per (store, source), the stores, and the phase folded over them
      const stores = storeStatus();
      const pairs = record === null ? null : storeSources();
      const inStores = (shape) =>
        pairs === null
          ? rows.map(shape)
          : pairs.map(({ store, source }) => ({ ...shape(runtimeRowOf(source)), store }));
      const ingestPhase =
        stores === null ? phase : (stores.find((s) => s.phase !== "live")?.phase ?? "live");
      json(res, {
        protocol_version: protocol,
        schema_version: 1,
        canonical_ready: search.canonicalReady && (stores ?? []).every((s) => s.canonical_ready),
        // AR-5e — the REAL `SearchState` shape (it used to be the string
        // "ready" here, which no client's reader could fold)
        search: {
          readiness: search.readiness,
          progress: search.progress,
          projection_epoch: "epoch-1",
          revision: 42,
        },
        daemon: {
          started_at: startedAt,
          uptime_ms: Date.now() - startedAt,
          runtimes: inStores(live),
          hub: {
            subscribers: 0,
            rings: 0,
            session_mutations: 0,
            meta_events: 0,
            resyncs: 0,
            rings_evicted: 0,
            overflow_rewarms: 0,
          },
          ingest: {
            phase: censusPublished() ? ingestPhase : "discovering",
            runtimes: inStores(backfill),
            projects: [],
          },
          ...(stores === null ? {} : { stores }),
        },
      });
      return;
    }
    if (req.url === "/api/discoveries") {
      if (!censusPublished()) {
        json(res, { discoveries: [] });
        return;
      }
      // The roll call's counts (rosetta 0.1.16), scripted by FAKE_ROSETTAD_ROLL_CALL: a JSON object re-read per
      // request, `{"<kind>": {"conversations": 353, "held": 312}}`, each kind's columns laid over its row as written.
      // With no such file the rows are those of a daemon before the counts.
      const counts = scripted("FAKE_ROSETTAD_ROLL_CALL", {});
      json(res, {
        discoveries: [
          {
            kind: "claude-code",
            data_root: "~/.claude",
            installed: true,
            files: 3,
            bytes: 300,
            newest_modified_ms: 1_700_000_000_000,
            enabled: consentedKinds.includes("claude-code"),
          },
          {
            kind: "codex",
            data_root: "~/.codex",
            installed: false,
            files: 0,
            bytes: 0,
            newest_modified_ms: 0,
            enabled: false,
          },
        ].map((row) => ({ ...row, ...(counts[row.kind] ?? {}) })),
      });
      return;
    }
    if (req.url === "/api/runtimes") {
      json(res, { runtimes: rows });
      return;
    }
    if (req.url === "/api/projects") {
      logRequest(req.url);
      json(res, { projects: projectRows() });
      return;
    }
    // DS-6 — rosetta's bare list: the ROOTS, newest activity first
    if (req.url === "/api/sessions") {
      logRequest(req.url);
      json(res, { sessions: rootsNewestFirst(sessionRows()).slice(0, 100) });
      return;
    }
    if (req.url !== undefined && req.url.startsWith("/api/sessions?")) {
      logRequest(req.url);
      const url = new URL(req.url, "http://127.0.0.1");
      const wanted = (url.searchParams.get("native_session_id") ?? "")
        .split(",")
        .filter((id) => id !== "");
      const project = url.searchParams.get("project");
      const limit = clampLimit(url.searchParams.get("limit"), 100);
      const sessions = sessionRows().filter(
        (row) =>
          (wanted.length === 0 || wanted.includes(row.native_session_id)) &&
          (project === null || row.project_id === project),
      );
      json(res, { sessions: Number.isFinite(limit) ? sessions.slice(0, limit) : sessions });
      return;
    }
    // RO-13 — the recorded-file read, past the credential: the scripted index
    // records no file, so every target is rosetta's own 404 for a row with no
    // openable file (crates/server/src/http.rs `read_file_target`)
    if (req.url !== undefined && FILE_READ.test(req.url.split("?")[0])) {
      logRequest(req.url);
      res.statusCode = 404;
      res.setHeader("x-rosetta-protocol-version", String(protocol));
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          error: { code: "not_found", message: "no file at that recorded target" },
        }),
      );
      return;
    }
    // SP-6 — one backward page of a session's timeline, as the real server
    // pages it: `limit` clamped 1..1000 (default 100), `cursor` the previous
    // page's own (its session and watermark must match, else 410
    // `cursor_expired`), a 404 for a session the index does not hold
    const timelineRoute =
      req.url === undefined
        ? null
        : /^\/api\/sessions\/([^/?]+)\/timeline(?:\?(.*))?$/.exec(req.url);
    if (timelineRoute !== null) {
      logRequest(req.url);
      const id = decodeURIComponent(timelineRoute[1]);
      if (sessionRows().find((candidate) => candidate.id === id) === undefined) {
        res.statusCode = 404;
        res.setHeader("x-rosetta-protocol-version", String(protocol));
        res.end(JSON.stringify({ error: { code: "not_found", message: `no session ${id}` } }));
        return;
      }
      const query = new URLSearchParams(timelineRoute[2] ?? "");
      const limit = clampLimit(query.get("limit"), 100);
      let before = null;
      const cursor = query.get("cursor");
      if (cursor !== null) {
        let decoded = null;
        try {
          decoded = JSON.parse(cursor);
        } catch {
          decoded = null;
        }
        if (
          decoded === null ||
          decoded.session_id !== id ||
          decoded.watermark !== timelineWatermark() ||
          typeof decoded.before !== "number"
        ) {
          res.statusCode = 410;
          res.setHeader("x-rosetta-protocol-version", String(protocol));
          res.setHeader("content-type", "application/json");
          res.end(
            JSON.stringify({
              error: {
                code: "cursor_expired",
                message: "the timeline was rewritten; refetch from the head",
              },
            }),
          );
          return;
        }
        before = decoded.before;
      }
      json(res, timelinePage(id, limit, before));
      return;
    }
    // 2026-12-22 — a price file: kept byte for byte where FAKE_ROSETTAD_PRICES says, or refused as the real one does
    if (req.method === "POST" && req.url === "/api/pricing") {
      logRequest(req.url);
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const file = Buffer.concat(chunks);
        try {
          const { date } = JSON.parse(file.toString("utf8"));
          writeFileSync(process.env.FAKE_ROSETTAD_PRICES, file);
          json(res, { version: `prices@${date}`, date, built_in: false });
        } catch (error) {
          apiError(res, 400, "bad_request", `it does not parse: ${error.message}`);
        }
      });
      return;
    }
    const exportRoute =
      req.method === "POST" && req.url !== undefined ? ARTIFACT_EXPORT.exec(req.url) : null;
    if (exportRoute !== null) {
      logRequest(req.url);
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () =>
        answerExport(
          res,
          decodeURIComponent(exportRoute[1]),
          decodeURIComponent(exportRoute[2]),
          body,
        ),
      );
      return;
    }
    // MA-3a — one presentation's bytes, as inert octets: BEFORE the session
    // prefix below, which would read the rest of the path as a session id
    const contentRoute = req.url === undefined ? null : ARTIFACT_CONTENT.exec(req.url);
    if (contentRoute !== null) {
      logRequest(req.url);
      const sessionId = decodeURIComponent(contentRoute[1]);
      const publicationId = decodeURIComponent(contentRoute[2]);
      const script = artifactScript();
      const entry = script.entries.find(
        (candidate) =>
          candidate.publication.session_id === sessionId &&
          candidate.publication.id === publicationId,
      );
      const bytes = entry === undefined ? undefined : script.content[publicationId];
      if (typeof bytes !== "string") {
        apiError(res, 404, "not_found", "no captured artifact content");
        return;
      }
      res.setHeader("x-rosetta-protocol-version", String(protocol));
      res.setHeader("content-type", "application/octet-stream");
      res.setHeader("content-disposition", "attachment; filename=artifact.html");
      res.setHeader("x-content-type-options", "nosniff");
      res.setHeader("content-security-policy", "sandbox; default-src 'none'");
      res.setHeader("cache-control", "private, no-store");
      res.end(bytes);
      return;
    }
    // Whether an agent still holds a session (2026-12-19): `/api/session-sources?session_id=a,b[&fresh=1]`, scripted
    // by FAKE_ROSETTAD_SESSION_SOURCES, a JSON object re-read per request, `{"<session id>": true | false | null}`.
    // One row per asked id a scripted session row holds, in the order asked; an id the object does not name is
    // `null` ("cannot say"). With no such file the route is the 404 of a daemon from before it.
    if (
      req.url?.startsWith("/api/session-sources?") &&
      process.env.FAKE_ROSETTAD_SESSION_SOURCES !== undefined
    ) {
      logRequest(req.url);
      const url = new URL(req.url, "http://127.0.0.1");
      const verdicts = scripted("FAKE_ROSETTAD_SESSION_SOURCES", {});
      const held = new Set(sessionRows().map((row) => row.id));
      const sources = (url.searchParams.get("session_id") ?? "")
        .split(",")
        .filter((id) => held.has(id))
        .map((id) => ({ session_id: id, present: verdicts[id] ?? null }));
      json(res, { sources });
      return;
    }
    // 2026-12-22 — what a session's window holds: FAKE_ROSETTAD_CONTEXT, rosetta's answer for each session id. With no
    // script the route is not there, as in a daemon from before it.
    const asked = /^\/api\/sessions\/([^/?]+)\/context$/.exec(req.url ?? "");
    const windows = asked === null ? null : scripted("FAKE_ROSETTAD_CONTEXT", null);
    if (windows !== null) {
      logRequest(req.url);
      const answer = windows[decodeURIComponent(asked[1])];
      if (answer === undefined) apiError(res, 404, "not_found", "no such session");
      else json(res, answer);
      return;
    }
    // AR-5e — one session by canonical id: how a hit inside a delegated child
    // is walked up to the root a reader navigates to. An id the index does not
    // hold is a 404, exactly as the real server answers it.
    if (req.url !== undefined && req.url.startsWith("/api/sessions/")) {
      logRequest(req.url);
      const id = decodeURIComponent(req.url.slice("/api/sessions/".length).split("?")[0]);
      const row = sessionRows().find((candidate) => candidate.id === id);
      if (row === undefined) {
        res.statusCode = 404;
        res.setHeader("x-rosetta-protocol-version", String(protocol));
        res.end(JSON.stringify({ error: { message: `no session ${id}` } }));
        return;
      }
      json(res, { session: row });
      return;
    }
    // AR-5e — the find sheet's question
    if (req.url !== undefined && req.url.startsWith("/api/search")) {
      logRequest(req.url);
      const url = new URL(req.url, "http://127.0.0.1");
      const script = searchScript();
      const answers = script.readiness === "ready" || script.readiness === "catching-up";
      const state = {
        readiness: script.readiness,
        progress: script.progress,
        projection_epoch: "epoch-1",
        revision: 42,
      };
      if (!answers) {
        // rosetta reports the state explicitly; it never serves an empty success
        json(res, { state, hits: [] });
        return;
      }
      // `sessions=` names ROOTS; the real server widens each to every session
      // that rolls up to it before the backend sees the scope, so a hit inside
      // a delegated child answers for the root the reader named
      const named = (url.searchParams.get("sessions") ?? "").split(",").filter((id) => id !== "");
      const scope =
        named.length === 0
          ? named
          : [
              ...new Set([
                ...named,
                ...sessionRows()
                  .filter((row) => named.includes(row.root_session_id))
                  .map((row) => row.id),
              ]),
            ];
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const kind = url.searchParams.get("kind");
      const afterTs = url.searchParams.get("after_ts");
      const limit = clampLimit(url.searchParams.get("limit"), 300);
      const hits = script.hits.filter((hit) => {
        if (scope.length > 0 && !scope.includes(hit.session_id)) return false;
        if (
          q !== "" &&
          !String(hit.snippet ?? "")
            .toLowerCase()
            .includes(q)
        )
          return false;
        if (kind !== null && hit.kind !== kind) return false;
        if (afterTs !== null && Number(hit.at ?? 0) < Number(afterTs)) return false;
        return true;
      });
      // truncation is how a test makes fieldd's `clipped` true
      json(res, { state, hits: Number.isFinite(limit) ? hits.slice(0, limit) : hits });
      return;
    }
    // MA-3a — the library (see the header)
    if (
      req.url !== undefined &&
      (req.url === "/api/artifacts" || req.url.startsWith("/api/artifacts?"))
    ) {
      logRequest(req.url);
      const answer = artifactList(new URL(req.url, "http://127.0.0.1").searchParams);
      if (answer.status !== 200) {
        apiError(res, answer.status, answer.code, answer.message);
        return;
      }
      json(res, answer.body);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  // DS-6 — `/ws/meta`, the topology stream (see the header)
  const metaSockets = new Set();
  // SP-6 — the session sockets' ring identity; a scripted resync moves it
  let sessionEpoch = 1;
  // SP-6 — while the timeline control is scripted, each session socket's own
  // events (opened, with the control it read; resync fired; drop fired; a send
  // that failed; closed) are request-log lines under a `ws ` prefix: what the
  // fake SENT, so a frame a test never saw is placed on one side of the socket
  // or the other. The prefix keeps them apart from the reads a test counts.
  let sessionSockets = 0;
  const logSocket = (event) => {
    if (process.env.FAKE_ROSETTAD_TIMELINE_CONTROL !== undefined) logRequest(`ws ${event}`);
  };
  // the WebSocket server loads on the FIRST upgrade: a test that never opens
  // the stream (the supervisor's kill matrix) starts the fake as fast as ever
  let wss = null;
  const metaServer = async () => {
    if (wss === null) {
      const { WebSocketServer } = await import("ws");
      wss = new WebSocketServer({
        noServer: true,
        // AR-8b — a credentialed browser upgrade offers `rosetta` beside its
        // credential entry; the daemon selects `rosetta`, never the credential
        handleProtocols: (protocols) => (protocols.has("rosetta") ? "rosetta" : false),
      });
      wss.on("headers", (headers) => headers.push(`x-rosetta-protocol-version: ${protocol}`));
    }
    return wss;
  };
  const mirror = () => ({
    runtimes: runtimeRows(),
    projects: projectRows(),
    sessions: sessionRows(),
  });
  const metaSnapshot = () => ({ frame: "meta_snapshot", ...mirror() });
  /** `type:id` → the row's JSON as last broadcast */
  let lastMirror = new Map();
  const keyed = (state) => {
    const out = new Map();
    for (const [type, list] of [
      ["runtime", state.runtimes],
      ["project", state.projects],
      ["session", state.sessions],
    ]) {
      for (const row of list) {
        if (row !== null && typeof row === "object" && typeof row.id === "string") {
          out.set(`${type}:${row.id}`, { type, row, json: JSON.stringify(row) });
        }
      }
    }
    return out;
  };
  let control = {
    resync: undefined,
    drop: undefined,
    artifactsChanged: undefined,
    usageMoved: undefined,
  };
  const readControl = () => {
    const next = scripted("FAKE_ROSETTAD_META_CONTROL", {});
    return next !== null && typeof next === "object" ? next : {};
  };
  control = { ...readControl() };
  setInterval(() => {
    if (metaSockets.size === 0) return;
    const now = keyed(mirror());
    for (const [key, entry] of now) {
      if (lastMirror.get(key)?.json === entry.json) continue;
      // a CHANGED or NEW row: its full self, unstamped (rosetta's meta stream)
      const frame = JSON.stringify({
        frame: "mutation",
        stamp: null,
        mutation: { type: entry.type, ...entry.row },
      });
      for (const ws of metaSockets) ws.send(frame);
    }
    // a row that disappeared is sent as NOTHING — there is no removal event
    lastMirror = now;
    const next = readControl();
    if (next.resync !== undefined && next.resync !== control.resync) {
      for (const ws of metaSockets) {
        ws.send(JSON.stringify({ frame: "resync" }));
        ws.send(JSON.stringify(metaSnapshot()));
      }
    }
    if (next.artifactsChanged !== undefined && next.artifactsChanged !== control.artifactsChanged) {
      const frame = JSON.stringify({
        frame: "mutation",
        stamp: null,
        mutation: { type: "artifacts_changed", revision: next.artifactsChanged },
      });
      for (const ws of metaSockets) ws.send(frame);
    }
    if (next.usageMoved !== undefined && next.usageMoved.n !== control.usageMoved?.n) {
      const frame = JSON.stringify({
        frame: "mutation",
        stamp: null,
        mutation: { type: "usage_moved", root_session_id: next.usageMoved.root },
      });
      for (const ws of metaSockets) ws.send(frame);
    }
    if (next.drop !== undefined && next.drop !== control.drop) {
      for (const ws of metaSockets) ws.close(1011, "scripted drop");
    }
    control = { ...next };
  }, 40).unref();
  server.on("upgrade", (req, socket, head) => {
    const sessionSocket = /^\/ws\/sessions\/([^/?]+)(?:\?.*)?$/.exec(req.url ?? "");
    if (req.url !== "/ws/meta" && sessionSocket === null) {
      socket.destroy();
      return;
    }
    // rosetta's `require_local_origin`: a native client sends no Origin; a
    // browser's must be loopback — or, since RO-1, one `--allow-origin` named
    const origin = req.headers.origin;
    if (!originAllowed(origin)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    // AR-8b — the credential, checked at the upgrade (an open socket is not
    // re-checked: AUTH.md §3)
    const refusedUpgrade = credentialRefusal("GET", req.url, req.headers);
    if (refusedUpgrade !== null) {
      socket.write(
        `HTTP/1.1 401 Unauthorized\r\nx-rosetta-protocol-version: ${protocol}\r\nx-rosetta-auth: ${refusedUpgrade}\r\ncontent-length: 0\r\n\r\n`,
      );
      socket.destroy();
      return;
    }
    if (sessionSocket !== null) {
      // SP-6 — the session stream in rosetta's own shape (ws.rs): a hello
      // stamped at the ring's position, a `timeline_snapshot` of the newest
      // SNAPSHOT_LIMIT rows (oldest first, a cursor to the older page, the
      // watermark), then one `message` mutation per row the scripted file
      // adds or changes, at-least-once and keyed by `timeline_id`; a scripted
      // `resync` is the barrier (`resync`, then a replacement snapshot under a
      // new epoch), a scripted `drop` closes the socket. A session the index
      // does not hold greets and then errors, exactly as the real server does
      // (`snapshot read failed`, then the socket ends).
      const id = decodeURIComponent(sessionSocket[1]);
      void metaServer().then((sessions) =>
        sessions.handleUpgrade(req, socket, head, (ws) => {
          let epoch = sessionEpoch;
          let seq = 0;
          const stamp = () => ({ epoch, seq });
          ws.send(JSON.stringify({ frame: "hello", protocol_version: protocol, stamp: stamp() }));
          if (sessionRows().find((row) => row.id === id) === undefined) {
            ws.send(
              JSON.stringify({
                frame: "error",
                error: { code: "internal", message: "snapshot read failed" },
              }),
            );
            ws.close(1000);
            return;
          }
          const socketId = `${id}#${++sessionSockets}`;
          const sent = (what) => (error) => {
            if (error) logSocket(`${socketId} send ${what} failed: ${error.message}`);
          };
          const snapshot = () => {
            const page = timelinePage(id, SNAPSHOT_LIMIT, null);
            ws.send(
              JSON.stringify({
                frame: "timeline_snapshot",
                stamp: stamp(),
                entries: page.entries,
                timeline_meta: { tasks: [], workflows: [], plans: [], artifacts: [] },
                cursor: page.cursor,
                watermark: page.watermark,
              }),
              sent("timeline_snapshot"),
            );
            return page.entries.length;
          };
          // The baseline the poll diffs against is read BEFORE the snapshot
          // goes out: a client that has the snapshot may change the scripted
          // files at once (a test's next line), and a baseline read after that
          // change takes it for the starting state — a resync asked for was
          // then never fired (index-timeline's barrier row, 2026-10-12: the
          // socket "opened" with resync already in its control).
          let last = new Map(timelineRows(id).map((row) => [row.timeline_id, JSON.stringify(row)]));
          let control = { ...timelineControl() };
          snapshot();
          logSocket(`${socketId} opened epoch=${epoch} control=${JSON.stringify(control)}`);
          const poll = setInterval(() => {
            if (ws.readyState !== 1) return;
            const next = timelineControl();
            if (next.drop !== undefined && next.drop !== control.drop) {
              control = { ...next };
              logSocket(`${socketId} drop fired`);
              ws.close(1011, "scripted drop");
              return;
            }
            if (next.resync !== undefined && next.resync !== control.resync) {
              control = { ...next };
              sessionEpoch += 1;
              epoch = sessionEpoch;
              seq = 0;
              ws.send(JSON.stringify({ frame: "resync" }), sent("resync"));
              const rows = snapshot();
              logSocket(`${socketId} resync fired epoch=${epoch} rows=${rows}`);
              last = new Map(timelineRows(id).map((row) => [row.timeline_id, JSON.stringify(row)]));
              return;
            }
            control = { ...next };
            const now = new Map();
            for (const row of timelineRows(id)) {
              const encoded = JSON.stringify(row);
              now.set(row.timeline_id, encoded);
              if (last.get(row.timeline_id) === encoded) continue;
              seq += 1;
              ws.send(
                JSON.stringify({
                  frame: "mutation",
                  stamp: stamp(),
                  mutation: { type: "message", ...row },
                }),
              );
            }
            last = now;
          }, 40);
          poll.unref();
          ws.on("close", (code) => {
            clearInterval(poll);
            logSocket(`${socketId} closed ${code}`);
          });
          ws.on("error", (error) => {
            clearInterval(poll);
            logSocket(`${socketId} error ${error.message}`);
          });
        }),
      );
      return;
    }
    // the stream is a socket, not a READ: it never enters the request log
    // (a test that counts the reads a door made must not count the follower)
    void metaServer().then((meta) =>
      meta.handleUpgrade(req, socket, head, (ws) => {
        const state = mirror();
        ws.send(JSON.stringify({ frame: "hello", protocol_version: protocol, stamp: null }));
        ws.send(JSON.stringify({ frame: "meta_snapshot", ...state }));
        if (metaSockets.size === 0) lastMirror = keyed(state);
        metaSockets.add(ws);
        ws.on("close", () => metaSockets.delete(ws));
        ws.on("error", () => metaSockets.delete(ws));
      }),
    );
  });

  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    let announce = null;
    if (announceDir !== undefined) {
      mkdirSync(announceDir, { recursive: true });
      announce = join(announceDir, `${process.pid}.json`);
      writeFileSync(
        announce,
        `${JSON.stringify({
          schema: "rosetta-daemon/1",
          origin: `http://127.0.0.1:${port}`,
          pid: process.pid,
          protocol_version: protocol,
          db,
          started_at: Date.now(),
        })}\n`,
      );
    }
    // The guard is armed BEFORE the ready line: a parent that reads the line
    // may stop the daemon at once, and a SIGINT that lands while no listener
    // is installed takes Node's default — the process dies without cleanup,
    // its announce file outliving it (two gate reds, ~0.3 s rows, 2026-10-12).
    const cleanup = () => {
      if (announce !== null) rmSync(announce, { force: true });
    };
    onStop(() => {
      cleanup();
      process.exit(0);
    });
    const origin =
      mode === "bad-origin" ? `http://example.com:${port}` : `http://127.0.0.1:${port}`;
    const ready = {
      event: "ready",
      origin,
      protocol_version: mode === "wrong-protocol" ? 1 : protocol,
      // AR-8b — which modes are on, never the secrets; a daemon from before
      // RO-1 (`no-auth`) says nothing about access at all
      ...(mode === "no-auth"
        ? {}
        : { auth: { bearer: bearer !== null, grants: grantKey !== null, origins: allowOrigins } }),
      ...(announce !== null ? { announce } : {}),
    };
    process.stdout.write(`${JSON.stringify(ready)}\n`);
    if (phase === "awaiting_consent") {
      process.stdout.write("no enrolled agents — choose in the app (or pass --all-agents)\n");
    }
    if (mode === "crash-after-ready") {
      setTimeout(() => {
        // a crash keeps its announce file behind, exactly like a real SIGKILL
        process.stderr.write("fake rosettad: simulated crash after ready\n");
        process.exit(3);
      }, 60);
    }
  });
}
