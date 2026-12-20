import type {
  AgentProviderSummary,
  IndexSession,
  ProjectIntentParams,
  ProjectPlace,
  ProjectSuggestion,
  ProjectSummary,
} from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { projectInk } from "@vibefield/design-kit/project-ink";
import type { SessionRow } from "@vibefield/rosetta-protocol";
import type {
  RoomAct,
  RoomFilter,
  RoomFolder,
  RoomFolderGroup,
  RoomFolders,
  RoomHostInputs,
  RoomMenuGroup,
  RoomMenuItem,
  RoomProjectRow,
  RoomRename,
  RoomSection,
  RoomSessionFoot,
  RoomSessionRow,
} from "@vibefield/rosetta-room";
import { type ReactElement, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { GHOST_ROW_ACT, GHOST_ROW_LABEL } from "../account/link";
import type { StackThing } from "../frame/apps/session-stack";
import { AGENT_SESSION_MISSING, FOLDER_MISSING } from "../godview/launcher-doors";
import { OS_LABEL, OsMark } from "../godview/os-marks";
import type { StickerDoorClient } from "../godview/pane-stickers/sticker-art";
import { hostKeyOf, type NewAgentAsk, type SessionTarget } from "./acts";
import { HISTORY_FOOT_PX, HistoryFoot, type HistoryFootAct } from "./HistoryFoot";
import {
  deviceOf,
  elsewhereCounts,
  elsewhereDeviceOf,
  folderKeyOf,
  type HistoryHostModel,
  type HostDevice,
  isLive,
  liveCountOf,
  placeOfKey,
  sessionsOf,
  usualPlaceOf,
  workingIn,
} from "./host-model";
import {
  controlsPageGroups,
  FIRST_PAGE,
  firstPageGroups,
  type HeldModels,
  type LaunchContext,
  type LaunchPage,
  modelsPageGroups,
  pageHolds,
} from "./launch";
import { sentence } from "./reason-words";

// HISTORY BY PROJECT, AS THE ROOM DRAWS IT (PJ-4's second half; H1 "we map,
// the room draws"; rosetta `host-inputs.ts`, ROOM API v1/v2). Everything here
// is a host input the room draws in its own vocabulary and never interprets
// (A-D9): a colour, marks, sections, row and head acts, ③'s folders, chips. It
// is PURE — `historyHostInputs(model, state, acts)` over the host model
// (`host-model.ts`), the controller's small UI state (filters, a home) and
// its acts (`acts.ts`) — so the product and the catalog draw the same thing
// over different data. The room calls these during its render: the controller
// memoizes the whole object per model and state (ROOM API v1).
//
// What each one is, in the record's words (thinking-project-places.md §6.1,
// DESIGN.md §8 "History by project"):
//   R1 the project's ink (§2.9), never the room's dealt tint;
//   R2 one OS mark per desktop the project lives on, left-aligned, faint
//      while asleep (PJ-D24, PJ-L6), "n sessions on Studio" (H3), "n live";
//   R3 Live now first, Pinned, the projects in the room's order, Temporary
//      one folded row at the foot (H5), Hidden folded under it (H4) — and in
//      a project, Live now first, its days, and Temporary's sessions older
//      than 14 days behind "Show older";
//   R4 a session's mark and folder in the id slot, Resume or Jump to — or the
//      reason — at its end (PJ-D9), and a device-qualified host key;
//   R5 New agent (H6) in ②'s head, the suggestions in its card; PJ-6 — its
//      ways to start are `launch.ts`'s pages;
//   R6 ③'s head as every folder by desktop — one on another desktop says
//      "Files stay on Studio" (PJ-D22) and is never opened here;
//   R7 a desktop chip over the list, an agent chip over a project;
//   H4 (ROOM API v3, James's slots) each project act where it acts: a `···`
//      in ②'s head holding pin and hide, the same `···` at ①'s row end,
//      "Not part of this project" on ③'s folder row, rename on ②'s name;
//   R12 (HB-D1…HB-D4 (a), 2026-12-17) ④'s foot, the session's row as its
//      Godview pane wears it: what it made, Godview or Resume (or why
//      neither), what it holds (`HistoryFoot.tsx`); ④'s head keeps none.

/* ── the state the controller keeps, and its acts ──────────────────────── */

export interface HistoryHostState {
  /** ①'s desktop chip: a desktop's id, or null for any */
  readonly desktop: string | null;
  /** ②'s agent chip: a catalog id, or null for any */
  readonly agent: string | null;
  /** each project's suggestions, once `project.get` answered them (PJ-D16) */
  readonly suggestions: ReadonlyMap<string, readonly ProjectSuggestion[]>;
  /** the window's home, so a path under it reads `~/…` (AR-8 L2) */
  readonly home: string | null;
  /** PJ-6 — the page New agent's rows are on (`launch.ts`) */
  readonly page: LaunchPage;
  /** PJ-6 — each agent's own picker under each Agent Profile, as asked of
   * fieldd (`agent.models`), by `modelsKey` */
  readonly models: ReadonlyMap<string, HeldModels>;
  /** the clock a picker's age is said against (absent: the wall's) */
  readonly clock?: (() => number) | undefined;
  /** What a refused Resume said is missing, by session, in a row's own words (2026-12-19): the folder, or the
   * agent's session. A press's refusal is a fresher reading than the listing the rows were drawn from, and the
   * room lists again only when fieldd pings, which a refusal does not cause: so the row says it from that press
   * on. Let go when History is shown again, which starts from the listing's words. */
  readonly refused: ReadonlyMap<string, string>;
}

/** A6 (2026-12-03; DESIGN.md §8 "What a session made, in the pane's other corner"; AP-D7 (a)) — what the chosen
 * session made: its things, newest first, and how one opens. HB-D1 (a), 2026-12-17: they stand at ④'s foot. */
export interface HistoryMade {
  /** the session it is of: rosetta's, the room's `SessionRow.id` */
  readonly sessionId: string;
  readonly things: readonly StackThing[];
  readonly open: (thing: StackThing) => void;
}

export const NO_HOST_STATE: HistoryHostState = {
  desktop: null,
  agent: null,
  suggestions: new Map(),
  home: null,
  page: FIRST_PAGE,
  models: new Map(),
  refused: new Map(),
};

export interface HistoryHostActs {
  setDesktop(desktop: string | null): void;
  setAgent(agent: string | null): void;
  resume(target: SessionTarget): void;
  jump(target: SessionTarget): void;
  newAgent(ask: NewAgentAsk): void;
  /** H4 — an act on a project, and the words its outcome is said in */
  intent(params: ProjectIntentParams, words: { done: string; verb: string }): void;
  /** H4 — rename a project: resolves once fieldd took it, rejects with an
   * Error in the intent's own words (the room says them under the field) */
  rename(key: string, name: string): Promise<void>;
  /** ③ shows a folder of a project now (R6's `onShow`) */
  shown(project: string, folder: string | null): void;
  /** PJ-6 — turn New agent's rows to `page` (the controller asks the picker a
   * models page needs, and opens the rows again on it) */
  page(page: LaunchPage): void;
  /** TS-4 (TS-D7) — offered while this Mac is not connected: the desktop chip
   * ends on a ghost row, Your other devices · Connect…, that opens the Connect
   * door; absent otherwise */
  connect?: (() => void) | undefined;
}

/* ── small parts the room draws where it is told ──────────────────────── */

/** A path under the window's home as `~/…`, else in full. */
export function homePath(path: string, home: string | null): string {
  if (home === null || home === "") return path;
  const base = home.endsWith("/") ? home.slice(0, -1) : home;
  if (path === base) return "~";
  return path.startsWith(`${base}/`) ? `~${path.slice(base.length)}` : path;
}

/** FitPath (PJ §6.1): a path that drops whole leading folders until it fits
 * its slot (`~/Projects/p/vibe-field` → `…/p/vibe-field` → `…/vibe-field`),
 * never a folder cut mid-word; the whole path is its title. */
export function FitPath({ path }: { path: string }): ReactElement {
  const names = path.split("/").filter((name, index) => name !== "" || index === 0);
  const [drop, setDrop] = useState({ path, drop: 0 });
  const dropped = drop.path === path ? drop.drop : 0;
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || el.clientWidth <= 0) return;
    if (el.scrollWidth > el.clientWidth + 0.5 && dropped < names.length - 1)
      setDrop({ path, drop: dropped + 1 });
  });
  const shown = dropped === 0 ? path : `…/${names.slice(dropped).join("/")}`;
  return (
    <span ref={ref} className="vf-history-fitpath" title={path}>
      {shown}
    </span>
  );
}

