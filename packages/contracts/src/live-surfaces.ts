import { z } from "zod";

// LSF-1 — wire-only Live Surfaces vocabulary. This module deliberately names
// no Electron, DOM, WebGPU, IOSurface, or native-handle object. Those resources
// ride direct process-local lanes; only bounded metadata crosses here.

export const LIVE_SURFACE_PROTOCOL_VERSION_V1 = 1 as const;
export const LIVE_SURFACE_MAX_DIMENSION = 16_384;
export const LIVE_SURFACE_MAX_PIXELS = 67_108_864;
export const LIVE_SURFACE_PORT_BRIDGE_MESSAGE_V1 = "vibefield:live-surfaces:ports-v1";

/** Monotonic local revision that remains exactly representable in JSON/JavaScript. */
export const LiveSurfaceRevisionV1 = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export type LiveSurfaceRevisionV1 = z.infer<typeof LiveSurfaceRevisionV1>;

function hasNoControlCharacters(value: string): boolean {
  return ![...value].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
}

const LiveSurfaceBoundedTextV1 = z
  .string()
  .min(1)
  .max(512)
  .refine(hasNoControlCharacters, "control characters are forbidden");
export const LiveSurfaceUrlV1 = z
  .string()
  .min(1)
  .max(8_192)
  .refine(hasNoControlCharacters, "control characters are forbidden");

/** Ephemeral local runtime identity. Durable document identity is a separate layer. */
export const LiveSurfaceIdV1 = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
export type LiveSurfaceIdV1 = z.infer<typeof LiveSurfaceIdV1>;

/** One renderer-generation reference to a local runtime. */
export const LiveSurfaceAttachmentIdV1 = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
export type LiveSurfaceAttachmentIdV1 = z.infer<typeof LiveSurfaceAttachmentIdV1>;

/** Correlation only; possession grants no authority. */
export const LiveSurfaceRequestIdV1 = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
export type LiveSurfaceRequestIdV1 = z.infer<typeof LiveSurfaceRequestIdV1>;

/** Decimal u64: JSON/native-safe on the wire, bigint inside the runtime. */
export const LiveSurfaceSequenceV1 = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,19})$/u)
  .refine((value) => BigInt(value) <= 0xffff_ffff_ffff_ffffn, "must fit an unsigned u64");
export type LiveSurfaceSequenceV1 = z.infer<typeof LiveSurfaceSequenceV1>;

export const LiveSurfacePixelSizeV1 = z
  .object({
    width: z.number().int().positive().max(LIVE_SURFACE_MAX_DIMENSION),
    height: z.number().int().positive().max(LIVE_SURFACE_MAX_DIMENSION),
  })
  .passthrough()
  .superRefine((size, context) => {
    if (size.width * size.height > LIVE_SURFACE_MAX_PIXELS) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `pixel area exceeds ${LIVE_SURFACE_MAX_PIXELS}`,
      });
    }
  });
export type LiveSurfacePixelSizeV1 = z.infer<typeof LiveSurfacePixelSizeV1>;

export const LiveSurfaceLogicalSizeV1 = z
  .object({
    width: z.number().finite().positive().max(32_768),
    height: z.number().finite().positive().max(32_768),
  })
  .passthrough();
export type LiveSurfaceLogicalSizeV1 = z.infer<typeof LiveSurfaceLogicalSizeV1>;

export const LiveSurfacePixelRectV1 = z
  .object({
    x: z.number().int().nonnegative().max(LIVE_SURFACE_MAX_DIMENSION),
    y: z.number().int().nonnegative().max(LIVE_SURFACE_MAX_DIMENSION),
    width: z.number().int().positive().max(LIVE_SURFACE_MAX_DIMENSION),
    height: z.number().int().positive().max(LIVE_SURFACE_MAX_DIMENSION),
  })
  .passthrough();
export type LiveSurfacePixelRectV1 = z.infer<typeof LiveSurfacePixelRectV1>;

/** ScreenCaptureKit source rectangles are expressed in points and may be fractional. */
export const LiveSurfaceSourceRectV1 = z
  .object({
    x: z.number().finite().nonnegative().max(32_768),
    y: z.number().finite().nonnegative().max(32_768),
    width: z.number().finite().positive().max(32_768),
    height: z.number().finite().positive().max(32_768),
  })
  .passthrough();
export type LiveSurfaceSourceRectV1 = z.infer<typeof LiveSurfaceSourceRectV1>;

export const LiveSurfaceOrientationV1 = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
export type LiveSurfaceOrientationV1 = z.infer<typeof LiveSurfaceOrientationV1>;

/** Whether source-side cropping is absent, proven and applied, or deliberately degraded. */
export const LiveSurfaceCropStateV1 = z.enum(["none", "applied", "degraded"]);
export type LiveSurfaceCropStateV1 = z.infer<typeof LiveSurfaceCropStateV1>;

export const LiveSurfaceGeometryV1 = z
  .object({
    revision: LiveSurfaceRevisionV1,
    codedSize: LiveSurfacePixelSizeV1,
    visibleRect: LiveSurfacePixelRectV1,
    logicalSize: LiveSurfaceLogicalSizeV1,
    orientation: LiveSurfaceOrientationV1,
    cropState: LiveSurfaceCropStateV1.optional(),
  })
  .passthrough()
  .superRefine((geometry, context) => {
    if (geometry.visibleRect.x + geometry.visibleRect.width > geometry.codedSize.width) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["visibleRect", "width"],
        message: "visible rectangle exceeds coded width",
      });
    }
    if (geometry.visibleRect.y + geometry.visibleRect.height > geometry.codedSize.height) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["visibleRect", "height"],
        message: "visible rectangle exceeds coded height",
      });
    }
  });
export type LiveSurfaceGeometryV1 = z.infer<typeof LiveSurfaceGeometryV1>;

export const LiveSurfaceCropV1 = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("none") }).passthrough(),
  z.object({ mode: z.literal("auto") }).passthrough(),
  z
    .object({
      mode: z.literal("explicit"),
      sourceRect: LiveSurfaceSourceRectV1,
    })
    .passthrough(),
]);
export type LiveSurfaceCropV1 = z.infer<typeof LiveSurfaceCropV1>;

/** PT-4 — the client hints a user agent ships with (`navigator.userAgentData`, CDP's `userAgentMetadata`): without them an
 * overridden agent's hints are EMPTY, and modern sites notice (BW-5). The brands are the producer's to say (none for an
 * agent that is not its own engine's — a Safari has none). */
export const LiveSurfaceBrowserClientHintsV1 = z
  .object({
    platform: z.string().max(64).refine(hasNoControlCharacters),
    platformVersion: z.string().max(32).refine(hasNoControlCharacters),
    architecture: z.string().max(16).refine(hasNoControlCharacters),
    model: z.string().max(64).refine(hasNoControlCharacters),
    mobile: z.boolean(),
  })
  .passthrough();
export type LiveSurfaceBrowserClientHintsV1 = z.infer<typeof LiveSurfaceBrowserClientHintsV1>;

/**
 * PT-4 — THE PAGE AS A DEVICE SEES IT: what a browser source's page is told of the device it is shown on. The producer
 * applies it over CDP at the page's creation and again when an `emulate` command moves it (`LiveSurfaceNavigationCommandV1`):
 *  - `deviceScaleFactor`: the device's density, device px a CSS px (absent: the source's own);
 *  - `mobile`: a phone's or a tablet's layout (the metrics override's `mobile`);
 *  - `touchPoints`: how many fingers the device takes — 0 is a pointer device, and a press on a page with any arrives as a
 *    TOUCH;
 *  - `agent`: the user agent the device announces, `navigator.platform`, and its client hints. Absent: the engine's own —
 *    the producer's Chromium by its own name and bundled version, never the app's;
 *  - `colorScheme`: the `prefers-color-scheme` the page is told (absent: the system's).
 */
export const LiveSurfaceBrowserEmulationV1 = z
  .object({
    deviceScaleFactor: z.number().finite().positive().max(8).optional(),
    mobile: z.boolean(),
    touchPoints: z.number().int().min(0).max(10),
    agent: z
      .object({
        userAgent: LiveSurfaceBoundedTextV1,
        navigatorPlatform: z.string().max(32).refine(hasNoControlCharacters),
        hints: LiveSurfaceBrowserClientHintsV1,
      })
      .passthrough()
      .optional(),
    colorScheme: z.enum(["light", "dark"]).optional(),
  })
  .passthrough();
export type LiveSurfaceBrowserEmulationV1 = z.infer<typeof LiveSurfaceBrowserEmulationV1>;

/** THE DESK'S BROWSER PROFILE (PT-4 ruling 3): every desk page's `profile.ref` — one persistent session, as the tabs of one
 * browser share theirs. One declaration for both planes: the renderer mints every desk page with it, and main names the
 * profile Settings' "Clear browsing data" clears by it (thinking-browser-profile.md BP-D4, 2026-10-26).
 * Errata (BP-D10, 2026-11-25): a person has SEVERAL browser profiles now; this is the default one among them, its id
 * for good. Desk pages mint it until the pane names a profile of its own, and Clear clears it as one of the known ids
 * (BrowserProfileRef below), no longer as the only profile it names.
 * Corrected 2026-11-27 (BP-S6): Settings' Clear browsing data went; the Browser's page in Plugins… lists it as Default,
 * and its Clear data… clears it. */
