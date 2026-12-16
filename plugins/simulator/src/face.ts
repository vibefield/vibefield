// THE HONEST FACES (the PT-S design §3; DESIGN.md §9 "The simulator's honest faces") — what the phone's screen says of its
// device, read off its live face: the host's word for the state (the SDK's `liveSimulatorFace` — `LiveInfo.extra.simulator`),
// and, where a host says no word, the face's own coarse state (`LiveState`). Pure: the words (quoted EXACTLY from DESIGN.md
// §9 — test/design.test.ts reads that table), the act each state offers, and how the screen draws it — the stream, a still
// at the pane's two dims (0.7; 0.16 under words) with its mark, or the dark panel with the words alone. A still is never
// passed off as live. WHAT SETS a state is the host's producer (PT-S2); the kind only shows it.

import {
  type DeskHomeDesktop,
  type LiveInfo,
  type LiveSimulatorFace,
  type LiveSimulatorState,
  type LiveState,
  liveSimulatorFace,
} from "@vibefield/plugin-sdk/desk";
import type { Binding } from "./binding";
import { PHONE, type PhoneLaw, phoneById } from "./law";
import type { MarkName, PhoneLookValues } from "./layout";
import type { PhoneModel } from "./model";
import type { NoticeLine, NoticeMark, NoticeReadout } from "./notice";

/** Each state's line (DESIGN.md §9, verbatim) — `device` the device's name; null: the state says nothing. */
export const FACE_LINES: Readonly<Record<LiveSimulatorState, ((device: string) => string) | null>> =
  {
    "no-simulator": () => "The iOS Simulator isn't on this Mac",
    "no-permission": () => "VibeField needs Screen Recording to show the Simulator",
    "no-device": (device) => `There's no ${device} on this Mac`,
    off: (device) => `${device} is off`,
    booting: null,
    "no-window": () => "The Simulator's window is closed",
    live: null,
    "at-rest": null,
    stopped: () => "The Simulator stopped",
  };

/** Each state's act (DESIGN.md §9, verbatim): the capsule's word — null: it offers none. */
export const FACE_ACTS: Readonly<Record<LiveSimulatorState, string | null>> = {
  "no-simulator": null,
  "no-permission": "Open Settings",
  "no-device": "Create it",
  off: "Boot",
  booting: null,
  "no-window": "Show it",
  live: null,
  "at-rest": null,
  stopped: "Try again",
};

/** What a state shows of the screen: the stream, the device's last still, or nothing (the dark panel). */
export const FACE_SHOWS: Readonly<Record<LiveSimulatorState, "stream" | "still" | "none">> = {
  "no-simulator": "none",
  "no-permission": "none",
  "no-device": "none",
  off: "still",
  booting: "still",
  "no-window": "still",
  live: "stream",
  "at-rest": "still",
  stopped: "still",
};

/** The mark a state's still carries (DESIGN.md §5.1): the boot mark while it boots, the rest mark at rest. */
export const FACE_MARKS: Readonly<Record<LiveSimulatorState, MarkName>> = {
  "no-simulator": "none",
  "no-permission": "none",
  "no-device": "none",
  off: "none",
  booting: "boot",
  "no-window": "none",
  live: "none",
  "at-rest": "rest",
  stopped: "none",
};

/** The VIEW-ONLY word the held bar says (DESIGN.md §9): the phone takes no tap, key or button until PT-S4's touch lands. */
export const VIEW_ONLY = "View only";

/** How the screen draws a face: its state, whether the texture shows, how bright, its mark, its words and its act. */
export interface FacePlan {
  /** The state shown — undefined: nothing to say (no face yet, or a face starting with nothing in it). */
  readonly state: LiveSimulatorState | undefined;
  /** Whether the face's texture is shown (the stream, or its last still). */
  readonly frame: boolean;
  /** 1 the stream; `display.still` a still; `display.stillUnder` a still under words. */
  readonly brightness: number;
  readonly mark: MarkName;
  /** The face's line, or null. */
  readonly line: string | null;
  /** The act's word and the act itself — offered only where the host can run it. */
  readonly act: { readonly label: string; readonly run: () => void } | null;
}

/** No face: the dark panel, nothing said. */
export const NO_FACE: FacePlan = {
  state: undefined,
  frame: false,
  brightness: 1,
  mark: "none",
  line: null,
  act: null,
};

/**
 * The state a face is in: the host's word when it says one (the SDK's `liveSimulatorFace`); else its coarse state — `live`
 * live, `paused` at rest, `failed` stopped (the face's own retry its act), and `starting` or `closed` nothing to say yet.
 */
export function faceState(
  info: Pick<LiveInfo, "extra"> | undefined,
  state: LiveState,
): { readonly face: LiveSimulatorFace; readonly retry?: () => void } | undefined {
  const said = liveSimulatorFace(info);
  if (said !== undefined) return { face: said };
  if (state.is === "live") return { face: { is: "live" } };
  if (state.is === "paused") return { face: { is: "at-rest" } };
  if (state.is === "failed")
    return state.retry === undefined
      ? { face: { is: "stopped" } }
      : { face: { is: "stopped" }, retry: state.retry };
  return undefined;
}

/**
 * How the screen draws a face (the PT-S design §3, the pane's laws): `device` the name to say (the host's word for it, else
 * the bound device type's name — a face is planned only for a bound phone), `texture` whether the face holds a frame to
 * show. A still shows only where the face holds one; words over a still dim it to 0.16, a mark over it to 0.7; the act is
 * offered only where it can be run.
 */
