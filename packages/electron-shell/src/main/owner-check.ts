import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute } from "node:path";

// Delete all data (2026-12-19) — the system's own owner check, as main holds it. The addon
// (apps/desktop/native/macos/owner-check/adapter.mm) asks macOS's device owner authentication, ONE policy that offers
// Touch ID or Apple Watch where the Mac has them and the Mac's password always: a Mac without Touch ID is asked for
// its password by the same call. Electron's `systemPreferences.promptTouchID` is documented for Touch ID alone, so it
// is not what stands here.
//
// It is loaded once, lazily, as the haptic adapter and the sound player are. Where it cannot ask (another system, a
// build without the addon, an addon that would not start, a Mac with no password set), `available()` is false and
// Delete all data is not offered: there is no weaker ask to fall back to.

interface NativeOwnerCheck {
  available(): boolean;
  /** 0 once the system says the owner allowed it; the system's own refusal code otherwise. */
  ask(reason: string): Promise<number>;
}

export interface OwnerCheck {
  /** Whether this computer can ask its owner on the app's behalf. The first ask loads the addon. */
  available(): boolean;
  /** One ask. `reason` ends the system's own sentence, "VibeField is trying to …". True only on the owner's yes: a
   * cancel, a wrong password, a system that took the sheet away and an addon that failed are all a no. */
  ask(reason: string): Promise<boolean>;
}

export function createOwnerCheck(options: {
  platform: string;
  path: string | null;
  exists?: (path: string) => boolean;
  load?: (path: string) => unknown;
  onError?: (error: unknown) => void;
}): OwnerCheck {
  let loaded = false;
  let addon: NativeOwnerCheck | null = null;

  // Settled on the first ask and never retried: an addon that would not start says so once.
  const resolve = (): NativeOwnerCheck | null => {
    if (loaded) return addon;
    loaded = true;
    const path = options.path;
    if (options.platform !== "darwin" || path === null) return null;
    try {
      if (!isAbsolute(path)) throw new Error("owner check path must be absolute");
      if (!(options.exists ?? existsSync)(path)) return null;
      const raw = (options.load ?? createRequire(__filename))(path) as Partial<NativeOwnerCheck>;
      if (
        typeof raw !== "object" ||
        raw === null ||
        typeof raw.available !== "function" ||
        typeof raw.ask !== "function"
      )
        throw new Error("owner check has an invalid export surface");
      addon = raw as NativeOwnerCheck;
    } catch (error) {
      options.onError?.(error);
    }
    return addon;
  };

  return {
    available() {
      try {
        return resolve()?.available() === true;
      } catch (error) {
        options.onError?.(error);
        return false;
      }
    },
    async ask(reason) {
      const native = resolve();
      if (native === null) return false;
      try {
        return (await native.ask(reason)) === 0;
      } catch (error) {
        options.onError?.(error);
        return false;
      }
    },
  };
}