export const BROWSER_DESK_PROFILE_REF = "desk";

/** BP-D10 (2026-11-25) — A PERSON'S BROWSER PROFILE, BY ITS ID: several named profiles, each with its own sign-ins (the
 * word is "Browser profile", BP-D13). An id is the desk's (BROWSER_DESK_PROFILE_REF, the default profile for good: its
 * digest is its folder, so it is never re-keyed) or `p-` and 16 to 32 of `[a-z0-9]`. It is opaque: it never carries a
 * label (a rename never moves a folder), and it can never begin with a run's session prefix (pages.ts
 * PAGES_RUN_PROFILE_PREFIX: no `:`). The wire's `profile.ref` stays as tolerant as before (a run's session, a probe's
 * and a smoke's memory refs are other shapes): main holds a PERSISTENT mint to this, and Clear reads its list by it. */
export const BROWSER_PROFILE_REF_PATTERN = /^(?:desk|p-[a-z0-9]{16,32})$/u;
export const BrowserProfileRefSchema = z.string().regex(BROWSER_PROFILE_REF_PATTERN);
export type BrowserProfileRef = z.infer<typeof BrowserProfileRefSchema>;

/** A plain boolean, not a type guard: the id's type is a string, so a guard's false branch would narrow to `never`. */
export function isBrowserProfileRef(ref: string): boolean {
  return BROWSER_PROFILE_REF_PATTERN.test(ref);
}

/** BP-S4 (2026-11-28) — the declared prop a browser kind keeps a pane's BROWSER PROFILE in: the id of the profile its
 * pages open in (BROWSER_DESK_PROFILE_REF, or a listed `p-` id), or "" for a pane that names none (one made before
 * profiles existed: it opens in the desk's, Default). It is a prop that STAYS on the pane's Mac (WO-D2 A: its kind's
 * `travels` never names it), so it lives in that desktop's own store, never on the board: ⌘Z never reaches it (BP-D17 B)
 * and an agent never writes it (the store's doors refuse an agent's token; the window's applier refuses it on an
 * agent's place). The host reads it by this name, as it reads PAGES_PANE_RUN_PROP; a run's pane's pages never use it. */
export const BROWSER_PROFILE_PROP = "profile";

/** BP mend 4 (2026-11-29) — THE BROWSER'S OWN KIND: the object type of VibeField's browser pane (the namespace law holds
 * it to the plugin of that id alone). Only this kind keeps a browser profile: the host matches `BROWSER_PROFILE_PROP` on
 * it alone, lends `PANE_BADGES` and `BROWSER_PROFILES` to it alone, and places the rows it serves for `surface.browser`
 * on the page of the plugin that contributes it alone. */
export const BROWSER_PANE_TYPE = "vibefield.browser-pane";

/** BP-D10 (2026-11-25) — the most browser profiles a person's list holds (`BrowserDataClearResult.profiles`' bound). */
export const BROWSER_PROFILES_MAX = 64;

/** BP-S1b (2026-11-27) — a NAMED browser profile's id: the other arm of BROWSER_PROFILE_REF_PATTERN, `p-` and 16 to 32
 * of `[a-z0-9]`. Never the desk's: the default profile is listed nowhere, so it is never renamed, recoloured or removed.
 * Main mints every id (`p-` and BROWSER_PROFILE_ID_MINTED_CHARS of `[a-z0-9]`, from a CSPRNG); the rule's wider length
 * is what a reader takes. */
export const BROWSER_PROFILE_ID_PATTERN = /^p-[a-z0-9]{16,32}$/u;
export const BrowserProfileIdSchema = z.string().regex(BROWSER_PROFILE_ID_PATTERN);
export type BrowserProfileId = z.infer<typeof BrowserProfileIdSchema>;
/** BP-S1b — how many of `[a-z0-9]` follow `p-` in an id main mints. */
export const BROWSER_PROFILE_ID_MINTED_CHARS = 24;

/** BP-S1b — the most characters a profile's label holds, once trimmed. */
export const BROWSER_PROFILE_LABEL_MAX = 64;
/** BP-S1b — a profile's label, the person's own words for it: trimmed, then 1 to BROWSER_PROFILE_LABEL_MAX characters,
 * with no control character. It names nothing on disk (an id names the folder, and a rename moves none), and it never
 * reaches a log line or an audit attribute: a log names a profile by its id. */
export const BrowserProfileLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(BROWSER_PROFILE_LABEL_MAX)
  .refine(hasNoControlCharacters, "control characters are forbidden");

/** BP-S1b — a profile's light: one id of DESIGN.md §2.11's set (BP-D20 A, a point of light in the profile's badge), in
 * its dealing order (New browser profile… takes the next free one, the renderer's to pick). A record keeps the id,
 * never a hex: the value is the token's (`--vf-profile-<id>`). §2.11 marks the set ‹draft›; a change to it changes
 * this tuple, and a reader then takes the old ids too, or a list that holds one reads as corrupt. Default wears none. */
export const BROWSER_PROFILE_COLORS = ["violet", "aqua", "rose", "lime"] as const;
export const BrowserProfileColorSchema = z.enum(BROWSER_PROFILE_COLORS);
export type BrowserProfileColor = z.infer<typeof BrowserProfileColorSchema>;

/** BP mend 3 (2026-11-28) — a light as a RECORD keeps it, read tolerantly: one of BROWSER_PROFILE_COLORS, or the id of a
 * light a later build deals (a short lowercase word), which this build draws as none. Its record stands either way: one
 * light this build does not know never makes the list unreadable. A change this build asks still names one of its own
 * four (`BrowserProfileColorSchema`, in the create and recolour params). */
export const BrowserProfileLightSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/u);

/** BP mend 3 (2026-11-28; DESIGN.md §9, ‹draft›) — the most characters a NAME the person gives holds, once trimmed: main
 * holds a create's and a rename's label to it, and the Browser's rows and the badge's list take no more. A record's label
 * is still read to BROWSER_PROFILE_LABEL_MAX (a list written before the rule stands). */
export const BROWSER_PROFILE_NAME_MAX = 40;
export const BrowserProfileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(BROWSER_PROFILE_NAME_MAX)
  .refine(hasNoControlCharacters, "control characters are forbidden");

/** BP mend 3 (2026-11-28) — the most bytes main reads of the list's file. A list at its bounds (63 records, 4096 removed
 * ids) is about 160 KiB as main writes it; a file past this is a NAMED failed state (`oversize`), never read. */
export const BROWSER_PROFILES_FILE_MAX_BYTES = 1024 * 1024;

/** BP-S1b — one named browser profile, as main keeps it in the person's list on this Mac (BP-D11: each Mac keeps its
 * own, and a profile is used only on the Mac it is on). */
export const BrowserProfileRecord = z
  .object({
    id: BrowserProfileIdSchema,
    label: BrowserProfileLabelSchema,
    /** its light's id (BP mend 3: read tolerantly, `BrowserProfileLightSchema`) */
    color: BrowserProfileLightSchema,
    /** when main made it, ISO 8601 in UTC */
    createdAt: z.string().datetime(),
  })
  .passthrough();
export type BrowserProfileRecord = z.infer<typeof BrowserProfileRecord>;

/** BP-S1b — the most NAMED profiles the list holds: with Default, a person has at most BROWSER_PROFILES_MAX browser
 * profiles, so Clear all (Default and every listed one) stays within `BrowserDataClearResult.profiles`' bound. */
export const BROWSER_PROFILES_NAMED_MAX = BROWSER_PROFILES_MAX - 1;
/** BP-S1b — the most removed ids the list keeps. Removals only grow, and one past this is refused (`full`). */
export const BROWSER_PROFILES_REMOVED_MAX = 4096;

/**
 * BP-S1b (2026-11-27) — THE PERSON'S BROWSER PROFILES ON THIS MAC, as main keeps them (`LAYOUT.BROWSER_PROFILES_FILE`)
 * and as every window is told them (`IPC_CHANNELS.browserProfilesChanged`, the whole list):
 *  - `profiles`: the named ones (Default is listed nowhere), each id once;
 *  - `removed`: every id taken off the list. It only grows, and none of it is listed again: main's mint refuses a
 *    removed id as it refuses one never listed;
 *  - `lastUsed`: the profile a new pane starts in (BP-D18 A): the desk's, or a listed id.
 * With no file it is `emptyBrowserProfiles()`. A file that breaks any rule here is no list (corrupt), never part of one.
 */
export const BrowserProfiles = z
  .object({
    profiles: z.array(BrowserProfileRecord).max(BROWSER_PROFILES_NAMED_MAX),
    removed: z.array(BrowserProfileIdSchema).max(BROWSER_PROFILES_REMOVED_MAX),
    lastUsed: BrowserProfileRefSchema,
  })
  .passthrough()
  .superRefine((list, context) => {
    const listed = new Set<string>();
    list.profiles.forEach((profile, index) => {
      if (listed.has(profile.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["profiles", index, "id"],
          message: "a profile is listed once",
        });
      }
      listed.add(profile.id);
    });
    const removed = new Set<string>();
    list.removed.forEach((id, index) => {
      if (listed.has(id) || removed.has(id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["removed", index],
          message: "a removed id is kept once, and is no listed profile's",
        });
      }
      removed.add(id);
    });
    if (list.lastUsed !== BROWSER_DESK_PROFILE_REF && !listed.has(list.lastUsed)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lastUsed"],
        message: "the profile used last is the desk's or a listed one",
      });
    }
  });
