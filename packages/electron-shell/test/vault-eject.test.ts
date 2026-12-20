import { SupervisorError } from "@vibefield/fieldd-supervisor";
import { describe, expect, it, vi } from "vitest";
import type { DriveSystem, MountedVolume } from "../src/main/drives";
import { FielddHandleCoordinator } from "../src/main/fieldd-handle-coordinator";
import {
  driveName,
  type EjectPair,
  ejectPair,
  ejectWords,
  VaultEject,
  type VaultEjectPort,
  vaultVolume,
} from "../src/main/vault-eject";
import { VaultRefusal } from "../src/main/vault-maintenance";

// 2026-12-19 — Eject of the vault's drive over fakes: the drives (the listing, the hook's held set, the eject request), each
// person's pair (its census and the house's pause) and the window. No volume is touched.

const SSD = `macos:${"a".repeat(32)}`;
const SSD_TWO = `macos:${"c".repeat(32)}`;
const OTHER = `macos:${"b".repeat(32)}`;
const STARTUP = `macos:${"d".repeat(32)}`;

const mounted = (
  volume: string,
  name: string | null,
  device: string | null,
  ejectable = true,
): MountedVolume => ({ volume, name, device, ejectable });

interface PairSpec {
  readonly userId: string;
  readonly name: string;
  readonly attached?: boolean;
  readonly volume: string | null;
  readonly up?: boolean;
  readonly activity?: "idle" | "running" | "unknown";
  /** How many reads of the volume fail before one answers. */
  readonly failReads?: number;
  /** Its resume is answered with this refusal, as when its VibeField does not start again. */
  readonly closes?: "vault-busy" | "vault-offline" | "child-exit";
  readonly pause?: () => Promise<void>;
}

