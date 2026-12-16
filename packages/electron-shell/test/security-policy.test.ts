import { createHash } from "node:crypto";
import { PORTS } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import type { ShellMode } from "../src/main/modes";
import {
  buildCsp,
  decideNavigation,
  decidePermission,
  decideWindowOpen,
  importMapHashesFromHtml,
} from "../src/main/security-policy";

// The PURE security policy (ESR §5.2.3–5.2.4).
//
// These rows read the POLICY, not its spelling: `connectSrc` parses the
// directive and `admitsLoopbackWs` answers the only question that matters —
// would the renderer's real socket be allowed? The two rows this replaced
// asserted the spelling ("enumerates EXACTLY the two registry loopback ports"
// and "never widens connect-src to the loopback wildcard") and so PINNED THE
// DEFECT: they were green for four days while production refused every socket
// the pair actually bound (see buildCsp's own note; UA-D12 made ports
// ephemeral and nothing here noticed). A test that spells out the answer
// cannot catch the answer going stale.

const SMOKE_LIKE: readonly ShellMode[] = [
  "smoke",
  "smoke-canvas",
  "smoke-godview",
  "live-surfaces-lab",
  "terminal-door-probe",
  "spike-loro",
];
const NON_DEV: readonly ShellMode[] = ["production", ...SMOKE_LIKE];

/** The connect-src sources, in order, exactly as written. */
function connectSrc(csp: string): string[] {
  const directive = csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith("connect-src "));
  return directive === undefined ? [] : directive.split(/\s+/).slice(1);
}

/** Would this policy admit the renderer's loopback WebSocket on `port`? A
 * source admits it by naming the port exactly or by wildcarding the port. */
function admitsLoopbackWs(csp: string, port: number): boolean {
  return connectSrc(csp).some((s) => s === `ws://127.0.0.1:${port}` || s === "ws://127.0.0.1:*");
}