export type BrowserProfiles = z.infer<typeof BrowserProfiles>;

/** BP-S1b — the list with no file: no named profile, nothing removed, and the desk's the one used last. */
export function emptyBrowserProfiles(): BrowserProfiles {
  return { profiles: [], removed: [], lastUsed: BROWSER_DESK_PROFILE_REF };
}

export const LiveSurfaceBrowserSourceV1 = z
  .object({
    kind: z.literal("browser"),
    initialUrl: LiveSurfaceUrlV1,
    /** User mute preference; visibility may also silence the source. */
    muted: z.boolean().optional(),
    profile: z
      .object({
        mode: z.enum(["persistent", "memory"]),
        ref: LiveSurfaceBoundedTextV1,
      })
      .passthrough(),
    logicalViewport: LiveSurfaceLogicalSizeV1,
    deviceScaleFactor: z.number().finite().positive().max(8).optional(),
    /** PT-4: the device the page is born on (an `emulate` command moves it under a running page). */
    emulation: LiveSurfaceBrowserEmulationV1.optional(),
    /**
     * PT-5a: what the producer does when the page STOPS — its process gone, or unresponsive past the producer's bound.
     * `restart` (absent: this) — start it again by itself, within its restart budget, as before. `say` — the page is said
     * to have stopped (`failed`, `producer-crashed` / `frame-stalled`, its address kept) and waits for a `reload`: a page a
     * person was using has lost what they had in it, and they are told.
     */
    whenStopped: z.enum(["restart", "say"]).optional(),
  })
  .passthrough();
export type LiveSurfaceBrowserSourceV1 = z.infer<typeof LiveSurfaceBrowserSourceV1>;

export const LiveSurfaceSckWindowSourceV1 = z
  .object({
    kind: z.literal("sck-window"),
    /** Opaque enumeration result, never durable truth or capture authority by itself. */
    sourceRef: LiveSurfaceBoundedTextV1,
    crop: LiveSurfaceCropV1.optional(),
    captureCursor: z.boolean().default(false),
  })
  .passthrough();
export type LiveSurfaceSckWindowSourceV1 = z.infer<typeof LiveSurfaceSckWindowSourceV1>;

export const LiveSurfaceIosSimulatorSourceV1 = z
  .object({
    kind: z.literal("ios-simulator"),
    udid: z
      .string()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9-]+$/u),
    /** Optional current resolution hint; the resolver must still revalidate it. */
    windowRef: LiveSurfaceBoundedTextV1.optional(),
    crop: LiveSurfaceCropV1.default({ mode: "auto" }),
  })
  .passthrough();
export type LiveSurfaceIosSimulatorSourceV1 = z.infer<typeof LiveSurfaceIosSimulatorSourceV1>;

/** A CoreSimulator device type, as Xcode names it (`com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro`; Apple's own
 * spellings keep their dashes — the 2nd-generation SE's is `iPhone-SE--2nd-generation-`). */
export const CoreSimulatorDeviceTypeIdV1 = z
  .string()
  .max(128)
  .regex(/^com\.apple\.CoreSimulator\.SimDeviceType\.[A-Za-z0-9-]+$/u);
export type CoreSimulatorDeviceTypeIdV1 = z.infer<typeof CoreSimulatorDeviceTypeIdV1>;

/** A CoreSimulator runtime, as Xcode names it (`com.apple.CoreSimulator.SimRuntime.iOS-26-1`). */
export const CoreSimulatorRuntimeIdV1 = z
  .string()
  .max(128)
  .regex(/^com\.apple\.CoreSimulator\.SimRuntime\.[A-Za-z0-9-]+$/u);
export type CoreSimulatorRuntimeIdV1 = z.infer<typeof CoreSimulatorRuntimeIdV1>;

/**
 * PT-S1 — THE DEVICE A PHONE ON THE DESK IS BOUND TO: a CoreSimulator device type and runtime — the durable half of a
 * simulator surface, kept in the document as the phone's `binding` prop. Never a UDID: a UDID names one simulator on
 * one Mac, so each Mac attaches its OWN simulator of the bound type (the phone asks main with the
 * `LiveSurfaceIosSimulatorDeviceSourceV1` below — PT-S2 —, and main finds or creates one and resolves it to the UDID-keyed
 * `LiveSurfaceIosSimulatorSourceV1` above, which never leaves this machine). The resolver re-validates a binding it reads,
 * as it does every privileged spec.
 */
export const LiveSurfaceIosSimulatorBindingV1 = z
  .object({
    deviceType: CoreSimulatorDeviceTypeIdV1,
    runtime: CoreSimulatorRuntimeIdV1,
    /** Local pane identity. Main resolves its managed device on this host. */
    instance: z.string().min(1).max(512).optional(),
  })
  .passthrough();
export type LiveSurfaceIosSimulatorBindingV1 = z.infer<typeof LiveSurfaceIosSimulatorBindingV1>;

/** Whose device a simulator's `binding` prop shows: none (no face opens), its own, or one of the person's. */
export type SimulatorBindingDevice = "none" | "own" | "person";

/** A `binding` prop read as the bundled iOS Simulator reads it: whose device it shows, and its two ids where it binds one.
 * One that shows the person's is `plain` where it says a model and an iOS and nothing else (no `dedicated`, no other
 * key): the desk door makes that one a device of the phone's own, and refuses one that asked for something else. */
export type SimulatorBindingRead =
  | { readonly device: "none" }
  | {
      readonly device: "own";
      readonly binding: { readonly deviceType: string; readonly runtime: string };
    }
  | {
      readonly device: "person";
      readonly binding: { readonly deviceType: string; readonly runtime: string };
      readonly plain: boolean;
    };

/** Item 581 overturned (2026-11-24): the prop the bundled iOS Simulator keeps its binding in (`plugins/simulator`'s
 * `PROP.binding`, held equal by its own row): the one name the doors that hold an agent's phone read it by. */
export const SIMULATOR_BINDING_PROP = "binding";

/**
 * Item 581 overturned (2026-11-24) — WHOSE DEVICE A PHONE'S `binding` PROP SHOWS, read exactly as the bundled iOS Simulator
 * reads it (its cell's JSON, or the parsed value; `plugins/simulator`'s `bindingOf`): `none` where the contract reads no
 * binding (the prop's empty default, or anything it refuses: no face opens); `own` where it carries `dedicated: true`,
 * which the window turns into the phone's own `instance` and main into a device of VibeField's own, made for that phone
 * (item 568); `person` for any other binding, which main resolves to one of THIS Mac's devices, the person's. An agent's
 * place of a kind `AGENT_PLACEABLE_LIVE` names under `ios-simulator` keeps its device in this prop, and shows `none` or
 * `own` only: fieldd's desk door holds it there (it writes a `plain` one as the phone's own, and refuses any other
 * `person`), and the window's applier refuses `person`. The ids returned are the two the contract read, never an
 * `instance` (the window's alone to set) and never a UDID.
 */
export function simulatorBindingOf(value: unknown): SimulatorBindingRead {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return { device: "none" };
    }
  }
  const read = LiveSurfaceIosSimulatorBindingV1.safeParse(parsed);
  if (!read.success) return { device: "none" };
  const binding = { deviceType: read.data.deviceType, runtime: read.data.runtime };
  if (read.data.dedicated === true) return { device: "own", binding };
  // the contract is a tolerant reader: every key the value carried is still on what it read
  const plain = Object.keys(read.data).every((key) => key === "deviceType" || key === "runtime");
  return { device: "person", binding, plain };
}

/** PT-S2 — NEVER A UDID OUTSIDE MAIN: a `udid` on a shape the renderer sends or reads of a bound phone is REFUSED, never
 * carried along (each such shape is otherwise a tolerant reader) — a main-side spread of a device row fails main's own
 * parse instead of handing the window a UDID. */
const LiveSurfaceNoUdidV1 = z.never().optional();

/**
 * PT-S2 (R1) — A PHONE ASKS MAIN FOR ITS DEVICE BY ITS BINDING: the bound device type and runtime, never a UDID. Main
 * resolves it on THIS Mac and keeps what it picked — the exact type on the exact runtime; else the same type on any
 * installed runtime, a booted one first, then the newest; else none (the summary's `simulator` says which, and what it
 * attached). A NEW kind, not `ios-simulator` with an exactly-one-of refine: a discriminated union cannot hold two
 * `ios-simulator` shapes, and a refine would make this union a ZodEffects inside every params that embeds it. ONE stream
 * a device: main dedupes this kind on its binding and crop even when a `reuseKey` is sent, and two bindings that resolve
 * to one device share it. Created, never listed (as a browser source is): it enumerates nothing.
 */