export function facePlan(
  info: Pick<LiveInfo, "extra"> | undefined,
  state: LiveState,
  device: string,
  texture: boolean,
  law: PhoneLaw = PHONE,
): FacePlan {
  const read = faceState(info, state);
  if (read === undefined) return NO_FACE;
  const { face } = read;
  const is = face.is;
  if (is === "booting" && face.bootDisplay) {
    const frame = face.bootDisplay === "live" && texture;
    return { ...NO_FACE, state: is, frame, line: frame ? null : "Starting iOS…" };
  }
  const name = face.device ?? device;
  const line = FACE_LINES[is]?.(name) ?? null;
  const label = FACE_ACTS[is];
  const run = face.act ?? read.retry;
  const shows = FACE_SHOWS[is];
  const frame = texture && shows !== "none";
  return {
    state: is,
    frame,
    brightness: shows === "stream" ? 1 : line !== null ? law.display.stillUnder : law.display.still,
    mark: frame ? FACE_MARKS[is] : "none",
    line,
    act: label !== null && run !== undefined ? { label, run } : null,
  };
}

/** A device type's name as a person reads it, for one this build's catalog lacks (a newer Xcode's): its id's own words. */
const nameOfType = (deviceType: string): string =>
  deviceType
    .slice(deviceType.lastIndexOf(".") + 1)
    .split("-")
    .filter((w) => w !== "")
    .join(" ");

/** The device's name the phone says: its bound type's (the catalog's name, else its id's words), else its model's. */
export function deviceName(binding: Binding | undefined, model: PhoneModel): string {
  if (binding === undefined) return model.name;
  return phoneById(binding.deviceType)?.name ?? nameOfType(binding.deviceType);
}

/** The look's words' ink as a CSS colour (the raster's key names it). */
const inkOf = (look: Pick<PhoneLookValues, "words">): string => {
  const [r, g, b] = look.words;
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
};

/**
 * What a face's plan SAYS, as its words' raster is asked for it (notice.ts `NoticeSpec`): its line and its act's word, in the
 * look's words' ink as a CSS colour — or undefined: the face says nothing. The one home of both, so the record (kind.ts) and
 * the committed words' maker (scripts/make-face-words.ts) key a raster alike.
 */
export function faceWords(
  plan: FacePlan,
  look: Pick<PhoneLookValues, "words">,
): { readonly words: NoticeLine; readonly ink: string } | undefined {
  if (plan.line === null) return undefined;
  return { words: { line: plan.line, act: plan.act?.label ?? null }, ink: inkOf(look) };
}

/**
 * PK-4 (2026-12-16; MK-S6) — what an UNSET phone's screen shows (no device chosen for it, and it lives on this desktop): the
 * Apple logo alone, the character the platform's system font holds for it (U+F8FF — so no picture of it is in the package),
 * its ink 30 % of the screen's width, centred on the screen. No status bar, no words. A bound phone's faces, a covered phone
 * and one whose home is not settled keep what they show.
 */
export const UNSET_MARK: NoticeMark = { mark: String.fromCodePoint(0xf8ff), share: 0.3 };

/** What an unset phone's screen shows: its mark at the screen's full light, white, as a new browser pane's globe is — never
 * in the look's `words` ink, which is a little grey (DESIGN.md §8 "A screen with nothing on it yet"). */
export const UNSET_WORDS: { readonly words: NoticeMark; readonly ink: string } = {
  words: UNSET_MARK,
  ink: "white",
};

/**
 * WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop") — the COVERED phone's words, verbatim: the
 * desktop it lives on, full ("Another desktop" where the roster names none — the desk's word), **runs this**, or **is
 * offline** while the roster says so; and the caption, **iOS Simulator**.
 */
export const COVERED_LINES = {
  runs: "runs this",
  offline: "is offline",
  caption: "iOS Simulator",
} as const;

/** WO mend A (2026-11-28; DESIGN.md §9 ‹draft›): what a covered phone says while where it lives is not settled:
 * **Checking** where this runs, or **Can't check** where this runs while the desk cannot know, over **iOS Simulator**. */
export const WAITING_LINES = {
  settling: "Checking",
  unavailable: "Can't check",
  verb: "where this runs",
  caption: COVERED_LINES.caption,
} as const;

/** What a covered phone says while where it lives is not settled, in the look's words' ink. */
export function waitingWords(
  why: { readonly why: "settling" | "unavailable" } | undefined,
  look: Pick<PhoneLookValues, "words">,
): { readonly words: NoticeReadout; readonly ink: string } {
  return {
    words: {
      name: why?.why === "unavailable" ? WAITING_LINES.unavailable : WAITING_LINES.settling,
      verb: WAITING_LINES.verb,
      caption: WAITING_LINES.caption,
    },
    ink: inkOf(look),
  };
}

/** What a covered phone says of the desktop it lives on, in the look's words' ink (the record and the maker key alike). */
export function coveredWords(
  desktop: DeskHomeDesktop,
  look: Pick<PhoneLookValues, "words">,
): { readonly words: NoticeReadout; readonly ink: string } {
  return {
    words: {
      name: desktop.name,
      verb: desktop.online ? COVERED_LINES.runs : COVERED_LINES.offline,
      caption: COVERED_LINES.caption,
    },
    ink: inkOf(look),
  };
}