function rig(options: {
  pairs: PairSpec[];
  volumes?: MountedVolume[];
  ejects?: boolean;
  confirm?: boolean;
  save?: () => Promise<"saved" | "none">;
  /** What is mounted once the question has been answered. */
  afterAsk?: MountedVolume[];
}) {
  const log: string[] = [];
  const held: string[][] = [];
  let heard: ((volume: string) => void) | null = null;
  let gone = false;
  const volumes = options.volumes ?? [
    mounted(STARTUP, "Macintosh HD", "disk3", false),
    mounted(SSD, "Studio SSD", "disk5"),
    mounted(OTHER, "Archive", "disk7"),
  ];
  const drives = {
    volumes: vi.fn(() => volumes),
    watch: vi.fn((listener: (volume: string) => void) => {
      heard = listener;
      return true;
    }),
    hold: vi.fn((list: readonly string[]) => {
      held.push([...list].sort());
    }),
    unwatch: vi.fn(() => {
      heard = null;
      held.push([]);
    }),
    eject: vi.fn(async (drive: MountedVolume) => {
      log.push(`eject ${drive.name} holding ${JSON.stringify(held.at(-1))}`);
      gone = options.ejects ?? true;
      return gone;
    }),
  } satisfies DriveSystem;
  const reads = new Map<string, number>();
  const pairs = options.pairs.map((spec) => {
    let up = spec.up ?? true;
    const scope = {
      pause: vi.fn(async () => {
        log.push(`pause ${spec.userId}`);
        await spec.pause?.();
        up = false;
      }),
      // As the house's resume does: its hold goes, then the person's ask is refused while the drive is gone, and the
      // coordinator is left on the absent drive's state.
      resume: vi.fn(async () => {
        log.push(`resume ${spec.userId}`);
        if (spec.closes !== undefined) throw new SupervisorError(spec.closes, "It did not start");
        if (gone) throw new SupervisorError("vault-offline", "Storage is paused");
        up = true;
        return true;
      }),
    };
    const pair: EjectPair = {
      userId: spec.userId,
      name: spec.name,
      attached: spec.attached ?? false,
      get boot() {
        return up ? `boot-${spec.userId}` : null;
      },
      volume: async () => {
        const read = (reads.get(spec.userId) ?? 0) + 1;
        reads.set(spec.userId, read);
        if (read <= (spec.failReads ?? 0)) throw new Error("Vault operation failed [verification]");
        return spec.volume;
      },
      activity: async () => spec.activity ?? "idle",
      scope: () => scope,
    };
    return { pair, scope };
  });
  const dialogs = {
    confirm: vi.fn(async (message: string, _detail: string, _button: string) => {
      log.push(`ask ${message}`);
      if (options.afterAsk !== undefined) volumes.splice(0, volumes.length, ...options.afterAsk);
      return options.confirm ?? true;
    }),
    notice: vi.fn(async (message: string, _detail: string) => {
      log.push(`say ${message}`);
    }),
  };
  const state = { blocked: false, deleting: false, quitting: false, now: 1_000_000 };
  const later = vi.fn<(ms: number, run: () => void) => void>();
  const track = vi.fn((work: Promise<unknown>) => work);
  const port = {
    drives,
    pairs: () => pairs.map((each) => each.pair),
    blocked: () => state.blocked,
    deleting: () => state.deleting,
    quitting: () => state.quitting,
    track: track as VaultEjectPort["track"],
    dialogs: () => dialogs,
    saveBoard: vi.fn(
      options.save ??
        (async () => {
          log.push("save");
          return "saved" as const;
        }),
    ),
    reloadWindow: vi.fn(() => {
      log.push("reload");
    }),
    showDrive: vi.fn<(name: string | null) => void>(),
    log: vi.fn(),
    now: () => state.now,
    later,
  } satisfies VaultEjectPort;
  const eject = new VaultEject(port);
  return {
    eject,
    port,
    track,
    drives,
    dialogs,
    pairs,
    log,
    state,
    reads,
    later,
    held: () => held.at(-1),
    hear: (volume: string) => heard?.(volume),
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Eject of the vault's drive", () => {
  it("asks once, saves the open board, pauses, lets the vault go, ejects, and the window boots onto the away screen", async () => {
    const r = rig({ pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }] });
    await r.eject.refresh();
    expect(r.held()).toEqual([SSD]);
    expect(r.port.showDrive).toHaveBeenLastCalledWith("Studio SSD");

    await expect(r.eject.eject()).resolves.toBe("ejected");
    // the hook let the vault go before the system was asked, and the pair's pause ended on the absent drive
    expect(r.log).toEqual([
      "ask Eject Studio SSD?",
      "save",
      "pause u1",
      "eject Studio SSD holding []",
      "resume u1",
      "reload",
    ]);
    expect(r.dialogs.confirm).toHaveBeenCalledWith(
      "Eject Studio SSD?",
      "Your open board is saved, then your boards, sparks, apps, links and History pause, so nothing is left half-written. Connect it again to carry on.",
      "Pause and eject",
    );
    expect(r.dialogs.notice).not.toHaveBeenCalled();
    expect(r.held()).toEqual([]);
    expect(r.port.showDrive).toHaveBeenLastCalledWith(null);
    expect(r.eject.busy).toBe(false);
    expect(r.track).toHaveBeenCalledOnce();
  });

  it("a pause that ends refused on the absent drive is the hand-over to the away screen, never a failure", async () => {
    const r = rig({
      pairs: [
        { userId: "u1", name: "Ana", attached: true, volume: SSD },
        { userId: "u2", name: "Lee", volume: SSD },
      ],
    });
    await r.eject.refresh();
    await expect(r.eject.eject()).resolves.toBe("ejected");
    for (const each of r.pairs) {
      expect(each.scope.resume).toHaveBeenCalledOnce();
      await expect(each.scope.resume.mock.results[0]?.value).rejects.toBeInstanceOf(
        SupervisorError,
      );
    }
    expect(r.log.slice(-3)).toEqual(["resume u1", "resume u2", "reload"]);
    expect(r.dialogs.notice).not.toHaveBeenCalled();
    expect(r.port.log.mock.calls).toEqual([
      ["desktop.vault.eject", "Eject of a vault's drive ended", { outcome: "ejected", people: 2 }],
    ]);
    // and the hook is back at rest: nothing of the drive is held, nothing is let go
    expect(r.held()).toEqual([]);
    expect(r.eject.busy).toBe(false);
  });

  it("changes nothing when the person cancels", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }],
      confirm: false,
    });
    await expect(r.eject.eject()).resolves.toBe("cancelled");
    expect(r.log).toEqual(["ask Eject Studio SSD?"]);
    expect(r.port.saveBoard).not.toHaveBeenCalled();
    expect(r.drives.eject).not.toHaveBeenCalled();
    expect(r.held()).toEqual([SSD]);
  });

  it("says what still runs before it asks or saves anything, and keeps the drive", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD, activity: "running" }],
    });
    await expect(r.eject.eject()).resolves.toBe("refused");
    expect(r.log).toEqual(["say Studio SSD wasn’t ejected"]);
    expect(r.dialogs.notice).toHaveBeenCalledWith(
      "Studio SSD wasn’t ejected",
      ejectWords.running(null),
    );
    expect(r.pairs[0]?.scope.pause).not.toHaveBeenCalled();
    expect(r.held()).toEqual([SSD]);
  });

  it("never reads an unread census as nothing running", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD, activity: "unknown" }],
    });
    await expect(r.eject.eject()).resolves.toBe("refused");
    expect(r.dialogs.notice).toHaveBeenCalledWith("Studio SSD wasn’t ejected", ejectWords.unknown);
    expect(r.dialogs.confirm).not.toHaveBeenCalled();
  });

  it("when the house's pause refuses, VibeField is back as it was and the window boots onto its board", async () => {
    const r = rig({
      pairs: [
        {
          userId: "u1",
          name: "Ana",
          attached: true,
          volume: SSD,
          pause: async () => {
            throw new VaultRefusal("sessions");
          },
        },
      ],
    });
    await expect(r.eject.eject()).resolves.toBe("refused");
    expect(r.log).toEqual([
      "ask Eject Studio SSD?",
      "save",
      "pause u1",
      "resume u1",
      "reload",
      "say Studio SSD wasn’t ejected",
    ]);
    expect(r.dialogs.notice).toHaveBeenCalledWith(
      "Studio SSD wasn’t ejected",
      ejectWords.running(null),
    );
    expect(r.drives.eject).not.toHaveBeenCalled();
    expect(r.held()).toEqual([SSD]);
  });

  it("a pause that can't confirm a clean stop keeps the drive in its own words", async () => {
    const r = rig({
      pairs: [
        {
          userId: "u1",
          name: "Ana",
          attached: true,
          volume: SSD,
          pause: async () => {
            throw new VaultRefusal("pause");
          },
        },
      ],
    });
    await expect(r.eject.eject()).resolves.toBe("refused");
    expect(r.dialogs.notice).toHaveBeenCalledWith("Studio SSD wasn’t ejected", ejectWords.unpaused);
  });

  it("when the system won't let the drive go, VibeField opens again and the hook holds the drive again", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }],
      ejects: false,
    });
    await expect(r.eject.eject()).resolves.toBe("failed");
    expect(r.log).toEqual([
      "ask Eject Studio SSD?",
      "save",
      "pause u1",
      "eject Studio SSD holding []",
      "resume u1",
      "reload",
      "say Studio SSD couldn’t be ejected",
    ]);
    expect(r.dialogs.notice).toHaveBeenCalledWith(
      "Studio SSD couldn’t be ejected",
      "The system didn’t let it go: another app may be using it. VibeField is open again.",
    );
    expect(r.held()).toEqual([SSD]);
  });

  it.each([
    ["vault-busy", "your vault is still marked as in use"],
    ["vault-offline", "your vault’s drive can’t be reached"],
    ["child-exit", "it couldn’t start"],
  ] as const)(
    "after a pause that went no further, says what the resume answered (%s), never that VibeField is open again",
    async (kind, why) => {
      const r = rig({
        pairs: [
          {
            userId: "u1",
            name: "Ana",
            attached: true,
            volume: SSD,
            closes: kind,
            pause: async () => {
              throw new VaultRefusal("pause");
            },
          },
        ],
      });
      await expect(r.eject.eject()).resolves.toBe("refused");
      expect(r.dialogs.notice).toHaveBeenCalledWith(
        "Studio SSD wasn’t ejected",
        `VibeField kept the drive, but it didn’t open again: ${why}.`,
      );
      expect(r.log.slice(-2)).toEqual(["reload", "say Studio SSD wasn’t ejected"]);
    },
  );

  it("when the system won't let the drive go and VibeField did not start again, says so and why", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD, closes: "vault-busy" }],
      ejects: false,
    });
    await expect(r.eject.eject()).resolves.toBe("failed");
    expect(r.dialogs.notice).toHaveBeenCalledWith(
      "Studio SSD couldn’t be ejected",
      "The system didn’t let it go: another app may be using it. VibeField didn’t open again: your vault is still marked as in use.",
    );
  });

  it("a drive nothing of VibeField holds says nothing of VibeField when the system won't let it go", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD, up: false }],
      ejects: false,
    });
    await expect(r.eject.eject(SSD)).resolves.toBe("failed");
    expect(r.dialogs.notice).toHaveBeenCalledWith(
      "Studio SSD couldn’t be ejected",
      "The system didn’t let it go: another app may be using it.",
    );
  });

  it.each([
    ["fails", "renderer could not persist the document"],
    ["runs out of time", "document shutdown timed out after 15000ms"],
  ])(
    "when the open board's save %s, the window is opened again (never left half closed), the drive is kept and nothing pauses",
    async (_how, why) => {
      const r = rig({
        pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }],
        save: async () => {
          throw new Error(why);
        },
      });
      await expect(r.eject.eject()).resolves.toBe("refused");
      expect(r.log).toEqual(["ask Eject Studio SSD?", "reload", "say Studio SSD wasn’t ejected"]);
      expect(r.dialogs.notice).toHaveBeenCalledWith(
        "Studio SSD wasn’t ejected",
        "VibeField couldn’t save your open board, so it kept the drive and opened the board again. Your last change may be missing. Try again in a moment.",
      );
      expect(r.pairs[0]?.scope.pause).not.toHaveBeenCalled();
      expect(r.drives.eject).not.toHaveBeenCalled();
      expect(r.held()).toEqual([SSD]);
    },
  );

  it.each([
    ["was unplugged", []],
    ["was unplugged and another drive took its name", [mounted(SSD_TWO, "Studio SSD", "disk9")]],
  ])(
    "ejects nothing when the drive %s while the question stood, and says so",
    async (_how, after) => {
      const r = rig({
        pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }],
        afterAsk: after,
      });
      await expect(r.eject.eject()).resolves.toBe("gone");
      expect(r.drives.eject).not.toHaveBeenCalled();
      expect(r.dialogs.notice).toHaveBeenCalledWith(
        "Studio SSD wasn’t ejected",
        "It was disconnected before VibeField could eject it, so nothing was ejected.",
      );
      expect(r.log).toContain("reload");
    },
  );

  it("waits for another vault operation, a switch or a quit", async () => {
    const r = rig({ pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }] });
    r.state.blocked = true;
    await expect(r.eject.eject()).resolves.toBe("refused");
    expect(r.dialogs.notice).toHaveBeenCalledWith("Studio SSD wasn’t ejected", ejectWords.busy);
    expect(r.dialogs.confirm).not.toHaveBeenCalled();
  });

  // 2026-12-20: Delete all data, or a start removing a deleted vault, in words of their own
  it("waits for a deletion, and says it is deleting, before the question and after it", async () => {
    const r = rig({ pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }] });
    r.state.deleting = true;
    r.state.blocked = true;
    await expect(r.eject.eject()).resolves.toBe("refused");
    expect(r.dialogs.notice).toHaveBeenCalledExactlyOnceWith(
      "Studio SSD wasn’t ejected",
      "VibeField is still deleting data. Wait until it’s done, then eject it again.",
    );
    expect(r.dialogs.confirm).not.toHaveBeenCalled();

    const later = rig({ pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }] });
    later.dialogs.confirm.mockImplementationOnce(async () => {
      later.state.deleting = true;
      return true;
    });
    await expect(later.eject.eject()).resolves.toBe("refused");
    expect(later.dialogs.notice).toHaveBeenCalledWith(
      "Studio SSD wasn’t ejected",
      ejectWords.deleting,
    );
    expect(later.port.saveBoard).not.toHaveBeenCalled();
  });

  it("pauses each person whose vault is on the drive, and says who in its one question", async () => {
    const r = rig({
      pairs: [
        { userId: "u1", name: "Ana", attached: true, volume: SSD },
        { userId: "u2", name: "Lee", volume: SSD },
        { userId: "u3", name: "Sam", volume: OTHER },
      ],
    });
    await expect(r.eject.eject()).resolves.toBe("ejected");
    expect(r.dialogs.confirm).toHaveBeenCalledOnce();
    expect(r.dialogs.confirm.mock.calls[0]?.[1]).toBe(
      "Your open board is saved, then your boards, sparks, apps, links and History pause, so nothing is left half-written. Connect it again to carry on. VibeField pauses for Lee too, until someone switches to Lee.",
    );
    expect(r.log).toEqual([
      "ask Eject Studio SSD?",
      "save",
      "pause u1",
      "pause u2",
      `eject Studio SSD holding ${JSON.stringify([OTHER])}`,
      "resume u1",
      "resume u2",
      "reload",
    ]);
    expect(r.pairs[2]?.scope.pause).not.toHaveBeenCalled();
    expect(r.held()).toEqual([OTHER]);
  });

  it("names whose terminals or runs keep another person's drive", async () => {
    const r = rig({
      pairs: [
        { userId: "u1", name: "Ana", attached: true, volume: SSD },
        { userId: "u2", name: "Lee", volume: SSD, activity: "running" },
      ],
    });
    await expect(r.eject.eject()).resolves.toBe("refused");
    expect(r.dialogs.notice).toHaveBeenCalledWith(
      "Studio SSD wasn’t ejected",
      "Lee’s terminals or agent runs are still going. Switch to Lee to close them, then eject it again.",
    );
  });

  it("ejecting someone else's drive saves and reloads no window", async () => {
    const r = rig({
      pairs: [
        { userId: "u1", name: "Ana", attached: true, volume: OTHER },
        { userId: "u2", name: "Lee", volume: SSD },
      ],
    });
    await r.eject.refresh();
    await expect(r.eject.eject(SSD)).resolves.toBe("ejected");
    expect(r.dialogs.confirm.mock.calls[0]?.[1]).toBe(
      "VibeField pauses for Lee first, so nothing is left half-written. Connect it again, then switch to Lee to carry on.",
    );
    expect(r.port.saveBoard).not.toHaveBeenCalled();
    expect(r.port.reloadWindow).not.toHaveBeenCalled();
    expect(r.log).toContain("pause u2");
    expect(r.pairs[0]?.scope.pause).not.toHaveBeenCalled();
  });

  it("the whole device leaves: a vault on another volume of the same disk pauses too", async () => {
    const r = rig({
      volumes: [mounted(SSD, "Studio SSD", "disk5"), mounted(SSD_TWO, "Studio Work", "disk5")],
      pairs: [
        { userId: "u1", name: "Ana", attached: true, volume: SSD },
        { userId: "u2", name: "Lee", volume: SSD_TWO },
      ],
    });
    await expect(r.eject.eject()).resolves.toBe("ejected");
    expect(r.log).toContain("pause u2");
    expect(r.log).toContain("eject Studio SSD holding []");
  });

  it("ejects as asked, with no question, a drive nothing of VibeField holds any more", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD, up: false }],
    });
    await expect(r.eject.eject(SSD)).resolves.toBe("ejected");
    expect(r.dialogs.confirm).not.toHaveBeenCalled();
    expect(r.drives.eject).toHaveBeenCalledOnce();
  });

  it("offers the row, and holds a drive, only where the system can eject it; the row is the window's person's", async () => {
    const internal = rig({
      volumes: [mounted(SSD, "Macintosh HD", "disk3", false)],
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }],
    });
    await internal.eject.refresh();
    expect(internal.port.showDrive).not.toHaveBeenCalled();
    // and the hook leaves it to the system: only a drive the system offers to eject is answered with an Eject
    expect(internal.held()).toEqual([]);
    await expect(internal.eject.eject()).resolves.toBe("none");
    expect(internal.dialogs.confirm).not.toHaveBeenCalled();

    const theirs = rig({
      pairs: [
        { userId: "u1", name: "Ana", attached: true, volume: OTHER, up: false },
        { userId: "u2", name: "Lee", volume: SSD },
      ],
    });
    await theirs.eject.refresh();
    expect(theirs.port.showDrive).not.toHaveBeenCalled();
    expect(theirs.held()).toEqual([SSD]);
  });

  it("reads each person's vault volume once per boot of their field service, and says a change of row once", async () => {
    const r = rig({ pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }] });
    await r.eject.refresh();
    await r.eject.refresh();
    expect(r.reads.get("u1")).toBe(1);
    expect(r.port.showDrive).toHaveBeenCalledOnce();
  });

  it("asks again, after a wait that grows, for a volume it could not read, and keeps an answer once it has one", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD, failReads: 2 }],
    });
    await r.eject.refresh();
    expect(r.port.showDrive).not.toHaveBeenCalled();
    expect(r.later).toHaveBeenLastCalledWith(5_000, expect.any(Function));
    // within its wait, not asked again
    await r.eject.refresh();
    expect(r.reads.get("u1")).toBe(1);
    r.state.now += 5_000;
    await r.eject.refresh();
    expect(r.reads.get("u1")).toBe(2);
    expect(r.later).toHaveBeenLastCalledWith(10_000, expect.any(Function));
    r.state.now += 10_000;
    // the timer's own ask
    r.later.mock.calls.at(-1)?.[1]();
    await vi.waitFor(() => expect(r.port.showDrive).toHaveBeenLastCalledWith("Studio SSD"));
    expect(r.held()).toEqual([SSD]);
    await r.eject.refresh();
    expect(r.reads.get("u1")).toBe(3);
  });

  it("keeps a definite answer of no volume for the boot", async () => {
    const r = rig({ pairs: [{ userId: "u1", name: "Ana", attached: true, volume: null }] });
    await r.eject.refresh();
    await r.eject.refresh();
    expect(r.reads.get("u1")).toBe(1);
    expect(r.later).not.toHaveBeenCalled();
  });

  it("reads and holds nothing more once the shell has stopped it, a waiting read's ask included", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD, failReads: 1 }],
    });
    r.eject.start();
    await vi.waitFor(() => expect(r.later).toHaveBeenCalledOnce());
    r.eject.stop();
    r.state.now += 5_000;
    r.later.mock.calls[0]?.[1]();
    await r.eject.refresh();
    expect(r.reads.get("u1")).toBe(1);
    expect(r.held()).toEqual([]);
  });

  it("holds nothing from the first moment of a quit", async () => {
    const r = rig({ pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }] });
    await r.eject.refresh();
    expect(r.held()).toEqual([SSD]);
    r.state.quitting = true;
    void r.eject.refresh();
    expect(r.held()).toEqual([]);
  });
});