export const LiveSurfaceIosSimulatorDeviceSourceV1 = z
  .object({
    kind: z.literal("ios-simulator-device"),
    binding: LiveSurfaceIosSimulatorBindingV1,
    crop: LiveSurfaceCropV1.default({ mode: "auto" }),
    udid: LiveSurfaceNoUdidV1,
  })
  .passthrough();
export type LiveSurfaceIosSimulatorDeviceSourceV1 = z.infer<
  typeof LiveSurfaceIosSimulatorDeviceSourceV1
>;

export const LiveSurfaceSourceSpecV1 = z.discriminatedUnion("kind", [
  LiveSurfaceBrowserSourceV1,
  LiveSurfaceSckWindowSourceV1,
  LiveSurfaceIosSimulatorSourceV1,
  LiveSurfaceIosSimulatorDeviceSourceV1,
]);
export type LiveSurfaceSourceSpecV1 = z.infer<typeof LiveSurfaceSourceSpecV1>;

export const LIVE_SURFACE_FPS_BUCKETS_V1 = [0, 2, 5, 10, 15, 30, 60] as const;
export const LiveSurfaceFpsBucketV1 = z.union([
  z.literal(0),
  z.literal(2),
  z.literal(5),
  z.literal(10),
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);
export type LiveSurfaceFpsBucketV1 = z.infer<typeof LiveSurfaceFpsBucketV1>;

export const LiveSurfaceDemandV1 = z
  .object({
    revision: LiveSurfaceRevisionV1,
    mode: z.enum(["live", "paused", "hibernated"]),
    targetFps: LiveSurfaceFpsBucketV1,
    targetRasterSize: LiveSurfacePixelSizeV1.optional(),
    /** The layout size the holder wants the source to lay out at (CSS logical
     * units — LSF D8's first variable, distinct from the raster and from the
     * presentation transform). Producers whose capability block declares
     * `resizeLogicalViewport: false` ignore it; for a browser source it is the
     * page's viewport, so a card-sized holder gets a card-sized layout
     * (DT-3f). Absent means "no layout opinion": the source keeps its own. */
    logicalViewport: LiveSurfaceLogicalSizeV1.optional(),
    priority: z.number().int().min(0).max(100),
    interactive: z.boolean(),
  })
  .passthrough()
  .superRefine((demand, context) => {
    if (demand.mode === "live" && demand.targetFps === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetFps"],
        message: "live demand requires a non-zero FPS bucket",
      });
    }
    if (demand.mode !== "live" && demand.targetFps !== 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetFps"],
        message: "paused and hibernated demand require zero FPS",
      });
    }
  });
export type LiveSurfaceDemandV1 = z.infer<typeof LiveSurfaceDemandV1>;

export const LiveSurfaceLifecycleStateV1 = z.enum([
  "created",
  "starting",
  "live",
  "paused",
  "hibernated",
  "reconnecting",
  "failed",
  "closed",
]);
export type LiveSurfaceLifecycleStateV1 = z.infer<typeof LiveSurfaceLifecycleStateV1>;

export const LiveSurfaceTransportV1 = z.enum(["shared-texture", "cpu-bgra"]);
export type LiveSurfaceTransportV1 = z.infer<typeof LiveSurfaceTransportV1>;

export const LiveSurfacePixelFormatV1 = z.enum(["bgra", "rgba", "nv12", "p010"]);
export type LiveSurfacePixelFormatV1 = z.infer<typeof LiveSurfacePixelFormatV1>;

export const LiveSurfaceColorSpaceV1 = z.enum(["srgb", "display-p3", "rec709"]);
export type LiveSurfaceColorSpaceV1 = z.infer<typeof LiveSurfaceColorSpaceV1>;

export const LiveSurfaceAlphaModeV1 = z.enum(["opaque", "premultiplied"]);
export type LiveSurfaceAlphaModeV1 = z.infer<typeof LiveSurfaceAlphaModeV1>;

const LiveSurfaceFrameMetadataFieldsV1 = {
  v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
  surfaceId: LiveSurfaceIdV1,
  producerEpoch: LiveSurfaceRevisionV1,
  sequence: LiveSurfaceSequenceV1,
  geometry: LiveSurfaceGeometryV1,
  /** Monotonic host clock. This is the authoritative local frame-age origin. */
  hostReceivedAtUs: LiveSurfaceSequenceV1,
  producerTimestamp: z
    .object({
      clockDomain: LiveSurfaceBoundedTextV1,
      timestampUs: LiveSurfaceSequenceV1,
    })
    .passthrough()
    .optional(),
  colorSpace: LiveSurfaceColorSpaceV1,
  alphaMode: LiveSurfaceAlphaModeV1,
  /** PT-5b3: a browser's frame says the DOCUMENT it is of — the producer's `browser.document` at its paint. Absent: a
   * producer that counts none; a holder then takes the document that stood when the frame ARRIVED, never the one that
   * stands when it is consumed. */
  document: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
} as const;

/** Transport capability and degradation state are one coherent observation. */
export const LiveSurfaceFrameMetadataV1 = z.discriminatedUnion("transport", [
  z
    .object({
      ...LiveSurfaceFrameMetadataFieldsV1,
      transport: z.literal("shared-texture"),
      pixelFormat: LiveSurfacePixelFormatV1,
      degradedMode: z.never().optional(),
    })
    .passthrough(),
  z
    .object({
      ...LiveSurfaceFrameMetadataFieldsV1,
      transport: z.literal("cpu-bgra"),
      pixelFormat: z.enum(["bgra", "rgba"]),
      degradedMode: z.literal("cpu-bitmap"),
    })
    .passthrough(),
]);
export type LiveSurfaceFrameMetadataV1 = z.infer<typeof LiveSurfaceFrameMetadataV1>;

/**
 * Presentation-local interaction and geometry affordances. Semantic browser
 * automation, network/session inspection, and native-window control belong to
 * separately authorized control subsystems and are intentionally absent.
 */
export const LiveSurfacePresentationCapabilitiesV1 = z
  .object({
    pointer: z.boolean(),
    wheel: z.boolean(),
    keyboard: z.boolean(),
    textInput: z.boolean(),
    touch: z.boolean(),
    rotateDevice: z.boolean(),
    resizeLogicalViewport: z.boolean(),
    resizeBackingRaster: z.boolean(),
    crop: z.boolean(),
  })
  .passthrough();
export type LiveSurfacePresentationCapabilitiesV1 = z.infer<
  typeof LiveSurfacePresentationCapabilitiesV1
>;

export const LiveSurfaceErrorCodeV1 = z.enum([
  "unsupported",
  "permission-denied",
  "source-not-found",
  "source-closed",
  "producer-crashed",
  "frame-stalled",
  "transport-degraded",
  "device-lost",
  "lease-timeout",
  "protocol-violation",
  "security-rejected",
  // BP-S7 (2026-11-27): main ENDED the page because its browser profile was deleted on this Mac (the profiles' delete
  // door, BP-D19 A's Delete…). Said on its closing summary, `permanent`: nothing opens in that profile again (the mint
  // refuses a removed id), and the window's face says so (DESIGN.md §8 "A pane's browser profile", §9's words).
  "profile-removed",
]);
export type LiveSurfaceErrorCodeV1 = z.infer<typeof LiveSurfaceErrorCodeV1>;

export const LiveSurfaceErrorV1 = z
  .object({
    code: LiveSurfaceErrorCodeV1,
    message: LiveSurfaceBoundedTextV1,
    recovery: z.enum(["automatic", "user-action", "permanent"]),
  })
  .passthrough();
export type LiveSurfaceErrorV1 = z.infer<typeof LiveSurfaceErrorV1>;

/** Opaque one-use authority. The privileged source specification stays main-side. */
export const LiveSurfaceAttachTicketV1 = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    token: z
      .string()
      .min(32)
      .max(256)
      .regex(/^[A-Za-z0-9_-]+$/u),
  })
  .passthrough();
export type LiveSurfaceAttachTicketV1 = z.infer<typeof LiveSurfaceAttachTicketV1>;

/** PT-5a: why a browser page's LOAD failed, in the producer's words (a holder says each in a person's). A certificate is
 * refused, never bypassed; `blocked` is the surface's own policy (a scheme it does not open). PT-5b2 (ruling 6) — and a
 * load that ENDED with no document of the page standing and nothing under way: `no-document` (the address answered with
 * no page — an attachment, an empty answer; the engine says only that the load stopped) and `stopped` (the person
 * stopped it before anything of the page arrived). Its `url` is the address that was asked for, as for every failure. */
export const LiveSurfaceLoadFailureV1 = z.enum([
  "name-not-resolved",
  "offline",
  "connection-refused",
  "connection-failed",
  "timed-out",
  "certificate",
  "blocked",
  "no-document",
  "stopped",
  "failed",
]);
export type LiveSurfaceLoadFailureV1 = z.infer<typeof LiveSurfaceLoadFailureV1>;

/** PT-4: the most a favicon may weigh — kept small; one past it is none. Its base64 is four characters for three bytes.
 * (PT-5a: its bytes no longer ride every summary of the page's state — see `favicon` below.) */