/** One desktop's mark (PJ-D24): its OS, never a hue; faint while asleep. */
export function DeviceMark({ device }: { device: HostDevice }): ReactElement {
  const words = `${device.name}${device.here ? " (here)" : ""}${device.asleep ? " · asleep" : ""}`;
  return (
    <span
      className="vf-history-mark"
      data-asleep={device.asleep ? "true" : undefined}
      title={words}
      aria-label={`${OS_LABEL[device.os]} — ${words}`}
      role="img"
    >
      <OsMark os={device.os} size={11} />
    </span>
  );
}

/** A session act's glyph (`start`, `resume`, `jump`): 16, never under 15 (SG-D2 (a), 2026-12-01; DESIGN.md §13 "The
 * session act"). The room's slot sizes a glyph by its place, and VibeField's sheet over the room
 * (`history-room-acts.css`) holds a session act to that law there: 15 in a row, 16 on ②'s New agent. ④'s foot draws
 * its own act at 16 (`HistoryFoot.tsx`, HB-D2 (a)). */
const SESSION_ACT_GLYPH = 16;

/** An act's content: its glyph, then its word. */
function glyphAct(
  glyph: "resume" | "jump" | "start" | "ellipsis" | "chevron",
  word?: string,
): ReactNode {
  const size = glyph === "resume" || glyph === "jump" || glyph === "start" ? SESSION_ACT_GLYPH : 13;
  return (
    <span className="vf-history-act">
      <FieldGlyph name={glyph} size={size} />
      {word !== undefined && <span>{word}</span>}
    </span>
  );
}

/* ── R4 / R5 ④: a session's act ────────────────────────────────────────── */

/** The provider a session ran under, as this desktop offers it now. */
function providerOf(
  model: HistoryHostModel,
  session: IndexSession,
): AgentProviderSummary | undefined {
  return model.providers.find((provider) => provider.id === session.provider);
}

