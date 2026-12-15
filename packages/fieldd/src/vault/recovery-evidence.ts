import { canonicalJson, PublishedAppRecord, PublishedLinkPage } from "@vibefield/contracts";
import { sha256 } from "./migration-io";
import type { RecoveryObserver } from "./owners";
import { parseVaultRegistry } from "./publication-limits";
import { RecoveryApps } from "./recovery-apps";

function missing<T, U>(a: Map<string, T>, b: Map<string, U>) {
  let count = 0;
  for (const id of a.keys()) if (!b.has(id)) count++;
  return count;
}

// Hold exact identities only inside the offline worker. Counts, causal
// direction and review requirements can leave it. No titles, account or
// session names, source paths, keys, row fields or content digests do.
export class RecoveryEvidence {
  private readonly apps = new RecoveryApps();
  private readonly selections = new Map<string, string>();
  private readonly releases = new Map<string, string>();
  private readonly links = new Map<string, string>();
  private readonly stores = new Map<string, { digest: string; enrolled: boolean | null }>();
  private readonly marks: string[] = [];
  private tombs = 0;
  private enrollment: string | null = null;
  private registry: string | null = null;
  content: string | null = null;

  readonly observer: RecoveryObserver = {
    application: (subject, root) => this.apps.collect(subject, root),
    mark: (digest, tomb) => {
      this.marks.push(digest);
      if (tomb) this.tombs++;
    },
    enrollment: (digest) => {
      this.enrollment = digest;
    },
    stores: (rows) => {
      for (const row of rows) {
        if (
          !row ||
          typeof row !== "object" ||
          !("name" in row) ||
          typeof row.name !== "string" ||
          !("enrolled" in row) ||
          (row.enrolled !== null && typeof row.enrolled !== "boolean") ||
          this.stores.has(row.name)
        )
          throw new Error("Unsupported History store report");
        this.stores.set(row.name, { digest: sha256(canonicalJson(row)), enrolled: row.enrolled });
      }
    },
    publication: (registry) => {
      if (!registry) return;
      this.registry = sha256(registry);
      const { apps, links } = parseVaultRegistry(JSON.parse(registry.toString("utf8")));
      for (const row of apps) {
        const app = PublishedAppRecord.parse(row);
        if (this.selections.has(app.artifactId)) throw new Error("Duplicate publication");
        this.selections.set(
          app.artifactId,
          canonicalJson([
            app.kind ?? "app",
            app.current,
            app.versions.find((v) => v.version === app.current)?.digest ?? null,
          ]),
        );
        for (const version of app.versions) {
          this.releases.set(
            JSON.stringify([app.artifactId, version.version]),
            sha256(canonicalJson(version)),
          );
        }
      }
      for (const row of links) {
        const link = PublishedLinkPage.parse(row);
        if (this.links.has(link.artifactId) || this.selections.has(link.artifactId))
          throw new Error("Duplicate publication link");
        this.links.set(link.artifactId, sha256(canonicalJson(link)));
      }
    },
  };

  inventory() {
    return {
      appData: this.apps.inventory(),
      history: {
        stores: this.stores.size,
        enrollmentPresent: this.enrollment !== null,
        tombstones: this.tombs,
      },
      publications: {
        artifacts: this.selections.size,
        versions: this.releases.size,
        links: this.links.size,
      },
    };
  }

  private compareHistory(reference: RecoveryEvidence) {
    let retired = 0,
      changedReports = 0;
    for (const [id, store] of this.stores) {
      const next = reference.stores.get(id);
      if (!next) continue;
      if (store.enrolled === true && next.enrolled === false) retired++;
      if (store.digest !== next.digest) changedReports++;
    }
    // A tomb is later only if the entire logical signed prefix matches.
    // Restore regenerates the signing key, so compare verified logical
    // entries instead of comparing the local MACs or system clocks.
    let prefix = 0;
    while (prefix < this.marks.length && this.marks[prefix] === reference.marks[prefix]) prefix++;
    const relation =
      !this.marks.length || !reference.marks.length
        ? "missing-chain"
        : prefix === this.marks.length && prefix === reference.marks.length
          ? "equal"
          : prefix === this.marks.length
            ? "reference-extends"
            : prefix === reference.marks.length
              ? "backup-extends"
              : "diverged";
    return {
      contentChanged: this.content !== reference.content,
      enrollmentChanged: this.enrollment !== reference.enrollment,
      storesOnlyInBackup: missing(this.stores, reference.stores),
      storesOnlyInReference: missing(reference.stores, this.stores),
      retired,
      changedReports,
      marks: relation,
      referenceTombstones: reference.tombs,
      additionalTombstones:
        relation === "reference-extends"
          ? reference.tombs - this.tombs
          : relation === "equal"
            ? 0
            : null,
    };
  }

  private comparePublications(reference: RecoveryEvidence) {
    function changed(a: Map<string, string>, b: Map<string, string>) {
      let count = 0;
      for (const [id, value] of a) if (b.has(id) && b.get(id) !== value) count++;
      return count;
    }
    return {
      registryChanged: this.registry !== reference.registry,
      artifactsOnlyInBackup: missing(this.selections, reference.selections),
      artifactsOnlyInReference: missing(reference.selections, this.selections),
      changedSelections: changed(this.selections, reference.selections),
      versionsOnlyInBackup: missing(this.releases, reference.releases),
      versionsOnlyInReference: missing(reference.releases, this.releases),
      conflictingVersions: changed(this.releases, reference.releases),
      linksOnlyInBackup: missing(this.links, reference.links),
      linksOnlyInReference: missing(reference.links, this.links),
      changedLinks: changed(this.links, reference.links),
    };
  }

  async compare(reference: RecoveryEvidence, peerAccount?: string) {
    return {
      appData: await this.apps.compare(reference.apps, peerAccount),
      // A different machine's local History or releases cannot prove
      // anything about a clear, consent, or selection on this device.
      history: peerAccount === undefined ? this.compareHistory(reference) : null,
      publications: peerAccount === undefined ? this.comparePublications(reference) : null,
    };
  }
}