export const LIVE_SURFACE_FAVICON_MAX_BYTES = 32 * 1024;
export const LIVE_SURFACE_FAVICON_MAX_BASE64 = 4 * Math.ceil(LIVE_SURFACE_FAVICON_MAX_BYTES / 3);

/** The browser producer's committed navigation truth, carried on runtime
 * summaries so chrome (URL bar, back/forward) renders facts, never guesses.
 * Plain state like `error` — no revision of its own; the control port is FIFO
 * and the producer publishes monotonically. Part of the DT-D6 input lane (its
 * event and command shapes live beside the renderer control union below). */
export const LiveSurfaceBrowserStateV1 = z
  .object({
    url: LiveSurfaceUrlV1,
    title: LiveSurfaceBoundedTextV1.optional(),
    loading: z.boolean(),
    canGoBack: z.boolean(),
    canGoForward: z.boolean(),
    /** The page is in HTML fullscreen within its browser pane. */
    fullscreen: z.boolean().optional(),
    /** PT-3: the CSS cursor the page shows where the pointer last was (`pointer` over a link, `text` over a field) — the
     * producer's `cursor-changed`, as a CSS cursor name; absent until the page has said one. */
    cursor: z
      .string()
      .regex(/^[a-z][a-z-]{0,31}$/)
      .optional(),
    /** PT-4: the page's FAVICON — fetched by the producer through the page's own session (http/https only), held to
     * `LIVE_SURFACE_FAVICON_MAX_BYTES`: its bytes (base64), their media type, and a short digest a holder compares instead
     * of the bytes. Absent: the page has none the producer could read (a holder draws its generic mark).
     * PT-5a — THE BYTES CROSS ONCE A KEY: on an attachment's port `data` rides only the FIRST summary that names a key
     * (the attach's own, or the one that first says it); every later summary of that key carries the key and the media
     * type alone — each cursor move in hand is a summary, and up to 43,692 characters rode each one. The renderer's
     * attachment keeps the bytes it was sent and its `summary` is whole again (a holder reads `data` as before); a key
     * whose bytes it was never sent is no favicon. Main-side (the producer's own summary) `data` is always there. */
    favicon: z
      .object({
        key: z.string().regex(/^[a-f0-9]{16}$/u),
        mediaType: z.string().regex(/^image\/[a-z0-9.+-]{1,40}$/u),
        data: z
          .string()
          .min(4)
          .max(LIVE_SURFACE_FAVICON_MAX_BASE64)
          .regex(/^[A-Za-z0-9+/]+={0,2}$/u)
          .optional(),
      })
      .passthrough()
      .optional(),
    /** PT-5b3 — WHICH DOCUMENT the page is at: a serial that moves when a document COMMITS (a navigation's commit; the
     * engine's error page standing in a failed address's place) and never at a move within one (a hash, `pushState`,
     * `replaceState`). It counts for the surface's life: a window made anew begins another. Whoever asks "is this
     * another document?" — whose pixels a texture holds, whose scale was read — asks this. Absent: no document of the
     * page STANDS in its window (none has committed yet — in a window made anew too —, the page is at rest or failed,
     * headed elsewhere before its first commit, or its load ended with nothing: PT-5c), or the producer counts none: a
     * holder then reads it by the address, as before. */
    document: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    /** PT-5a: the page's last LOAD FAILED. `url` is still the address that was ASKED for — never the engine's error page —
     * and there is no `title`; a `reload` asks for it again. Absent once a page commits. */
    failure: z.object({ reason: LiveSurfaceLoadFailureV1 }).passthrough().optional(),
    /** PT-5a: the last thing the page asked for that it MAY NOT have and a person should be told of — a download,
     * cancelled, or (BP-D1, thinking-browser-profile.md, 2026-10-26) a Chromium PERMISSION, denied: `permission` names it
     * (Chromium's word — `geolocation`, `notifications`, …; `camera` and `microphone` for a media request), and only a
     * permission names one. `serial` counts the page's refusals: a holder says it (for a moment) when the serial moves, never twice. */
    refused: z
      .discriminatedUnion("what", [
        z
          .object({
            what: z.literal("download"),
            serial: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
          })
          .passthrough(),
        z
          .object({
            what: z.literal("permission"),
            permission: z.string().regex(/^[a-z][A-Za-z-]{0,47}$/),
            serial: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
          })
          .passthrough(),
      ])
      .optional(),
    /** EY-1 (2026-11-19) — where an agent's act lands on the page, in CSS px of the page's logical size, while the act
     * runs; absent otherwise. Only the act point rides the summary: who is using the page is the object's presence. */
    act: z
      .object({
        x: z.number().finite().min(0).max(LIVE_SURFACE_MAX_DIMENSION),
        y: z.number().finite().min(0).max(LIVE_SURFACE_MAX_DIMENSION),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type LiveSurfaceBrowserStateV1 = z.infer<typeof LiveSurfaceBrowserStateV1>;

/** PT-S2: a simulator device's name as a face may say it — the SDK's reader (`liveSimulatorFace`) takes no longer one, and
 * a face whose words it refuses says none of them; main omits a name past it. */
const LiveSurfaceSimulatorNameV1 = z
  .string()
  .min(1)
  .max(128)
  .refine(hasNoControlCharacters, "control characters are forbidden");

/**
 * PT-S2 (R2) — WHERE A BOUND SIMULATOR IS, in its producer's FACT words (the renderer says each in the SDK's nine —
 * `LIVE_SIMULATOR_STATES` — as it says `LiveSurfaceLoadFailureV1` in `LIVE_BROWSER_FAILURES`; `live` and `at rest` are the
 * renderer's own knowledge: its ask, the desk's cap, the frames it has shown):
 *  - `no-simulator` — no Simulator on this Mac: `xcode-select -p` or the simctl binary failed main's probe (no `xcrun` runs
 *    before it passes), or this shell has no capture helper (not a Mac, or a build without one);
 *  - `no-permission` — the system refused main the Simulator's window (Screen Recording);
 *  - `no-device` — no device of the bound type on this Mac, on any installed runtime;
 *  - `off` — the device is shut down (or shutting down);
 *  - `booting` — the device is on its way up: CoreSimulator's own booting or creating, or an act's boot or create still
 *    running, until its window can be streamed;
 *  - `no-window` — booted, and Simulator.app shows no window of it;
 *  - `streaming` — booted, its window found, the capture granted: main forwards the renderer's demand, so frames flow
 *    under a live one (main withholds demand until here, and re-forwards the last ask when it arrives);
 *  - `stopped` — it WAS streaming and its window went while the device stayed booted (Simulator.app quit or crashed):
 *    the device's condition beats it — a device shut down mid-stream is `off`.
 */
export const LiveSurfaceSimulatorConditionV1 = z.enum([
  "no-simulator",
  "no-permission",
  "no-device",
  "off",
  "booting",
  "no-window",
  "streaming",
  "stopped",
]);
export type LiveSurfaceSimulatorConditionV1 = z.infer<typeof LiveSurfaceSimulatorConditionV1>;

/**
 * PT-S2 (R4) — THE ACTS A BOUND SIMULATOR'S FACE OFFERS, as main runs them (each single-flight; the device and its UDID
 * are main's own, so no verb takes an argument):
 *  - `boot` — boot the device, then show its window;
 *  - `create` — create one of the bound type (on the binding's runtime if installed, else the newest that runs the type),
 *    boot it and show its window: ONE act;
 *  - `show` — show the device's window (Simulator.app, opened on that device);
 *  - `retry` — stream again on a fresh live demand, the device's window shown first when it has none (a device shut
 *    down is `off`, whose act is `boot`);
 *  - `open-settings` — the system's Screen Recording settings, at main's own fixed address.
 */
export const LiveSurfaceDeviceVerbV1 = z.enum(["boot", "create", "show", "retry", "open-settings"]);
export type LiveSurfaceDeviceVerbV1 = z.infer<typeof LiveSurfaceDeviceVerbV1>;

/**
 * PT-S2 — A BOUND SIMULATOR'S FACTS, carried on runtime summaries as `browser` carries a page's: plain state, no revision
 * of its own — a change republishes the summary at the same `stateRevision`, which the control session allows. Never a
 * UDID (refused, as on the source):
 *  - `condition` — where the device is (above);
 *  - `name` — the attached device's name as simctl says it (with no device, its type's) — absent: main knows none;
 *  - `deviceType`, `runtime` — what main ATTACHED, which may not be the binding's runtime when this Mac lacks the bound
 *    one (R3: the face says so honestly) — absent while nothing is attached;
 *  - `acting` — the act in flight, while it runs — absent: none;
 *  - `degraded` — true when the crop fell back to the whole window (R6: no Accessibility to find the screen in it): still
 *    `streaming`, its title bar and bezel showing — absent: the crop is the screen's, or there is no stream.
 */
export const LiveSurfaceSimulatorStateV1 = z
  .object({
    condition: LiveSurfaceSimulatorConditionV1,
    name: LiveSurfaceSimulatorNameV1.optional(),
    deviceType: CoreSimulatorDeviceTypeIdV1.optional(),
    runtime: CoreSimulatorRuntimeIdV1.optional(),
    acting: LiveSurfaceDeviceVerbV1.optional(),
    configurationUnavailable: z.literal(true).optional(),
    degraded: z.boolean().optional(),
    udid: LiveSurfaceNoUdidV1,
  })
  .passthrough();
export type LiveSurfaceSimulatorStateV1 = z.infer<typeof LiveSurfaceSimulatorStateV1>;

export const LiveSurfaceRuntimeSummaryV1 = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    surfaceId: LiveSurfaceIdV1,
    state: LiveSurfaceLifecycleStateV1,
    producerEpoch: LiveSurfaceRevisionV1,
    stateRevision: LiveSurfaceRevisionV1,
    capabilities: LiveSurfacePresentationCapabilitiesV1,
    transport: LiveSurfaceTransportV1.optional(),
    geometry: LiveSurfaceGeometryV1.optional(),
    /** Browser sources only: the producer's committed navigation truth. */
    browser: LiveSurfaceBrowserStateV1.optional(),
    /** PT-S2 — bound-simulator sources only (`ios-simulator-device`): where the device is, in the producer's facts. */
    simulator: LiveSurfaceSimulatorStateV1.optional(),
    error: LiveSurfaceErrorV1.optional(),
  })
  .passthrough();
export type LiveSurfaceRuntimeSummaryV1 = z.infer<typeof LiveSurfaceRuntimeSummaryV1>;

/** One renderer-generation port handoff. The transferred ports are the capability. */
export const LiveSurfacePortBootstrapV1 = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    rendererGeneration: LiveSurfaceRevisionV1,
  })
  .passthrough();
