import { ARTIFACT_SERVE_PREFIX, PUBLIC_SHARE } from "@vibefield/contracts";
import type { ServeSpec } from "../mesh-client";

type Target = { kind?: string; path?: string; staticIndexSha256?: string } | null | undefined;

/** The native inventory omits headers and secrets. Recognize both the old
 * profile layout and a moved release without trusting that path to open it.
 * Never sweep an independent Live server, terminal, product or agent. */
export function vaultRoute(id: string, target: Target, listed = false): boolean {
  if (id === PUBLIC_SHARE.SERVE_ID || id.startsWith("artifact-made-")) return true;
  // Older floors may have lost a listener's target on restart. Such a
  // private artifact cannot be distinguished from a publication, so let
  // its owner redeclare it from verified intent instead of adopting it.
  if (!target) return listed && /^artifact-[0-9A-Z]{26}-[a-z2-7]{16}$/i.test(id);
  if (!id.startsWith(ARTIFACT_SERVE_PREFIX) || target.kind !== "dir") return false;
  return (
    !!target.staticIndexSha256 ||
    /\/(?:artifacts\/published|datasets\/[a-f0-9-]{36}\/data\/releases)\/[0-9A-Z]{26}\/[a-f0-9]{64}$/i.test(
      target.path?.replaceAll("\\", "/") ?? "",
    )
  );
}

type Lease = { token: string; config: string; spec: ServeSpec };
/** Control-plane copies never contain the bearer token. Keep it only for
 * the exact generation currently allowed to answer native lease checks. */
export class VaultServes {
  private readonly grants = new Map<string, Lease>();
  private suspended = false;
  private policy: ((spec: ServeSpec) => boolean) | undefined;
  setPolicy(check: (spec: ServeSpec) => boolean) {
    this.policy = check;
  }
  private allowed(spec: ServeSpec) {
    try {
      return this.policy?.(spec) ?? false;
    } catch {
      return false;
    }
  }

  constructor(
    private readonly check: () => void,
    private readonly issue: ((spec: ServeSpec) => ServeSpec) | undefined,
  ) {}

  invalidate() {
    this.grants.clear();
  }
  suspend() {
    this.suspended = true;
    this.grants.clear();
  }
  healthy() {
    if (this.suspended) return false;
    try {
      this.check();
      return true;
    } catch {
      this.suspend();
      return false;
    }
  }
  revoke(id: string) {
    this.grants.delete(id);
  }
  retain(desired: ReadonlyMap<string, ServeSpec>) {
    for (const [id, lease] of this.grants) {
      if (lease.config !== JSON.stringify(desired.get(id))) this.grants.delete(id);
    }
  }
  accepts(token: string) {
    if (!token || this.suspended) return false;
    for (const [id, lease] of this.grants) {
      if (lease.token !== token) continue;
      if (this.healthy() && this.allowed(lease.spec)) return true;
      this.revoke(id);
      return false;
    }
    return false;
  }
  current(id: string, spec: ServeSpec) {
    return (
      !this.suspended && this.grants.get(id)?.config === JSON.stringify(spec) && this.allowed(spec)
    );
  }
  authorize(id: string, spec: ServeSpec, desired: ReadonlyMap<string, ServeSpec>) {
    if (
      !this.issue ||
      !this.healthy() ||
      !this.allowed(spec) ||
      JSON.stringify(desired.get(id)) !== JSON.stringify(spec)
    )
      throw new Error("Vault route authorization unavailable");
    const stamped = this.issue(spec);
    const token = stamped.vaultLease;
    if (!token) throw new Error("Missing vault route authorization");
    // Policy renewals check the submitted table, even if a caller later
    // mutates its desired object without reconciling.
    this.grants.set(id, { token, config: JSON.stringify(spec), spec: structuredClone(spec) });
    return stamped;
  }
}