/** The place a session's folder is, in its project (fieldd's join, R6). */
function placeOfSession(model: HistoryHostModel, session: IndexSession): ProjectPlace | undefined {
  if (session.place === undefined || session.projectKey === undefined) return undefined;
  const project = model.projects.get(session.projectKey);
  return project?.places.find(
    (place) =>
      place.ref.placeId === session.place?.placeId && place.ref.device === session.place.device,
  );
}

/** Why a session cannot be resumed from here, read from what the model
 * holds (the launcher's words), or null. The press reads it again whole
 * (`readResume`), so a folder missing since the scan is still said then. */
export function resumeWaits(model: HistoryHostModel, session: IndexSession): string | null {
  // DS-7 — a session another desktop holds is acted on THERE (routed acts are
  // PJ-8's): its row says where, quiet, in the act's place (DESIGN.md §8)
  const elsewhere = elsewhereDeviceOf(session, model.self);
  if (elsewhere !== null) {
    const device = deviceOf(model, elsewhere);
    return device.asleep ? `${device.name} is asleep` : `ran on ${device.name}`;
  }
  // the empty pane launcher's own words and order (`launcher-doors.ts`'s
  // `unresumable`): a folder missing before an install, which a person can fix
  if (session.provider === undefined || session.nativeSessionId === "") return "can’t resume";
  const provider = providerOf(model, session);
  if (provider === undefined) return "not offered here";
  if (!provider.resumable || provider.offers?.resume === false) return "can’t resume";
  const place = placeOfSession(model, session);
  if (place !== undefined && !place.mounted) return "its volume is not connected";
  if (place !== undefined && !place.exists) return FOLDER_MISSING;
  if (session.agentSessionExists === false) return AGENT_SESSION_MISSING;
  if (!provider.available) return "not installed";
  return null;
}

/** Everything Resume waits for, in the rows' words: the row's own reason
 * (`resumeWaits`), and after a missing folder the agent's session when that is
 * missing too. A row says the first; the conversation's foot says them all.
 * What a refused Resume said is missing (`state.refused`) counts as the
 * listing's own word for it does, the folder before the agent's session. */
function resumeReasons(
  model: HistoryHostModel,
  state: HistoryHostState,
  session: IndexSession,
): readonly string[] {
  const waits = resumeWaits(model, session);
  // a reason that is not about something missing stands alone, as it did
  if (waits !== null && waits !== FOLDER_MISSING && waits !== AGENT_SESSION_MISSING) return [waits];
  const refused = state.refused.get(session.sessionId);
  return [
    ...(waits === FOLDER_MISSING || refused === FOLDER_MISSING ? [FOLDER_MISSING] : []),
    ...(session.agentSessionExists === false || refused === AGENT_SESSION_MISSING
      ? [AGENT_SESSION_MISSING]
      : []),
  ];
}

function targetOf(model: HistoryHostModel, session: IndexSession): SessionTarget {
  return {
    sessionId: session.sessionId,
    nativeSessionId: session.nativeSessionId,
    folder: session.cwd ?? null,
    hostKey: hostKeyOf(session.device ?? model.self ?? "", session.sessionId),
  };
}

/** Where a session stands for its act: running here (P3), resumable, or
 * neither, with the reason (PJ-D9). Its row (R4) and ④'s foot (R12) read it. */
type SessionStanding =
  | { readonly kind: "jump" }
  | { readonly kind: "resume" }
  | { readonly kind: "reason"; readonly reasons: readonly [string, ...string[]] };

function standingOf(
  model: HistoryHostModel,
  state: HistoryHostState,
  session: IndexSession,
): SessionStanding {
  if (isLive(model, session)) return { kind: "jump" };
  const [first, ...rest] = resumeReasons(model, state, session);
  return first === undefined ? { kind: "resume" } : { kind: "reason", reasons: [first, ...rest] };
}

/** A session row's act (R4) — Jump to while it runs here, else Resume — or
 * the reason it has none. */
function sessionAct(
  model: HistoryHostModel,
  state: HistoryHostState,
  session: IndexSession,
  acts: HistoryHostActs,
): { act?: RoomAct; reason?: ReactNode } {
  const target = targetOf(model, session);
  const standing = standingOf(model, state, session);
  if (standing.kind === "reason")
    return { reason: <span className="vf-history-reason">{standing.reasons[0]}</span> };
  if (standing.kind === "jump")
    return {
      act: {
        key: "jump",
        label: "Jump to this session",
        content: glyphAct("jump", "Jump to"),
        onPress: () => acts.jump(target),
      },
    };
  return {
    act: {
      key: "resume",
      label: "Resume this session",
      content: glyphAct("resume", "Resume"),
      onPress: () => acts.resume(target),
    },
  };
}

/** ④'s foot's middle (HB-D2 (a)): Godview while the session runs here, else
 * Resume, else the reason in the row's own words: every missing thing for a
 * stale conversation, where the row says one. */
function footAct(
  model: HistoryHostModel,
  state: HistoryHostState,
  session: IndexSession,
  acts: HistoryHostActs,
): HistoryFootAct {
  const target = targetOf(model, session);
  const standing = standingOf(model, state, session);
  if (standing.kind === "jump") return { kind: "jump", onPress: () => acts.jump(target) };
  if (standing.kind === "resume") return { kind: "resume", onPress: () => acts.resume(target) };
  return standing;
}