export type LiveSurfacePortBootstrapV1 = z.infer<typeof LiveSurfacePortBootstrapV1>;

export const LiveSurfaceAttachmentDescriptorV1 = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    attachmentId: LiveSurfaceAttachmentIdV1,
    summary: LiveSurfaceRuntimeSummaryV1,
  })
  .passthrough()
  .superRefine((descriptor, context) => {
    if (descriptor.attachmentId === descriptor.summary.surfaceId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["attachmentId"],
        message: "attachment identity must be distinct from surface identity",
      });
    }
  });
export type LiveSurfaceAttachmentDescriptorV1 = z.infer<typeof LiveSurfaceAttachmentDescriptorV1>;

// ── the human input lane (DT-3 — thinking-devtools-pack.md DT-D6) ──
// Fire-and-forget renderer→main events on the SAME generation-scoped control
// port the attachment already rides, gated main-side by the ticket's
// operations ("pointer"/"keyboard"/"navigate" — browser sources mint them,
// capture and Simulator stay view-only; PT-S2: a bound Simulator mints
// "device" for its face's acts, which manage the device and never reach inside
// it). Coordinates are CSS LOGICAL pixels in the surface's `logicalSize` space
// (LSF §10.2): the sender maps its canvas box to logical space and NEVER
// re-scales by raster or visibleRect; the input envelope carries the geometry
// revision that mapping used, and the PRODUCER drops stale revisions rather
// than guessing.

export const LiveSurfacePointerButtonV1 = z.enum(["left", "middle", "right"]);
export type LiveSurfacePointerButtonV1 = z.infer<typeof LiveSurfacePointerButtonV1>;

export const LiveSurfaceKeyModifiersV1 = z
  .object({
    alt: z.boolean(),
    ctrl: z.boolean(),
    meta: z.boolean(),
    shift: z.boolean(),
  })
  .passthrough();
export type LiveSurfaceKeyModifiersV1 = z.infer<typeof LiveSurfaceKeyModifiersV1>;

const LiveSurfaceLogicalCoordinateV1 = z.number().finite().min(0).max(LIVE_SURFACE_MAX_DIMENSION);

export const LiveSurfaceInputEventV1 = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("pointer"),
      action: z.enum(["move", "down", "up"]),
      x: LiveSurfaceLogicalCoordinateV1,
      y: LiveSurfaceLogicalCoordinateV1,
      /** Absent on `move`; a down/up without one is the primary button. */
      button: LiveSurfacePointerButtonV1.optional(),
      clickCount: z.number().int().min(1).max(3).optional(),
      /** PT-3: the buttons HELD (DOM's mask — 1 primary, 2 secondary, 4 middle): a move with the primary held is a drag (a
       * page's text selection); absent — none held. */
      buttons: z.number().int().min(0).max(31).optional(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("wheel"),
      x: LiveSurfaceLogicalCoordinateV1,
      y: LiveSurfaceLogicalCoordinateV1,
      deltaX: z.number().finite().min(-100_000).max(100_000),
      deltaY: z.number().finite().min(-100_000).max(100_000),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("key"),
      action: z.enum(["down", "up"]),
      /** DOM `KeyboardEvent.key` / `.code`; the producer re-validates both. */
      key: z.string().min(1).max(32),
      code: z.string().min(1).max(64),
      modifiers: LiveSurfaceKeyModifiersV1,
      autoRepeat: z.boolean().optional(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("text"),
      /** Committed text (typing, IME composition end, paste). Long pastes are
       * chunked by the sender; the bound matches the producer's own. */
      text: z.string().min(1).max(16_384),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("compose"),
      /** PT-3: an IME COMPOSITION as it runs (the preedit — `""` as one starts) and the caret within it (the producer
       * holds it to the text's length); its end rides `text` (the committed string). Gated as keys are (`keyboard`). */
      text: z.string().max(16_384),
      caret: z.number().int().min(0).max(16_384),
    })
    .passthrough(),
]);
export type LiveSurfaceInputEventV1 = z.infer<typeof LiveSurfaceInputEventV1>;

/** Chrome-initiated navigation on a browser surface. `go` is re-validated by
 * the producer against the same top-level scheme policy as the initial load.
 * PT-4 — `emulate`: the page seen as another device, or in another scheme (the chrome's device switch): the producer
 * re-applies it under the running page, and reloads the page ONCE when what the page is told of its device moved (its
 * agent, its hints, mobile, touch) — a scheme or a density alone is told live. The same emulation again is nothing. */
export const LiveSurfaceNavigationCommandV1 = z.discriminatedUnion("action", [
  z.object({ action: z.literal("go"), url: LiveSurfaceUrlV1 }).passthrough(),
  z.object({ action: z.literal("back") }).passthrough(),
  z.object({ action: z.literal("forward") }).passthrough(),
  z.object({ action: z.literal("reload") }).passthrough(),
  z.object({ action: z.literal("stop") }).passthrough(),
  z.object({ action: z.literal("mute"), muted: z.boolean() }).passthrough(),
  z
    .object({ action: z.literal("emulate"), emulation: LiveSurfaceBrowserEmulationV1 })
    .passthrough(),
]);
export type LiveSurfaceNavigationCommandV1 = z.infer<typeof LiveSurfaceNavigationCommandV1>;

/** PT-S2 — a bound simulator face's act (`LiveSurfaceDeviceVerbV1`), on its own message and its own operation (`device`),
 * never a navigation: a browser ticket sends no device verb and a simulator ticket navigates nothing. A verb alone — the
 * device, its name and its UDID are main's (LSF-D6: no caller identifier becomes authority); an act sent in another
 * condition than its own is nothing, since the face races the summary. */
export const LiveSurfaceDeviceCommandV1 = z.object({ verb: LiveSurfaceDeviceVerbV1 }).passthrough();
export type LiveSurfaceDeviceCommandV1 = z.infer<typeof LiveSurfaceDeviceCommandV1>;

/** EY-1 (1f) — the most live pages one window's desk keeps alive at once: field-app's live cap reads it, and a `room`
 * message is bounded by it. */
export const LIVE_PAGES_MAX_V1 = 6;

/** Renderer → main messages carried only by the generation-scoped control port. */
export const LiveSurfaceRendererControlMessageV1 = z.discriminatedUnion("type", [
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("attach"),
      requestId: LiveSurfaceRequestIdV1,
      ticket: LiveSurfaceAttachTicketV1,
    })
    .passthrough(),
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("demand"),
      attachmentId: LiveSurfaceAttachmentIdV1,
      demand: LiveSurfaceDemandV1,
    })
    .passthrough(),
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("detach"),
      attachmentId: LiveSurfaceAttachmentIdV1,
    })
    .passthrough(),
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("cpu-frame-ack"),
      attachmentId: LiveSurfaceAttachmentIdV1,
      producerEpoch: LiveSurfaceRevisionV1,
      sequence: LiveSurfaceSequenceV1,
    })
    .passthrough(),
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("input"),
      attachmentId: LiveSurfaceAttachmentIdV1,
      /** The geometry the sender mapped its coordinates against. Stale
       * revisions are dropped by the producer, never re-mapped (LSF §10.2). */
      geometryRevision: LiveSurfaceRevisionV1,
      input: LiveSurfaceInputEventV1,
    })
    .passthrough(),
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("navigate"),
      attachmentId: LiveSurfaceAttachmentIdV1,
      navigation: LiveSurfaceNavigationCommandV1,
    })
    .passthrough(),
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("device"),
      attachmentId: LiveSurfaceAttachmentIdV1,
      command: LiveSurfaceDeviceCommandV1,
    })
    .passthrough(),
  // EY-0 — the person picks a page up or puts it down (EY-L2, "your hand wins"; `draft/tool-plane/browser-use.md`
  // §4.2). One message carries both edges. `held: true` closes an agent's act window at once, and `held: false`
  // redoes the page's journal. At EY-1 main holds it to input's rule: a hold from an attachment without the
  // `pointer` grant fails the generation. Until then main ignores it, and nothing sends one.
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("hold"),
      attachmentId: LiveSurfaceAttachmentIdV1,
      held: z.boolean(),
    })
    .passthrough(),
  // EY-1 (1f) — how many more agent pages this window's desk could make alive without resting a person's. Main keeps
  // each window's last count. Since 2026-11-19, a window that never sent one is UNKNOWN and blocks no make: main
  // refuses a make as desk-full only when every window has said, and every count said is 0. The desk's adopt stays
  // authoritative (`made-declined`).
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("room"),
      agentPages: z.number().int().min(0).max(LIVE_PAGES_MAX_V1),
    })
    .passthrough(),
  // EY-1 (1f) — the desk declines a made pane at its adopt: main disposes it at once and names it in the call's
  // `closed`. `reason` is an enum, so it can grow.
  z
    .object({
      v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
      type: z.literal("made-declined"),
      made: LiveSurfaceIdV1,
      reason: z.enum(["no-room"]),
    })
    .passthrough(),
]);
export type LiveSurfaceRendererControlMessageV1 = z.infer<
  typeof LiveSurfaceRendererControlMessageV1