describe("Finder's eject, heard by the hook", () => {
  it("refuses only the running vaults' drives, and answers with one Eject however often it hears", async () => {
    const r = rig({
      pairs: [
        { userId: "u1", name: "Ana", attached: true, volume: SSD },
        { userId: "u2", name: "Lee", volume: OTHER, up: false },
      ],
    });
    expect(r.eject.start()).toBe(true);
    await settled();
    expect(r.held()).toEqual([SSD]);
    r.hear(SSD);
    r.hear(SSD);
    await vi.waitFor(() => expect(r.drives.eject).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(r.eject.busy).toBe(false));
    expect(r.dialogs.confirm).toHaveBeenCalledOnce();
    expect(r.held()).toEqual([]);
  });

  it("every way out of an Eject leaves the hook holding what runs, and stopping holds nothing", async () => {
    const r = rig({
      pairs: [{ userId: "u1", name: "Ana", attached: true, volume: SSD }],
      confirm: false,
    });
    r.eject.start();
    await settled();
    r.hear(SSD);
    await vi.waitFor(() => expect(r.eject.busy).toBe(false));
    await settled();
    expect(r.held()).toEqual([SSD]);
    r.eject.stop();
    expect(r.drives.unwatch).toHaveBeenCalledOnce();
    expect(r.held()).toEqual([]);
    expect(r.port.showDrive).toHaveBeenLastCalledWith(null);
  });
});