describe("buildCsp", () => {
  it("returns null in dev so Vite's HMR inline preamble is permitted", () => {
    expect(buildCsp("dev")).toBeNull();
  });

  describe("production", () => {
    const csp = buildCsp("production");

    it("is a concrete policy string, not null", () => {
      expect(typeof csp).toBe("string");
    });

    it("admits the EPHEMERAL port the pair actually binds (UA-D12)", () => {
      // The regression pin. `main/fieldd.ts` passes controlPort/dataPort 0, so
      // the real port is OS-assigned and cannot be known when this policy is
      // built — the window loads before the daemon is ready by design. Sampling
      // the ephemeral range is the assertion whose absence cost a launch.
      // TP-S3e ratified the same wildcard from the other direction (TP-D1):
      // the cells' ephemeral loopback doors are admitted unconditionally, the
      // bridge and its rollback flag are gone.
      for (const port of [49152, 51234, 60999]) {
        expect(admitsLoopbackWs(csp as string, port)).toBe(true);
      }
    });

    it("still admits the legacy registry ports, which it no longer names", () => {
      // Wall R7 (no port literals) is satisfied by naming NO port at all; the
      // registry values must keep working for a pair pinned back to them.
      expect(admitsLoopbackWs(csp as string, PORTS.FIELDD_WS_CONTROL)).toBe(true);
      expect(admitsLoopbackWs(csp as string, PORTS.FIELDD_WS_DATA)).toBe(true);
    });

    it("opens only LOOPBACK connect sources — no fan-out", () => {
      // The surviving half of the row this replaced: the aperture widened by a
      // port, never by a host. Nothing off-device may be dialled. AR-8c adds
      // the second loopback source, the History room's direct plane: rosettad's
      // listener over HTTP, beside the WebSockets (its live stream among them).
      expect(connectSrc(csp as string)).toEqual(["ws://127.0.0.1:*", "http://127.0.0.1:*"]);
      // and nothing else widened: production keeps workers on 'self' (no
      // worker-src directive at all — TP-S3a's blob: allowance is smoke-only)
      expect(csp).not.toContain("worker-src");
    });

    it("admits wasm compilation only and keeps plain unsafe-eval banned", () => {
      expect(csp).toContain("'wasm-unsafe-eval'");
      // Careful substring wall: 'wasm-unsafe-eval' DOES contain "unsafe-eval",
      // but the bare token "'unsafe-eval'" (with its own leading quote) must be
      // absent. Asserting the quoted form is what distinguishes the two.
      expect(csp).not.toContain("'unsafe-eval'");
    });
  });

  describe.each(SMOKE_LIKE)("%s (smoke-like)", (mode) => {
    const csp = buildCsp(mode);

    it("keeps the loopback wildcard for ephemeral test ports", () => {
      expect(csp).toContain("ws://127.0.0.1:*");
    });

    it("admits blob: workers — the door probe dials from a worker built in place (TP-S3a)", () => {
      expect(csp).toContain("worker-src 'self' blob:;");
    });

    it("still admits wasm compilation only, never plain unsafe-eval", () => {
      expect(csp).toContain("'wasm-unsafe-eval'");
      expect(csp).not.toContain("'unsafe-eval'");
    });
  });

  it.each(NON_DEV)("%s admits only image loading from custom-port MagicDNS hosts", (mode) => {
    const csp = buildCsp(mode) as string;
    // SNAP-3: the still scheme is the one other image source — a retained
    // screenshot, served by main from its own list.
    // AR-8c: blob: — the History room's images, read with a grant into object
    // URLs this document makes (an <img src> carries no credential).
    // MK-S2 (2026-12-16): and the plugin scheme — a pack's picture, which Plugins shows as an <img>.
    expect(csp).toContain(
      "img-src 'self' data: blob: https://*.ts.net:* vibefield-still: vibefield-plugin:;",
    );
    expect(csp).not.toContain("frame-src");
    expect(csp).not.toContain("connect-src https://");
  });

  it.each(NON_DEV)(
    "%s admits blob: images — the explorer's own stills — and blob: videos, and blob: nowhere else (DK-4, HR-V5)",
    (mode) => {
      const directives = (buildCsp(mode) as string).split(";").map((d) => d.trim());
      const img = directives.find((d) => d.startsWith("img-src "));
      expect(img?.split(" ")).toContain("blob:");
      for (const directive of directives) {
        if (directive.startsWith("img-src ")) continue;
        // HR-V5 (2026-11-28, S19.5), changed in the open: `media-src` gains blob: too — a video the
        // History room read whole with a grant plays from an object URL this document made, as its
        // images do. Its own row is below.
        if (directive.startsWith("media-src ")) continue;
        // smoke-like modes keep their blob: WORKERS (TP-S3a, above); nothing else gains blob:
        if (mode !== "production" && directive.startsWith("worker-src ")) continue;
        expect(directive.split(" "), directive).not.toContain("blob:");
      }
    },
  );

  it.each(NON_DEV)(
    "%s admits the plugin scheme where plugin bytes land — modules, their stylesheets, a pack's picture — and nowhere else (MK-S2)",
    (mode) => {
      const directives = (buildCsp(mode) as string).split(";").map((d) => d.trim());
      const admitting = directives
        .filter((d) => d.split(" ").includes("vibefield-plugin:"))
        .map((d) => d.split(" ")[0]);
      expect(admitting).toEqual(["script-src", "style-src", "img-src"]);
    },
  );

  it.each(NON_DEV)(
    "%s plays a video from the app, from its own object URLs and from a loopback listener on any port, and from nothing else (HR-V5)",
    (mode) => {
      const directives = (buildCsp(mode) as string).split(";").map((d) => d.trim());
      const media = directives.filter((d) => d.startsWith("media-src "));
      // HR-V5 (2026-11-28, S19.5): one directive, exactly these sources. The port is open for the reason
      // connect-src's is (the service binds a new port at every start; the policy is fixed before the
      // first window). No host off the device, no tailnet, no plain https.
      expect(media).toEqual(["media-src 'self' blob: http://127.0.0.1:*"]);
    },
  );

  it.each(NON_DEV)(
    "%s keeps every directive it had before media-src, unchanged (HR-V5)",
    (mode) => {
      // The one directive HR-V5 adds is media-src: the policy with it taken out is the policy before.
      const before =
        `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' vibefield-plugin:; ` +
        `style-src 'self' 'unsafe-inline' vibefield-plugin:; ` +
        `img-src 'self' data: blob: https://*.ts.net:* vibefield-still: vibefield-plugin:; ` +
        `${mode === "production" ? "" : "worker-src 'self' blob:; "}` +
        `connect-src ws://127.0.0.1:* http://127.0.0.1:*; base-uri 'none'; object-src 'none'`;
      const without = (buildCsp(mode) as string)
        .split("; ")
        .filter((d) => !d.startsWith("media-src "))
        .join("; ");
      expect(without).toBe(before);
    },
  );

  describe("import-map hashes (P8b-3, §11.6)", () => {
    it("appends each hash to script-src ONLY — style-src never gains it", () => {
      const csp = buildCsp("production", ["sha256-abc123"]) as string;
      const [scriptSrc] = csp.split(";").filter((d) => d.trim().startsWith("script-src"));
      const [styleSrc] = csp.split(";").filter((d) => d.trim().startsWith("style-src"));
      expect(scriptSrc).toContain("'sha256-abc123'");
      expect(styleSrc).not.toContain("sha256-abc123");
    });

    it("an empty hash list leaves the policy byte-identical (dev html has no map)", () => {
      expect(buildCsp("production", [])).toBe(buildCsp("production"));
    });
  });
});