>;

const hostReady = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    type: z.literal("ready"),
    bootstrap: LiveSurfacePortBootstrapV1,
  })
  .passthrough();
const hostAttached = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    type: z.literal("attached"),
    requestId: LiveSurfaceRequestIdV1,
    attachment: LiveSurfaceAttachmentDescriptorV1,
  })
  .passthrough();
const hostRejected = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    type: z.literal("rejected"),
    requestId: LiveSurfaceRequestIdV1,
    error: LiveSurfaceErrorV1,
  })
  .passthrough();
const hostSummary = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    type: z.literal("summary"),
    attachmentId: LiveSurfaceAttachmentIdV1,
    summary: LiveSurfaceRuntimeSummaryV1,
  })
  .passthrough();
const hostDetached = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    type: z.literal("detached"),
    attachmentId: LiveSurfaceAttachmentIdV1,
  })
  .passthrough();

type HostControlOptions = [
  typeof hostReady,
  typeof hostAttached,
  typeof hostRejected,
  typeof hostSummary,
  typeof hostDetached,
];

/** Main → renderer messages carried only by the generation-scoped control port. */
export const LiveSurfaceHostControlMessageV1: z.ZodDiscriminatedUnion<"type", HostControlOptions> =
  z.discriminatedUnion("type", [hostReady, hostAttached, hostRejected, hostSummary, hostDetached]);
export type LiveSurfaceHostControlMessageV1 = z.infer<typeof LiveSurfaceHostControlMessageV1>;

/** Metadata paired with a process-local transferable frame; no pixel object enters Zod. */
export const LiveSurfaceFrameEnvelopeV1 = z
  .object({
    v: z.literal(LIVE_SURFACE_PROTOCOL_VERSION_V1),
    attachmentId: LiveSurfaceAttachmentIdV1,
    metadata: LiveSurfaceFrameMetadataV1,
  })
  .passthrough()
  .superRefine((envelope, context) => {
    if (envelope.metadata.surfaceId === envelope.attachmentId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["attachmentId"],
        message: "attachment identity must be distinct from surface identity",
      });
    }
  });
export type LiveSurfaceFrameEnvelopeV1 = z.infer<typeof LiveSurfaceFrameEnvelopeV1>;

// ── surface.* product-API shapes (DT-1 — thinking-devtools-pack.md DT-D2/DT-D3) ──
// TS-only like the rest of this file. fieldd owns policy (scopes, audit,
// idempotency); Electron main owns mechanism (producers, tickets). The
// privileged source specification crosses fieldd exactly once on `surface.open`
// and never returns to a caller; enumeration rows are REDACTED to what a
// picker face needs (LSF-16: routing identity, never authority).

export const LiveSurfaceSourceKindV1 = z.enum([
  "browser",
  "sck-window",
  "ios-simulator",
  "ios-simulator-device",
]);
export type LiveSurfaceSourceKindV1 = z.infer<typeof LiveSurfaceSourceKindV1>;

/** Only capture kinds enumerate: browser sources are created, never listed — nor is a bound simulator (PT-S2), which
 * asks by its binding, not by a picker's row. */
export const SurfaceEnumerationKindV1 = z.enum(["sck-window", "ios-simulator"]);
export type SurfaceEnumerationKindV1 = z.infer<typeof SurfaceEnumerationKindV1>;

export const SURFACE_LIMITS = {
  MAX_ENUMERATED_SOURCES: 256,
  IDEMPOTENCY_KEY_CHARS: 64,
  /** PT-S2: the attach's device rows — main lists the booted ones first, so a bound that bites drops only devices at
   * rest. */
  MAX_SIMULATOR_DEVICES: 256,
  /** PT-S2: the attach's installed runtimes — main lists the newest first, so a bound that bites drops only the oldest. */
  MAX_SIMULATOR_RUNTIMES: 64,
} as const;

/** One redacted picker row. `sourceRef` is the producer boundary's opaque
 * stable reference; window-server ids, raw UDID paths, and native handles
 * never appear here. */
export const SurfaceSourceDescriptorV1 = z
  .object({
    kind: SurfaceEnumerationKindV1,
    sourceRef: LiveSurfaceBoundedTextV1,
    title: LiveSurfaceBoundedTextV1.optional(),
    appName: LiveSurfaceBoundedTextV1.optional(),
  })
  .passthrough();
export type SurfaceSourceDescriptorV1 = z.infer<typeof SurfaceSourceDescriptorV1>;

export const SurfaceSourcesParamsV1 = z.object({ kind: SurfaceEnumerationKindV1 }).passthrough();
export type SurfaceSourcesParamsV1 = z.infer<typeof SurfaceSourcesParamsV1>;

export const SurfaceSourcesResultV1 = z
  .object({
    sources: z.array(SurfaceSourceDescriptorV1).max(SURFACE_LIMITS.MAX_ENUMERATED_SOURCES),
  })
  .passthrough();
export type SurfaceSourcesResultV1 = z.infer<typeof SurfaceSourcesResultV1>;

/**
 * PT-S2 (R11) — ONE SIMULATOR DEVICE ON THIS MAC, as the attach reads it: its type, its runtime, its name and whether it
 * is booted — the ids a phone's binding is made of, and never a UDID (refused): a phone binds by `{ deviceType, runtime }`
 * and each Mac attaches its OWN simulator of the type. REDACTED like a picker row: no path, no state beyond booted, no
 * window. The attach picks from these — the booted device of the phone's own model, else the first booted iPhone, else
 * the phone's own model on the newest installed runtime.
 */
export const LiveSurfaceSimulatorDeviceRowV1 = z
  .object({
    deviceType: CoreSimulatorDeviceTypeIdV1,
    runtime: CoreSimulatorRuntimeIdV1,
    name: LiveSurfaceSimulatorNameV1,
    booted: z.boolean(),
    udid: LiveSurfaceNoUdidV1,
  })
  .passthrough();
export type LiveSurfaceSimulatorDeviceRowV1 = z.infer<typeof LiveSurfaceSimulatorDeviceRowV1>;

/** Installed iOS runtimes and the iPhone models Xcode can actually create on each one. */
export const LiveSurfaceSimulatorRuntimeOptionV1 = z.object({
  runtime: CoreSimulatorRuntimeIdV1.regex(/\.SimRuntime\.iOS-\d+(?:-\d+)*$/u),
  models: z
    .array(
      z.object({
        deviceType: CoreSimulatorDeviceTypeIdV1.regex(/\.SimDeviceType\.iPhone-/u),
        name: LiveSurfaceSimulatorNameV1,
      }),
    )
    .min(1)
    .max(SURFACE_LIMITS.MAX_SIMULATOR_DEVICES),
});
export type LiveSurfaceSimulatorRuntimeOptionV1 = z.infer<
  typeof LiveSurfaceSimulatorRuntimeOptionV1
>;

export const SimulatorConfiguration = z
  .object({
    deviceType: LiveSurfaceSimulatorRuntimeOptionV1.shape.models.element.shape.deviceType,
    runtime: LiveSurfaceSimulatorRuntimeOptionV1.shape.runtime,
  })
  .strict();
export type SimulatorConfiguration = z.infer<typeof SimulatorConfiguration>;

/** Setup actions open fixed native destinations on this Mac. */
export const SimulatorSetupTarget = z.enum(["app-store", "xcode"]);
export type SimulatorSetupTarget = z.infer<typeof SimulatorSetupTarget>;
export const SimulatorSetupStatus = z.discriminatedUnion("stage", [
  z.object({
    stage: z.literal("ready"),
    xcodeVersion: z.string().max(64).optional(),
    configurations: z
      .array(LiveSurfaceSimulatorRuntimeOptionV1)
      .min(1)
      .max(SURFACE_LIMITS.MAX_SIMULATOR_RUNTIMES),
  }),
  z.object({
    stage: z.enum([
      "install-xcode",
      "select-xcode",
      "accept-license",
      "finish-xcode",
      "install-runtime",
      "unsupported",
      "unavailable",
    ]),
    xcodeVersion: z.string().max(64).optional(),
  }),
]);
export type SimulatorSetupStatus = z.infer<typeof SimulatorSetupStatus>;