/* ── R6: ③'s folders ───────────────────────────────────────────────────── */

function placeDetail(model: HistoryHostModel, place: ProjectPlace): string | undefined {
  const working = workingIn(model, place);
  const parts = [
    place.branch,
    working > 0
      ? `${working} working`
      : place.sessions > 0
        ? `${place.sessions} ${place.sessions === 1 ? "session" : "sessions"}`
        : null,
  ].filter((part): part is string => typeof part === "string" && part !== "");
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** Why a folder cannot be opened here — ③ draws this instead (R6's
 * `elsewhere`) — or undefined. A folder that is not there says so over its
 * path (`label`, as ③'s head spells it). */
function elsewhereOf(
  place: ProjectPlace,
  device: HostDevice,
  label: string,
): ReactElement | undefined {
  const line = (words: string) => <span className="vf-history-elsewhere">{words}</span>;
  if (!device.here)
    return line(
      device.asleep
        ? `${device.name} is asleep — its files stay on ${device.name}`
        : `Files stay on ${device.name}`,
    );
  if (!place.mounted) return line("Its volume is not connected");
  if (!place.exists)
    return (
      <span className="vf-history-elsewhere" data-state="missing">
        <b className="vf-history-elsewhere__what">{sentence(FOLDER_MISSING)}</b>
        <span className="vf-history-elsewhere__path">{label}</span>
      </span>
    );
  return undefined;
}

function foldersOf(
  model: HistoryHostModel,
  project: ProjectSummary,
  state: HistoryHostState,
  acts: HistoryHostActs,
): RoomFolders {
  const groups: RoomFolderGroup[] = [];
  let count = 0;
  for (const device of model.devices) {
    const places = project.places.filter((place) => place.ref.device === device.id);
    if (places.length === 0) continue;
    count += places.length;
    groups.push({
      key: device.id,
      title: (
        <span className="vf-history-group">
          <DeviceMark device={device} />
          <span>{device.name}</span>
          {device.here ? <small>here</small> : device.asleep ? <small>asleep</small> : null}
        </span>
      ),
      folders: places.map((place): RoomFolder => {
        const path = place.path ?? place.name;
        const label = homePath(path, device.here ? state.home : null);
        const elsewhere = elsewhereOf(place, device, label);
        const split = folderAct(project, place, acts);
        return {
          key: folderKeyOf(place),
          path,
          mark: <DeviceMark device={device} />,
          label,
          ...(placeDetail(model, place) !== undefined ? { detail: placeDetail(model, place) } : {}),
          ...(place.worktreeOf !== undefined ? { depth: 1 as const } : {}),
          ...(split !== undefined ? { act: split } : {}),
          // lane room's finding 4: an elsewhere folder leaves the worktree
          // engine on its last root, so ITS caption names it — always
          ...(elsewhere !== undefined
            ? {
                caption: [device.here ? null : device.name, place.branch ?? place.name]
                  .filter((part): part is string => part !== null && part !== undefined)
                  .join(" · "),
                elsewhere,
              }
            : {}),
        };
      }),
    });
  }
  const usual = usualPlaceOf(model, project);
  return {
    groups,
    ...(usual !== undefined ? { initial: folderKeyOf(usual) } : {}),
    of: (session: SessionRow) => {
      const own = model.sessions.get(session.root_session_id) ?? model.sessions.get(session.id);
      const place = own === undefined ? undefined : placeOfSession(model, own);
      return place === undefined ? null : folderKeyOf(place);
    },
    filterAfter: 9,
    filterPlaceholder: `Filter ${count} folders`,
    onShow: (key) => acts.shown(project.key, key),
  };
}

/** HN-7 — ③ for a project the model lacks (rosetta's own unassigned bucket,
 * which is no project of fieldd's): no folders, but ③ says it shows none. The
 * room calls `onShow` only while its host lists a project's folders, and the
 * line's create follows every project the room shows; this one reads as none
 * (`HistoryView`). */
function noFoldersOf(project: string, acts: HistoryHostActs): RoomFolders {
  return { groups: [], onShow: (key) => acts.shown(project, key) };
}

/* ── R5 ②: New agent and the project's acts ────────────────────────────── */

/** Where something new of a project starts on this desktop. */
export interface StartPlace {
  readonly place: ProjectPlace | undefined;
  readonly device: HostDevice | undefined;
  /** the folder's path; null when the project has no folder to start in */
  readonly path: string | null;
  /** why nothing can start there, in New agent's words — or null: then
   * `path` is the folder to start in */
  readonly why: string | null;
}

/** PJ-D8 — the folder ③ shows (`folder`, its key), else the project's usual
 * place here, and why nothing can start there: another desktop's (until
 * routed acts), a volume not connected, a folder missing, or none here at all.
 * New agent's reading and words, and History's New terminal's reading (HN-7,
 * LN-D2; its words, `newTerminalWhy`): one reading, so the two never disagree
 * about where "here" is. */
export function startPlaceOf(
  model: HistoryHostModel,
  project: ProjectSummary,
  folder: string | null,
): StartPlace {
  const place = placeOfKey(project, folder) ?? usualPlaceOf(model, project);
  const device = place === undefined ? undefined : deviceOf(model, place.ref.device);
  const path = place?.path ?? place?.name ?? null;
  let why: string | null = null;
  if (place === undefined || path === null) why = "no folder of this project is here to start in";
  else if (device !== undefined && !device.here)
    why = `it starts on ${device.name} — not from here until routed acts (DS-2)`;
  else if (!place.mounted) why = "its volume is not connected";
  else if (!place.exists) why = "the folder is missing";
  return { place, device, path, why };
}

/** HN-7 — why History's New terminal cannot open where ③ shows, or null: New
 * agent's reading and words (`startPlaceOf`), but a folder on another desktop
 * is History's own to say, by the desktop it is on — "vibe-field is on Mac
 * mini" (DESIGN.md §8 "History"), never a track code. */
export function newTerminalWhy(project: ProjectSummary, start: StartPlace): string | null {
  if (start.why === null) return null;
  const there = start.device?.here === false ? start.device : undefined;
  return there === undefined ? start.why : `${project.name} is on ${there.name}`;
}

function newAgentAct(
  model: HistoryHostModel,
  project: ProjectSummary,
  folder: string | null,
  state: HistoryHostState,
  acts: HistoryHostActs,
): RoomAct {
  const { place, device, path, why } = startPlaceOf(model, project, folder);
  const where = path === null ? "" : homePath(path, device?.here === true ? state.home : null);
  const working = place === undefined ? 0 : workingIn(model, place);
  // what is true of the folder — never where it is drawn: ③ is a column the
  // person may have closed (Electron's photographs, PJ-4)
  const facts = [
    place?.branch,
    working === 1
      ? "1 agent is already working there"
      : working > 1
        ? `${working} agents are already working there`
        : null,
  ]
    .filter((part): part is string => typeof part === "string" && part !== "")
    .join(" · ");
  const startsIn: RoomMenuGroup = {
    key: "starts-in",
    title: "Starts in",
    items: [
      {
        key: "where",
        ...(device !== undefined ? { mark: <DeviceMark device={device} /> } : {}),
        label: where === "" ? "nowhere yet" : where,
        ...(why !== null ? { detail: why, disabled: true } : facts === "" ? {} : { detail: facts }),
      },
    ],
  };
  // PJ-6 — the ways to start there (`launch.ts`): the page New agent's rows
  // were turned to, for this project and folder, else the first
  const context: LaunchContext = {
    project: project.key,
    folder,
    providers: model.providers,
    profileSets: model.profileSets,
    recipe: project.recipe,
    models: state.models,
    why,
    now: (state.clock ?? Date.now)(),
    start:
      path === null
        ? null
        : (choice) =>
            acts.newAgent({
              provider: choice.provider,
              ...(choice.profileSet !== undefined ? { profileSet: choice.profileSet } : {}),
              ...(choice.modelSelection !== undefined
                ? { modelSelection: choice.modelSelection }
                : {}),
              cwd: path,
              where,
            }),
    page: (page) => acts.page(page),
  };
  const back = <FieldGlyph name="chevron" size={13} turn={180} />;
  const page = pageHolds(state.page, project.key, folder) ? state.page : FIRST_PAGE;
  let groups: RoomMenuGroup[];
  let filterAfter: number | undefined;
  let count = 0;
  if (page.kind === "models") {
    const models = modelsPageGroups(context, page, back);
    groups = [startsIn, ...models.groups];
    count = models.count;
    filterAfter = 9;
  } else if (page.kind === "controls") {
    groups = [startsIn, ...(controlsPageGroups(context, page, back) ?? [])];
  } else {
    groups = [startsIn, ...firstPageGroups(context, () => glyphAct("chevron"))];
  }
  return {
    key: "new-agent",
    label: "New agent",
    content: glyphAct("start"),
    primary: true,
    menu: {
      label: "New agent",
      groups,
      ...(filterAfter !== undefined
        ? { filterAfter, filterPlaceholder: `Filter ${count} models` }
        : {}),
      empty: "No agent here can start one",
    },
  };
}

/** H4 — pin and hide: a quiet `···` opening the two rows, in ②'s head and
 * ALSO at ①'s row end (James's ruling; ROOM API v3's row slot). Rename and
 * split are never in it: each has its own place. Temporary is not a project:
 * it has none (absent, never disabled — D-i6). */
function pinHideAct(project: ProjectSummary, acts: HistoryHostActs): RoomAct | undefined {
  if (project.bucket === "temp") return undefined;
  const key = project.key;
  return {
    key: "project-acts",
    label: `Pin or hide ${project.name}`,
    content: glyphAct("ellipsis"),
    menu: {
      label: `${project.name} — pin or hide`,
      groups: [
        {
          key: "project",
          items: [
            {
              key: "pin",
              label: project.pinned === true ? "Unpin" : "Pin to the top",
              onSelect: () =>
                acts.intent(
                  { key, op: "pin", pinned: project.pinned !== true },
                  project.pinned === true
                    ? { done: `Unpinned ${project.name}`, verb: "unpin" }
                    : { done: `Pinned ${project.name}`, verb: "pin" },
                ),
            },
            {
              key: "hide",
              label: project.hidden === true ? "Show again" : "Hide",
              ...(project.hidden === true
                ? {}
                : { detail: "It folds under Hidden, at the list's foot" }),
              onSelect: () =>
                acts.intent(
                  { key, op: "hide", hidden: project.hidden !== true },
                  project.hidden === true
                    ? { done: `${project.name} shows again`, verb: "show it again" }
                    : { done: `Hid ${project.name}`, verb: "hide it" },
                ),
            },
          ],
        },
      ],
    },
  };
}

/** H4 — "Not part of this project" on ③'s folder row (a split; ROOM API v3:
 * pressed, never a menu). Only where a folder can leave: a project of more
 * than one folder, never a desktop's Home (it groups by its desktop alone,
 * J11) nor Temporary (not a project). */
function folderAct(
  project: ProjectSummary,
  place: ProjectPlace,
  acts: HistoryHostActs,
): RoomAct | undefined {
  if (project.bucket === "temp" || project.kind === "home" || project.places.length < 2)
    return undefined;
  return {
    key: "split",
    label: "Not part of this project",
    content: "Not part of this project",
    onPress: () =>
      acts.intent(
        { key: project.key, op: "split", place: place.ref },
        { done: `${place.name} is no longer part of ${project.name}`, verb: "split it" },
      ),
  };
}

/** H4 — rename on ②'s name itself (ROOM API v3's `projectRename`). The room
 * keeps the field open on a rejection and says the error's words under it:
 * they are fieldd's intent's, as `acts.rename` words them. The room says the
 * name after the label ("Rename the project: vibe-field"), so the label
 * never carries it. */
function projectRenameOf(project: ProjectSummary, acts: HistoryHostActs): RoomRename | null {
  if (project.bucket === "temp") return null;
  return {
    label: "Rename the project",
    onRename: (name) => acts.rename(project.key, name),
  };
}

/* ── the card ──────────────────────────────────────────────────────────── */

const SUGGESTION_WORDS: Record<string, string> = {
  "related-history": "shares old history with",
  "shared-remote": "shares a remote with",
  "same-folder": "is in the same folder as",
  "same-name": "has the same name as",
};

/** PJ-D16 — what only SUGGESTS this project is another's (§4.2), one row per
 * pair: join them (a link), or say they are not (a dismissal). */
function SuggestionsCard({
  project,
  suggestions,
  model,
  acts,
}: {
  project: ProjectSummary;
  suggestions: readonly ProjectSuggestion[];
  model: HistoryHostModel;
  acts: HistoryHostActs;
}): ReactElement {
  return (
    <section className="vf-history-card vf-history-suggestions" aria-label="Suggestions">
      {suggestions.map((suggestion) => {
        const other = model.projects.get(suggestion.with);
        const name = other?.name ?? "another project";
        return (
          <div key={`${suggestion.type}\u001f${suggestion.with}`} className="vf-history-suggestion">
            <p>
              {project.name} {SUGGESTION_WORDS[suggestion.type] ?? "may be the same as"}{" "}
              <b>{name}</b>
            </p>
            <div className="vf-history-card-acts">
              <button
                type="button"
                onClick={() =>
                  acts.intent(
                    { key: project.key, op: "dismiss", with: suggestion.with },
                    { done: `Kept ${project.name} and ${name} apart`, verb: "keep them apart" },
                  )
                }
              >
                Not the same
              </button>
              <button
                type="button"
                data-primary="true"
                onClick={() =>
                  acts.intent(
                    { key: project.key, op: "link", place: suggestion.b },
                    { done: `Joined ${name} to ${project.name}`, verb: "join them" },
                  )
                }
              >
                One project
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

/* ── R7: the chips ─────────────────────────────────────────────────────── */

function desktopChip(
  model: HistoryHostModel,
  chosen: string | null,
  counts: (device: HostDevice) => number,
  onChoose: (desktop: string | null) => void,
  why: (device: HostDevice) => string | null,
  connect: (() => void) | undefined,
): RoomFilter {
  const device = chosen === null ? undefined : deviceOf(model, chosen);
  return {
    key: "desktop",
    label:
      device === undefined ? (
        "any desktop"
      ) : (
        <span className="vf-history-chip">
          <DeviceMark device={device} />
          {device.name}
        </span>
      ),
    accessibleLabel: "Filter by desktop",
    set: device !== undefined,
    menu: {
      label: "Desktops",
      groups: [
        {
          key: "any",
          items: [
            {
              key: "any",
              label: "Any desktop",
              checked: chosen === null,
              onSelect: () => onChoose(null),
            },
          ],
        },
        {
          key: "desktops",
          items: model.devices.map((each): RoomMenuItem => {
            const reason = why(each);
            return {
              key: each.id,
              mark: <DeviceMark device={each} />,
              label: each.name,
              // "here 7" — its standing, then how many of these projects live
              // on it (DESIGN.md §8, R7)
              aside: [each.here ? "here" : each.asleep ? "asleep" : null, String(counts(each))]
                .filter((part): part is string => part !== null)
                .join(" · "),
              ...(reason !== null ? { disabled: true, detail: reason } : {}),
              checked: chosen === each.id,
              ...(reason === null ? { onSelect: () => onChoose(each.id) } : {}),
            };
          }),
        },
        ...(connect !== undefined
          ? [
              {
                key: "connect",
                items: [
                  {
                    key: "connect",
                    mark: <FieldGlyph name="plus" size={13} />,
                    label: GHOST_ROW_LABEL,
                    aside: GHOST_ROW_ACT,
                    onSelect: connect,
                  },
                ],
              },
            ]
          : []),
      ],
    },
  };
}

function agentChip(
  model: HistoryHostModel,
  sessions: readonly IndexSession[],
  chosen: string | null,
  onChoose: (agent: string | null) => void,
): RoomFilter | null {
  const counts = new Map<string, number>();
  for (const session of sessions)
    if (session.provider !== undefined)
      counts.set(session.provider, (counts.get(session.provider) ?? 0) + 1);
  if (counts.size === 0) return null;
  const labelOf = (id: string) =>
    model.providers.find((provider) => provider.id === id)?.label ?? id;
  return {
    key: "agent",
    label: chosen === null ? "any agent" : labelOf(chosen),
    accessibleLabel: "Filter by agent",
    set: chosen !== null,
    menu: {
      label: "Agents",
      groups: [
        {
          key: "any",
          items: [
            {
              key: "any",
              label: "Any agent",
              checked: chosen === null,
              onSelect: () => onChoose(null),
            },
          ],
        },
        {
          key: "agents",
          items: [...counts.entries()].map(
            ([id, count]): RoomMenuItem => ({
              key: id,
              label: labelOf(id),
              aside: String(count),
              checked: chosen === id,
              onSelect: () => onChoose(id),
            }),
          ),
        },
      ],
    },
  };
}

/* ── R3: the sections ──────────────────────────────────────────────────── */

/** ①'s sections: Live now · Pinned · the projects (the room's order) ·
 * Temporary folded (H5) · Hidden folded (H4). With a desktop chosen, every
 * section names its rows, so a project without a place there is not drawn. */
export function projectSectionsOf(model: HistoryHostModel, state: HistoryHostState): RoomSection[] {
  const listed = [...model.projects.values()].filter((project) =>
    project.places.some((place) => place.ref.device === model.self),
  );
  const passes = (project: ProjectSummary) =>
    state.desktop === null || project.places.some((place) => place.ref.device === state.desktop);
  const shown = listed.filter(passes);
  const hidden = shown.filter((project) => project.hidden === true);
  const temporary = shown.filter((project) => project.bucket === "temp" && project.hidden !== true);
  const live = shown.filter(
    (project) => project.hidden !== true && liveCountOf(model, project.key) > 0,
  );
  const pinned = shown.filter((project) => project.pinned === true && project.hidden !== true);
  const sections: RoomSection[] = [
    { key: "live", title: "Live now", ids: live.map((p) => p.key), order: "room" },
    { key: "pinned", title: "Pinned", ids: pinned.map((p) => p.key), order: "room" },
  ];
  // H5 — Temporary folds at the foot while it holds sessions here, counted by
  // those that show (James: "Temporary · 6"); with none from the last 14 days,
  // by the older ones waiting behind it, and the line says so. Holding none at
  // all, there is nothing to fold away: it is a plain row. A fold never says
  // "0" (the room draws whatever count it is given, and its rows without one).
  const recent = model.sections.temporary?.recent.length ?? 0;
  const older = model.sections.temporary?.older.length ?? 0;
  const folds = recent + older > 0;
  const rest = shown.filter(
    (project) => project.hidden !== true && (project.bucket !== "temp" || !folds),
  );
  sections.push(
    state.desktop === null
      ? { key: "projects" }
      : { key: "projects", ids: rest.map((p) => p.key), order: "room" },
  );
  if (temporary.length > 0 && folds)
    sections.push({
      key: "temporary",
      ids: temporary.map((p) => p.key),
      fold:
        recent > 0
          ? { label: "Temporary", act: "Show", count: recent }
          : { label: "Temporary · older than 14 days", act: "Show", count: older },
    });
  if (hidden.length > 0)
    sections.push({
      key: "hidden",
      ids: hidden.map((p) => p.key),
      fold: { label: "Hidden", act: "Show" },
    });
  // with no desktop chosen the list keeps a home for every other row (the
  // section without ids); with one chosen, every section names its rows
  return sections;
}

/** ②'s sections for one project: Live now · its days (the room's) · and for
 * Temporary, the sessions older than 14 days behind "Show older" (H5). With
 * an agent chosen, every section names its rows. */
export function sessionSectionsOf(
  model: HistoryHostModel,
  state: HistoryHostState,
  key: string,
): RoomSection[] {
  const all = sessionsOf(model, key);
  const passes = (session: IndexSession) =>
    state.agent === null || session.provider === state.agent;
  const shown = all.filter(passes);
  const live = shown.filter((session) => isLive(model, session));
  const older =
    model.sections.temporary?.key === key
      ? new Set(model.sections.temporary.older)
      : new Set<string>();
  const sections: RoomSection[] = [
    { key: "live", title: "Live now", ids: live.map((s) => s.sessionId) },
  ];
  const days = shown.filter((session) => !older.has(session.sessionId));
  sections.push(
    state.agent === null
      ? { key: "days" }
      : { key: "days", ids: days.map((s) => s.sessionId), order: "room" },
  );
  const folded = shown.filter((session) => older.has(session.sessionId));
  if (older.size > 0)
    sections.push({
      key: "older",
      ids: folded.map((s) => s.sessionId),
      order: "room",
      fold: { label: "Older than 14 days", act: "Show older" },
    });
  return sections;
}

/* ── everything, as the room takes it ──────────────────────────────────── */

export function historyHostInputs(
  model: HistoryHostModel,
  state: HistoryHostState,
  acts: HistoryHostActs,
  made: HistoryMade | null = null,
  /** the door the foot's stickers' art comes through (the window's fieldd client); null: none */
  door: StickerDoorClient | null = null,
): RoomHostInputs {
  const project = (key: string) => model.projects.get(key);
  return {
    projectTint: (key) => {
      const found = project(key);
      return found === undefined ? null : projectInk(found.ink);
    },
    projectRow: (key): RoomProjectRow | null => {
      const found = project(key);
      if (found === undefined) return null;
      const devices = model.devices.filter((device) => found.devices.includes(device.id));
      const elsewhere = elsewhereCounts(model, found);
      const rowAct = pinHideAct(found, acts);
      return {
        marks: (
          <span className="vf-history-marks">
            {devices.map((device) => (
              <DeviceMark key={device.id} device={device} />
            ))}
          </span>
        ),
        ...(elsewhere.length > 0
          ? {
              line: (
                <span className="vf-history-elsewhere-line">
                  {elsewhere
                    .map(
                      ({ device, sessions }) =>
                        `${sessions} ${sessions === 1 ? "session" : "sessions"} on ${device.name}${device.asleep ? " (asleep)" : ""}`,
                    )
                    .join(" · ")}
                </span>
              ),
            }
          : {}),
        live: liveCountOf(model, key),
        ...(rowAct !== undefined ? { act: rowAct } : {}),
      };
    },
    projectSections: projectSectionsOf(model, state),
    sessionSections: (key) =>
      project(key) === undefined ? null : sessionSectionsOf(model, state, key),
    sessionRow: (row): RoomSessionRow | null => {
      const session = model.sessions.get(row.id);
      if (session === undefined) return null;
      const here = deviceOf(model, session.device ?? model.self ?? "");
      const path = session.cwd ?? null;
      const { act, reason } = sessionAct(model, state, session, acts);
      return {
        hostKey: hostKeyOf(here.id, session.sessionId),
        id: (
          <span className="vf-history-where">
            <DeviceMark device={here} />
            {path !== null && <FitPath path={homePath(path, state.home)} />}
          </span>
        ),
        ...(path !== null ? { idTitle: path } : {}),
        ...(act !== undefined ? { act } : {}),
        ...(reason !== undefined ? { reason } : {}),
      };
    },
    projectActs: (key, context) => {
      const found = project(key);
      if (found === undefined) return null;
      // ②'s head: New agent, then the `···` of pin and hide (H4 (a) — ①'s
      // rows carry the same two ALSO); rename is the name, split ③'s rows
      const more = pinHideAct(found, acts);
      return [
        newAgentAct(model, found, context.folder, state, acts),
        ...(more !== undefined ? [more] : []),
      ];
    },
    projectRename: (key) => {
      const found = project(key);
      return found === undefined ? null : projectRenameOf(found, acts);
    },
    projectCard: (key) => {
      const found = project(key);
      if (found === undefined) return null;
      const suggestions = state.suggestions.get(key) ?? [];
      return suggestions.length === 0 ? null : (
        <SuggestionsCard project={found} suggestions={suggestions} model={model} acts={acts} />
      );
    },
    sessionFoot: (row): RoomSessionFoot | null => {
      // HB-D1 (a): the session ④ shows, its root's for a thread, wears its
      // foot; what it made, the chosen session's (A6); what it holds, its run's
      // here (HB-D4 (a): nothing while it does not run here)
      const session = model.sessions.get(row.root_session_id) ?? model.sessions.get(row.id);
      const things =
        made !== null && made.sessionId === row.id && made.things.length > 0 ? made : null;
      if (session === undefined && things === null) return null;
      const run =
        session !== undefined && isLive(model, session)
          ? model.live.get(session.nativeSessionId)?.runtimeRunId
          : undefined;
      return {
        height: HISTORY_FOOT_PX,
        content: (
          <HistoryFoot
            act={session === undefined ? null : footAct(model, state, session, acts)}
            made={things}
            run={run}
            door={door}
          />
        ),
      };
    },
    folders: (key) => {
      const found = project(key);
      return found === undefined ? noFoldersOf(key, acts) : foldersOf(model, found, state, acts);
    },
    projectFilters: [
      desktopChip(
        model,
        state.desktop,
        (device) =>
          [...model.projects.values()].filter(
            (each) =>
              each.places.some((place) => place.ref.device === model.self) &&
              each.places.some((place) => place.ref.device === device.id),
          ).length,
        acts.setDesktop,
        (device) =>
          device.here ||
          [...model.projects.values()].some(
            (each) =>
              each.places.some((place) => place.ref.device === model.self) &&
              each.places.some((place) => place.ref.device === device.id),
          )
            ? null
            : "none of the projects here lives on it",
        acts.connect,
      ),
    ],
    sessionFilters: (key) => {
      const found = project(key);
      if (found === undefined) return null;
      const chips: RoomFilter[] = [];
      const agent = agentChip(model, sessionsOf(model, key), state.agent, acts.setAgent);
      if (agent !== null) chips.push(agent);
      return chips;
    },
  };
}