describe("importMapHashesFromHtml", () => {
  const map = `{"imports":{"react":"vibefield-app://shell/assets/singleton-react.js"}}`;
  const html = `<!doctype html><head><script type="importmap">${map}</script></head>`;

  it("hashes the EXACT inner bytes the way Chromium hashes an inline script", () => {
    const expected = `sha256-${createHash("sha256").update(map, "utf8").digest("base64")}`;
    expect(importMapHashesFromHtml(html)).toEqual([expected]);
  });

  it("moves with the content — one changed byte is a different token (pairing control)", () => {
    const [a] = importMapHashesFromHtml(html);
    const [b] = importMapHashesFromHtml(html.replace("react", "reacd"));
    expect(a).not.toBe(b);
    expect(b).toMatch(/^sha256-/);
  });

  it("is not a general inline-script amnesty — ordinary inline scripts yield nothing", () => {
    expect(importMapHashesFromHtml(`<script>alert(1)</script>`)).toEqual([]);
    expect(importMapHashesFromHtml(`<script type="module">import "x";</script>`)).toEqual([]);
  });

  it("returns one token per map, in document order", () => {
    const two = `<script type="importmap">{"imports":{}}</script><script type="importmap">${map}</script>`;
    expect(importMapHashesFromHtml(two)).toHaveLength(2);
  });
});

describe("decideNavigation", () => {
  describe.each(NON_DEV)("%s denies by default", (mode) => {
    it("denies same-origin navigation (the field never navigates)", () => {
      expect(decideNavigation(mode, "http://localhost:5173/a", "http://localhost:5173/b")).toBe(
        false,
      );
    });

    it("denies cross-origin navigation", () => {
      expect(decideNavigation(mode, "http://localhost:5173/a", "https://evil.example/x")).toBe(
        false,
      );
    });
  });

  describe("dev", () => {
    it("allows same-origin navigation (Vite full reload)", () => {
      expect(decideNavigation("dev", "http://localhost:5173/a", "http://localhost:5173/b")).toBe(
        true,
      );
    });

    it("denies a different origin", () => {
      expect(decideNavigation("dev", "http://localhost:5173/a", "http://evil.example/b")).toBe(
        false,
      );
    });

    it("denies a malformed target url", () => {
      expect(decideNavigation("dev", "http://localhost:5173/a", ":::not a url")).toBe(false);
    });
  });
});

describe("decideWindowOpen", () => {
  it("routes an https url out through openExternal (the interim shell.openExternal)", () => {
    const url = "https://login.tailscale.com/a/0123456789abcdef";
    expect(decideWindowOpen(url)).toEqual({ action: "deny", openExternal: url });
  });

  // Everything that is not https just dies: a plain deny with NO openExternal key.
  const plainDeny: readonly string[] = [
    "http://example.com/",
    "file:///etc/passwd",
    "mailto:someone@example.com",
    "javascript:alert(1)",
    "not a url at all",
    "",
  ];

  describe.each(plainDeny)("denies %j with no openExternal", (url) => {
    it("returns a bare deny decision", () => {
      const decision = decideWindowOpen(url);
      expect(decision).toStrictEqual({ action: "deny" });
      expect("openExternal" in decision).toBe(false);
    });
  });
});

describe("decidePermission", () => {
  // Electron's permission vocabulary as of the pinned major, enumerated rather
  // than sampled: ESP §7.4 denies the shell session everything, so a Chromium
  // upgrade that ADDS a permission must show up here as a deliberate row —
  // never as an untested string that quietly takes the default path.
  const CHROMIUM_PERMISSIONS: readonly string[] = [
    "media", // camera + microphone
    "display-capture",
    "geolocation",
    "notifications",
    "midi",
    "midiSysex",
    "hid",
    "serial",
    "usb",
    "bluetooth",
    "fileSystem",
    "pointerLock",
    "keyboardLock",
    "fullscreen",
    "openExternal",
    "clipboard-read",
    "clipboard-sanitized-write",
    "storage-access",
    "top-level-storage-access",
    "idle-detection",
    "speaker-selection",
    "window-management",
    "unknown",
  ];

  describe.each(CHROMIUM_PERMISSIONS)("denies %s", (permission) => {
    it("returns false — the shell session grants no Chromium permission", () => {
      expect(decidePermission(permission)).toBe(false);
    });
  });

  it("denies a permission string Chromium has not shipped yet", () => {
    // The allowlist is a Set membership test, so an unknown future permission
    // fails closed by construction rather than by an updated match arm.
    expect(decidePermission("some-future-capability")).toBe(false);
  });

  it("denies the empty permission", () => {
    expect(decidePermission("")).toBe(false);
  });
});