/** PT-S2 (R11): the attach's device list asks nothing — what this Mac holds is main's to say (`surface.simulator`, item
 * 569: a device list is the device-bound kind's catalogue). */
export const SurfaceSimulatorDevicesParamsV1 = z.object({}).passthrough();
export type SurfaceSimulatorDevicesParamsV1 = z.infer<typeof SurfaceSimulatorDevicesParamsV1>;

/** PT-S2 (R11): this Mac's simulator devices, the booted first. Empty: no Simulator here, or none of its devices. With
 * them the RUNTIMES installed here, the newest first — ids only, never a UDID — what the attach's third pick binds to
 * (the model on the newest installed iOS, whether or not a device runs it yet). Absent: unsaid — the attach falls back
 * to the newest runtime a device row is on. */
export const SurfaceSimulatorDevicesResultV1 = z
  .object({
    devices: z.array(LiveSurfaceSimulatorDeviceRowV1).max(SURFACE_LIMITS.MAX_SIMULATOR_DEVICES),
    configurations: z
      .array(LiveSurfaceSimulatorRuntimeOptionV1)
      .max(SURFACE_LIMITS.MAX_SIMULATOR_RUNTIMES)
      .optional(),
    runtimes: z
      .array(CoreSimulatorRuntimeIdV1)
      .max(SURFACE_LIMITS.MAX_SIMULATOR_RUNTIMES)
      .optional(),
  })
  .passthrough();
export type SurfaceSimulatorDevicesResultV1 = z.infer<typeof SurfaceSimulatorDevicesResultV1>;

/** Item 568's C (2026-11-20) — the one rule by which a simulated device is VibeField's: the name VibeField gives a
 * pane's own device when it creates it, `VibeField <T> [<tag>]`, where <T> is the first MADE_SIMULATOR_TYPE_CHARS
 * characters of the name of that device's OWN type as simctl names it, and <tag> is 16 lowercase hex. The name is the
 * record of creation: no other record says who made a device, and a device of another name, or of this shape but
 * another type, is never VibeField's. The rule is Mac-wide, as simulators are: a device any VibeField made is
 * VibeField's, so the app's own remove also takes, at rest, the devices a `pnpm dev` run or a smoke's profile made.
 * A device the older attach made, for a binding without a pane's own instance, carries a plain name (`iPhone 17 Pro`,
 * `iPhone 17 Pro (2)`): the rule never takes it, as it may be the person's own. */
export const MADE_SIMULATOR_TYPE_CHARS = 88;
export const MADE_SIMULATOR_NAME = /^VibeField (.+) \[([a-f0-9]{16})\]$/u;

/** The name VibeField gives a pane's own device of a type (simctl's name of it) and a tag (16 lowercase hex). */
export function madeSimulatorName(typeName: string, tag: string): string {
  return `VibeField ${typeName.slice(0, MADE_SIMULATOR_TYPE_CHARS)} [${tag}]`;
}

/** Whether a device of this name is VibeField's, given simctl's name of the device's own type. */
export function isMadeSimulator(name: string, typeName: string): boolean {
  const match = MADE_SIMULATOR_NAME.exec(name);
  return match !== null && match[1] === typeName.slice(0, MADE_SIMULATOR_TYPE_CHARS);
}

/** A count of VibeField's simulated devices, and their size on disk in bytes (null: main could not read it). */
const SimulatorsMadeCount = z.number().int().min(0).max(4096);
const SimulatorsMadeBytes = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();

/** Item 568's C (2026-11-20) — main → renderer: Settings' "Remove VibeField's simulators" row, its read
 * (`IPC_CHANNELS.simulatorsMadeRead`; the request carries nothing). Counts only: no UDID, name or path crosses.
 *  - ready: `devices`, VibeField's on this Mac (MADE_SIMULATOR_NAME's rule); `bytes`, their size on disk, null when
 *    main could not read it within its bound; `inUse`, those a pane on the desk holds now; `elsewhere`, those running
 *    that this shell did not boot (another VibeField, or Simulator.app), which a remove keeps.
 *  - unavailable: main cannot look (no simctl on this Mac). A row says it cannot look, never "none".
 * `readSimulatorsMadeStatus` reads a state this build has not heard, or an answer it cannot read, as unavailable. */
export const SimulatorsMadeStatus = z.discriminatedUnion("state", [
  z
    .object({
      state: z.literal("ready"),
      devices: SimulatorsMadeCount,
      bytes: SimulatorsMadeBytes,
      inUse: SimulatorsMadeCount,
      elsewhere: SimulatorsMadeCount,
    })
    .passthrough(),
  z.object({ state: z.literal("unavailable") }).passthrough(),
]);
export type SimulatorsMadeStatus = z.infer<typeof SimulatorsMadeStatus>;

/** Item 568's C (2026-11-20) — main → renderer: what the row's remove did (`IPC_CHANNELS.simulatorsMadeRemove`; the
 * request carries nothing: which devices are VibeField's is main's to say). Partial and honest: main removes what it
 * may and says what it kept. Counts only.
 *  - ready: `removed`, VibeField's devices deleted, each shut down first when this shell had booted it and no pane held
 *    it; `freedBytes`, their size, null when main could not read it; `kept.inUse`, held by a pane on the desk, never
 *    shut down under the person's hand; `kept.elsewhere`, running and not booted by this shell, never shut down;
 *    `failed`, simctl refused to delete it, and it stays.
 *  - unavailable: main could not look, and removed nothing.
 * `readSimulatorsMadeRemoveResult` reads an answer this build cannot read as unavailable: the row reads its status
 * again either way. */
export const SimulatorsMadeRemoveResult = z.discriminatedUnion("state", [
  z
    .object({
      state: z.literal("ready"),
      removed: SimulatorsMadeCount,
      freedBytes: SimulatorsMadeBytes,
      kept: z.object({ inUse: SimulatorsMadeCount, elsewhere: SimulatorsMadeCount }).passthrough(),
      failed: SimulatorsMadeCount,
    })
    .passthrough(),
  z.object({ state: z.literal("unavailable") }).passthrough(),
]);
export type SimulatorsMadeRemoveResult = z.infer<typeof SimulatorsMadeRemoveResult>;

/** The row's read of `simulatorsMadeRead`'s answer: unavailable for anything it cannot read. */
export function readSimulatorsMadeStatus(raw: unknown): SimulatorsMadeStatus {
  const read = SimulatorsMadeStatus.safeParse(raw);
  return read.success ? read.data : { state: "unavailable" };
}

/** The row's read of `simulatorsMadeRemove`'s answer: unavailable for anything it cannot read. */
export function readSimulatorsMadeRemoveResult(raw: unknown): SimulatorsMadeRemoveResult {
  const read = SimulatorsMadeRemoveResult.safeParse(raw);
  return read.success ? read.data : { state: "unavailable" };
}

/** DT-1c — caller-scoped continuity key (typically the widget's durable entity
 * key). Custody in Electron main dedupes mints on {participant, kind, reuseKey},
 * so a renderer reload re-binds the SAME still-running runtime (the reason
 * main-side custody exists) instead of leaking one per reload. Optional: a
 * mint without it is fresh each time and swept when its document dies. */
export const SurfaceReuseKeyV1 = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/u);
export type SurfaceReuseKeyV1 = z.infer<typeof SurfaceReuseKeyV1>;

export const SurfaceOpenParamsV1 = z
  .object({
    source: LiveSurfaceSourceSpecV1,
    reuseKey: SurfaceReuseKeyV1.optional(),
    idempotencyKey: z.string().min(1).max(SURFACE_LIMITS.IDEMPOTENCY_KEY_CHARS).optional(),
    /** EY-1 (1f) — the made pane this open adopts (`shell.surfaces.mint`'s `made`). fieldd forwards it only for a pane
     * its pages room placed. */
    made: LiveSurfaceIdV1.optional(),
  })
  .passthrough();
export type SurfaceOpenParamsV1 = z.infer<typeof SurfaceOpenParamsV1>;

/** The ticket is one-use and bound main-side to the calling window + renderer
 * generation; the surfaceId is runtime identity for `surface.close`, never a
 * durable key (LSF §5). */
export const SurfaceOpenResultV1 = z
  .object({ surfaceId: LiveSurfaceIdV1, ticket: LiveSurfaceAttachTicketV1 })
  .passthrough();
export type SurfaceOpenResultV1 = z.infer<typeof SurfaceOpenResultV1>;

export const SurfaceCloseParamsV1 = z.object({ surfaceId: LiveSurfaceIdV1 }).passthrough();
export type SurfaceCloseParamsV1 = z.infer<typeof SurfaceCloseParamsV1>;

export const SurfaceCloseResultV1 = z.object({ closed: z.boolean() }).passthrough();
export type SurfaceCloseResultV1 = z.infer<typeof SurfaceCloseResultV1>;