describe("the question, for other people on the drive", () => {
  it("says they start again only when someone switches to them", () => {
    expect(ejectWords.askDetail(true, ["Lee", "Sam"])).toMatch(
      / VibeField pauses for Lee and Sam too, until someone switches to each of them\.$/,
    );
    expect(ejectWords.askDetail(false, ["Lee", "Sam", "Ana"])).toBe(
      "VibeField pauses for Lee, Sam and Ana first, so nothing is left half-written. Connect it again, then switch to each of them to carry on.",
    );
  });
});

describe("a drive's name", () => {
  it("is the person's, with nothing that could write a line of its own", () => {
    expect(driveName(mounted(SSD, "Studio\nSSD", null))).toBe("Studio\uFFFDSSD");
    expect(driveName(mounted(SSD, null, null))).toBeNull();
    expect(driveName(mounted(SSD, "  ", null))).toBeNull();
    expect(driveName(mounted(SSD, "x".repeat(100), null))?.length).toBe(80);
    expect(ejectWords.ask(null)).toBe("Eject this drive?");
    expect(ejectWords.kept(null)).toBe("The drive wasn’t ejected");
  });
});

describe("one person's pair, as Eject reads it", () => {
  const handleWith = (request: ReturnType<typeof vi.fn>) => ({
    info: { userId: "u1", bootId: "boot-1", pid: 9011, nativePid: null },
    liveness: { kind: "responsive" },
    client: { status: "ready", request, close: vi.fn(), onStatusChange: () => () => {} },
    onLiveness: () => () => {},
  });
  const pairOver = async (request: ReturnType<typeof vi.fn>) => {
    const handles = new FielddHandleCoordinator({
      upstreamEnsure: vi.fn().mockResolvedValue(handleWith(request)),
    });
    await handles.ensure();
    const pair = ejectPair({
      userId: "u1",
      name: "Ana",
      attached: true,
      handles,
      volume: async () => SSD,
      scope: () => ({ pause: vi.fn(), resume: vi.fn() }),
    });
    return { handles, pair };
  };

  it("is up while its field service answers, and reads what runs as the pause reads it", async () => {
    const idle = vi
      .fn()
      .mockResolvedValueOnce({ terminals: [] })
      .mockResolvedValueOnce({ runs: [] });
    const { handles, pair } = await pairOver(idle);
    expect(pair.boot).toBe("boot-1");
    await expect(pair.activity()).resolves.toBe("idle");
    expect(idle.mock.calls.map((call) => call[0])).toEqual([
      "terminal.list",
      "system.shutdown.census",
    ]);
    handles.dispose();
  });

  it("never reads an unanswered census as idle", async () => {
    const { handles, pair } = await pairOver(vi.fn().mockResolvedValue({}));
    await expect(pair.activity()).resolves.toBe("unknown");
    handles.dispose();
  });

  it("is not up without a handle", () => {
    const handles = new FielddHandleCoordinator({ upstreamEnsure: vi.fn() });
    const pair = ejectPair({
      userId: "u1",
      name: "Ana",
      attached: true,
      handles,
      volume: async () => null,
      scope: () => ({ pause: vi.fn(), resume: vi.fn() }),
    });
    expect(pair.boot).toBeNull();
    handles.dispose();
  });
});

describe("the vault's volume, through the vault worker", () => {
  it("is the binding's volume id, asked for the person's own profile, or null", async () => {
    const run = vi.fn().mockResolvedValueOnce({ volume: SSD });
    await expect(vaultVolume(run, "/root/users/1")).resolves.toBe(SSD);
    expect(run).toHaveBeenCalledWith(["away", "/root/users/1"], { activeProfile: "/root/users/1" });
    run.mockResolvedValueOnce({ volume: "/Volumes/Studio SSD" });
    await expect(vaultVolume(run, "/root/users/1")).resolves.toBeNull();
    run.mockResolvedValueOnce({});
    await expect(vaultVolume(run, "/root/users/1")).resolves.toBeNull();
  });
});
