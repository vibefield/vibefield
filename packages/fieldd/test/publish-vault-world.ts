// The publish service over a real vault, for the rows that read what publishing keeps on disk: one desktop's profile
// under the OS temp, a vault of the asked shape bound to it (with the shared store, of plain copies, or none), the
// files worker's functions run in this process (`keepVersion`, `collectReleases`), and, with the shared store,
// Mille's installed engine. The serve is a stand-in that answers every version as served. The daemon, the worker's
// process and its pipe are not here. Test-local.

import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArtifactStatus } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { afterEach } from "vitest";
import { type PublishArtifacts, type PublishFiles, PublishService } from "../src/publish-service";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { Vault } from "../src/vault/storage";
import { keepVersion } from "../src/workspace/host/keep-version";
import { setMilleNativePath } from "../src/workspace/host/native-path";
import { collectReleases, openPublicationDrive } from "../src/workspace/host/publication-objects";
import { installedMilleNative } from "../src/workspace/launch";
import type { CollectReleasesValue } from "../src/workspace/protocol";

export const addon =
  process.env["VF_MILLE_BINDING"] ?? installedMilleNative(join(import.meta.dirname, ".."));

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

function tempRoot(): string {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "vf-publish-world-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

export const person = { by: "person" as const, profiles: [] };
export const page = (words: string) => `<!doctype html><title>${words}</title><p>${words}</p>`;

/** A serve that takes every version: the rows here are about what is kept, never who is answered. */
export function served(): PublishArtifacts {
  const rows = new Map<string, ArtifactStatus>();
  return {
    publishKept: async (params) => {
      const status: ArtifactStatus = {
        artifactId: params.artifactId,
        title: params.title,
        kind: "folder",
        status: "active",
        publishedAt: 1,
        updatedAt: 1,
        published: params.published,
      };
      rows.set(params.artifactId, status);
      return status;
    },
    unpublish: async ({ artifactId }) => ({ removed: rows.delete(artifactId) }),
    statuses: () => [...rows.values()],
    setLinks: () => undefined,
  };
}

/** What the service logged, by level. */
export function logs() {
  const said: { level: string; event: string; attrs?: unknown }[] = [];
  const logger: Logger = {
    ...createNoopLogger(),
    child: () => logger,
    debug: (event) => void said.push({ level: "debug", event }),
    info: (event) => void said.push({ level: "info", event }),
    warn: (event) => void said.push({ level: "warn", event }),
    error: (event, _message, _error, attrs) => void said.push({ level: "error", event, attrs }),
  };
  return { logger, said, of: (level: string) => said.filter((line) => line.level === level) };
}

export type Shape = "shared-store" | "copies" | "no-vault";

/** One desktop's profile, and a vault of the asked shape bound to it (or none). */
export async function desktop(shape: Shape) {
  const root = realpathSync(tempRoot());
  const dataDir = join(root, "profile");
  mkdirSync(dataDir);
  if (shape === "shared-store") {
    if (addon === null) throw new Error("mille ships no native engine for this platform");
    setMilleNativePath(addon);
  }
  if (shape !== "no-vault")
    await initializeStorage(
      dataDir,
      join(root, "vault"),
      shape === "shared-store"
        ? async (path, device) => {
            await (await openPublicationDrive(path, device, "create")).dispose();
          }
        : undefined,
    );
  let built = 0;
  /** A built folder of its own. */
  function folder(files: Record<string, string | Uint8Array>): string {
    built += 1;
    const source = join(root, `built-${built}`);
    mkdirSync(source);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(source, name), text);
    return source;
  }
  /** The service as one run of fieldd holds it; `files` stands in for the worker when a row needs it to fail, and
   * `now` for the clock when a row needs days to pass. */
  function boot(files: Partial<PublishFiles> = {}, now?: () => number) {
    const vault = shape === "no-vault" ? undefined : (Vault.attach(dataDir) ?? undefined);
    if (vault) cleanup.push(() => vault.close());
    const storage = vault ? storageFor(vault).publications : undefined;
    const collections: CollectReleasesValue[] = [];
    const log = logs();
    const publish = new PublishService({
      dataDir,
      ...(storage ? { storage } : {}),
      files: {
        keep: files.keep ?? keepVersion,
        collect: async (args) => {
          const freed = await (files.collect ?? collectReleases)(args);
          collections.push(freed);
          return freed;
        },
      },
      artifacts: served(),
      linked: () => true,
      logger: log.logger,
      ...(now ? { now } : {}),
    });
    /** How many files the shared store holds. */
    const stored = (): number => {
      const objects = join(storage?.repository?.root ?? "", "mille", "objects");
      return readdirSync(objects, { recursive: true, withFileTypes: true }).filter((entry) =>
        entry.isFile(),
      ).length;
    };
    return { publish, storage, vault, collections, log, stored, root: publish.root() };
  }
  return { root, dataDir, folder, boot };
}

// A vault's writes are flushed one by one, and a loaded host stretches them: the rows get the budget the other
// vault rows have.
export const BUDGET = { timeout: 120_000 };
