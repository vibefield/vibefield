// One file set for the stager, release manifest and automatic desktop path.
// A capability check catches an older sibling before migration. Integrity of
// an installed package still comes from signing and the sealed app resources.
export function vaultLayout(mille, windows = false) {
  const ext = windows ? ".exe" : "";
  return {
    ["fieldd" + ext]: ["vf-vault-prepare/1", "@vf-capacity/2", "sqlite_source_id"],
    ["field-native" + ext]: ["vaultV1", "vaultLease"],
    ["rosettad" + ext]: ["@vf-capacity/2", "sqlite_source_id"],
    ["sidecar-slim" + ext]: ["vaultLease", "staticIndexSha256"],
    [mille]: ["verifiedObjectPath", "putVerifiedFile", "gcUnlinked"],
    "vf_record_acl.node": ["volume", "vault", "filesystem"],
    "files-host.cjs": ["staticIndexSha256", "collectReleases"],
    "flows-host.cjs": [],
    "transcript-host.cjs": [],
    "service-harness.mjs": [],
    "agent-shim.cjs": [],
    "agent-forwarder.cjs": [],
    "loro_wasm_bg.wasm": [],
  };
}

// Read only the bytes the hasher has already assigned to this release.
// Partial layouts and symlinks cannot claim the compatibility bit.
export function releaseVaultInspector() {
  const observed = new Set();
  const bindings = new Set();
  return {
    member(name, bytes) {
      if (!bytes.length) return;
      if (
        /^mille\.(?:darwin-(?:arm64|x64)|win32-(?:arm64|x64)-msvc|linux-(?:arm64|x64)-(?:musl|gnu))\.node$/.test(
          name,
        )
      )
        bindings.add(name);
      const spec = vaultLayout(bindings.has(name) ? name : "mille.node", name.endsWith(".exe"));
      if (Object.hasOwn(spec, name) && spec[name].every((feature) => bytes.includes(feature)))
        observed.add(name);
    },
    supported() {
      if (bindings.size !== 1) return false;
      const [binding] = bindings;
      return Object.keys(vaultLayout(binding, binding.startsWith("mille.win32-"))).every((name) =>
        observed.has(name),
      );
    },
  };
}
