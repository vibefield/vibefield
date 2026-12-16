// The artifact row (§5.4 item 1's "artifact checks", applied to what is already
// on disk). `check` must never require a build, so this row is conditional: no
// declared artifact present ⇒ a NOTE, and the command can still pass.
//
// The PA-29 predicates are IMPORTED from plugin-build, never restated — the
// externals list has exactly one home (`@vibefield/contracts`), the build stage
// owns the mapping rules, and this row is a second caller of the same functions.
//
// What this row can and cannot see, stated rather than blurred: an artifact's
// EMITTED specifiers are recoverable from the bytes on disk, so §11.6's
// unmappable-import refusal runs here in full. Duplicate-singleton detection is
// not — it reads the BUNDLER's module list, which exists only while the bundle
// is being produced, so `plugin-build` refuses that one at build time and this
// row says so instead of guessing from output text.

import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  OBJECT_LIMITS,
  PACK_PICTURE_BYTES,
  PACK_PICTURE_DIR,
  PACK_PICTURE_FILES,
  type PluginManifestV1,
  STICKER_LIMITS,
  stickerArtProblems,
} from "@vibefield/contracts";
import { findUnmappableSpecifiers } from "@vibefield/plugin-build/build";
import { note, pass, refuse, type Verdict } from "./verdict";

/** What an ESM artifact's imports look like. A STATIC `import … from` / `export … from` /
 * `import "x"` takes a string literal — never a template literal — so a backticked word after "from"
 * is prose, not an import: DK-6 found six such in the browser plugin's bundle (the contracts' comments
 * it carries — "computes from `git_repo`", "a different claim from `alive`"), each refused as an
 * unmappable specifier. A dynamic `import()` may take a template. (The WALL keeps its own wider
 * matcher: in source, refusing too much is the safe side.) */
const ARTIFACT_IMPORTS = [
  /\bfrom\s*["']([^"'\n]+)["']/g,
  /\bimport\s+["']([^"'\n]+)["']/g,
  /\bimport\s*\(\s*["'`]([^"'`\n]+)["'`]/g,
];

/** The bare specifiers a built ESM artifact asks the host for. */
export function emittedSpecifiers(source: string): string[] {
  const out = new Set<string>();
  for (const re of ARTIFACT_IMPORTS)
    for (const m of source.matchAll(re)) if (m[1] !== undefined) out.add(m[1]);
  return [...out].sort();
}

interface DeclaredEntry {
  readonly kind: "renderer" | "service";
  readonly rel: string;
}

function declaredEntries(manifest: PluginManifestV1): DeclaredEntry[] {
  const out: DeclaredEntry[] = [];
  const renderer = manifest.entries?.renderer;
  const service = manifest.entries?.service;
  if (renderer !== undefined) out.push({ kind: "renderer", rel: renderer });
  if (service !== undefined) out.push({ kind: "service", rel: service });
  return out;
}

/** OB-2 — each agent guide on disk and within the manual's limit. A source file, so unlike a build's output its absence is
 * a defect now, never a note. */
function checkAgentGuides(root: string, manifest: PluginManifestV1): Verdict[] {
  const verdicts: Verdict[] = [];
  for (const [index, object] of (manifest.contributes?.objects ?? []).entries()) {
    const guide = object.agent?.guide;
    if (guide === undefined) continue;
    const pointer = `/contributes/objects/${index}/agent/guide`;
    const path = resolve(root, guide);
    if (!existsSync(path) || !statSync(path).isFile()) {
      verdicts.push(
        refuse(
          "artifact",
          "agent-guide-missing",
          `${object.type}'s guide ${guide} is not on disk`,
          {
            pointer,
          },
        ),
      );
      continue;
    }
    const bytes = statSync(path).size;
    if (bytes > OBJECT_LIMITS.GUIDE_BYTES) {
      verdicts.push(
        refuse(
          "artifact",
          "agent-guide-too-large",
          `${object.type}'s guide ${guide} is ${bytes} bytes, over the ${OBJECT_LIMITS.GUIDE_BYTES} a manual can carry`,
          { pointer },
        ),
      );
      continue;
    }
    verdicts.push(pass("artifact", `${object.type}'s agent guide is ${bytes} bytes and ships`));
  }
  return verdicts;
}

/** OB-D16 (2026-11-25) — every kind an agent can hold shows its sticker in Godview's pane, so a kind with an agent half
 * declares one, and its art is on disk, small and sound (the same problems fieldd refuses to serve). A source file, as the
 * guide is: its absence is a defect now. */
function checkStickers(root: string, manifest: PluginManifestV1): Verdict[] {
  const verdicts: Verdict[] = [];
  for (const [index, object] of (manifest.contributes?.objects ?? []).entries()) {
    const sticker = object.sticker;
    const pointer = `/contributes/objects/${index}/sticker`;
    if (sticker === undefined) {
      if (object.agent !== undefined)
        verdicts.push(
          refuse(
            "artifact",
            "sticker-missing",
            `${object.type} has an agent half and no sticker: Godview's pane wears an object's sticker while an agent holds it`,
            { pointer: `/contributes/objects/${index}` },
          ),
        );
      continue;
    }
    const path = resolve(root, sticker.art);
    if (!existsSync(path) || !statSync(path).isFile()) {
      verdicts.push(
        refuse(
          "artifact",
          "sticker-art-missing",
          `${object.type}'s sticker ${sticker.art} is not on disk`,
          {
            pointer: `${pointer}/art`,
          },
        ),
      );
      continue;
    }
    const bytes = statSync(path).size;
    if (bytes > STICKER_LIMITS.ART_BYTES) {
      verdicts.push(
        refuse(
          "artifact",
          "sticker-art-too-large",
          `${object.type}'s sticker ${sticker.art} is ${bytes} bytes, over the ${STICKER_LIMITS.ART_BYTES} a sticker carries`,
          { pointer: `${pointer}/art` },
        ),
      );
      continue;
    }
    const problems = stickerArtProblems(readFileSync(path, "utf8"));
    const unsafe = problems.filter((problem) => problem.code === "unsafe");
    const invalid = problems.filter((problem) => problem.code !== "unsafe");
    if (invalid.length > 0)
      verdicts.push(
        refuse(
          "artifact",
          "sticker-art-invalid",
          `${object.type}'s sticker ${sticker.art}: ${invalid.map((problem) => problem.message).join("; ")}`,
          { pointer: `${pointer}/art` },
        ),
      );
    if (unsafe.length > 0)
      verdicts.push(
        refuse(
          "artifact",
          "sticker-art-unsafe",
          `${object.type}'s sticker ${sticker.art}: ${unsafe.map((problem) => problem.message).join("; ")}`,
          { pointer: `${pointer}/art` },
        ),
      );
    if (problems.length === 0)
      verdicts.push(pass("artifact", `${object.type}'s sticker is ${bytes} bytes and ships`));
  }
  return verdicts;
}

/** MK-S2 (2026-12-16) — a pack that declares its picture carries its files: the mat by day and by night, and its page's two
 * or neither, each within the ceiling fieldd serves. fieldd shows a pack by its objects' names when a file is not there, so a
 * missing one is a defect now, never a note. A pack that declares none is taken: Plugins shows its names. */
function checkPicture(root: string, manifest: PluginManifestV1): Verdict[] {
  if (manifest.picture === undefined) return [];
  const verdicts: Verdict[] = [];
  const there: number[] = [];
  for (const [name, files] of Object.entries(PACK_PICTURE_FILES)) {
    const sizes = Object.values(files).map((file) => {
      const path = resolve(root, PACK_PICTURE_DIR, file);
      return {
        file,
        bytes: existsSync(path) && statSync(path).isFile() ? statSync(path).size : null,
      };
    });
    // the page's picture is the pack's to give or not; half of one is a mistake
    if (name === "page" && sizes.every(({ bytes }) => bytes === null)) continue;
    for (const { file, bytes } of sizes) {
      if (bytes === null)
        verdicts.push(
          refuse(
            "artifact",
            "picture-missing",
            `the pack declares its picture and ${PACK_PICTURE_DIR}/${file} is not on disk`,
            { pointer: "/picture" },
          ),
        );
      else if (bytes > PACK_PICTURE_BYTES)
        verdicts.push(
          refuse(
            "artifact",
            "picture-too-large",
            `${PACK_PICTURE_DIR}/${file} is ${bytes} bytes, over the ${PACK_PICTURE_BYTES} fieldd serves`,
            { pointer: "/picture" },
          ),
        );
      else there.push(bytes);
    }
  }
  if (verdicts.length > 0) return verdicts;
  const total = there.reduce((sum, bytes) => sum + bytes, 0);
  return [
    pass("artifact", `the pack's picture is ${there.length} files, ${total} bytes, and ships`),
  ];
}

export function checkArtifacts(root: string, manifest: PluginManifestV1): Verdict[] {
  const guides = [
    ...checkAgentGuides(root, manifest),
    ...checkStickers(root, manifest),
    ...checkPicture(root, manifest),
  ];
  const declared = declaredEntries(manifest);
  if (declared.length === 0) return [...guides, pass("artifact", "no entry modules declared")];

  const present = declared.filter((entry) => existsSync(resolve(root, entry.rel)));
  if (present.length === 0)
    return [
      ...guides,
      note(
        "artifact",
        "artifact-absent",
        `no built entries on disk (${declared.map((entry) => entry.rel).join(", ")}) — run plugin-build to produce them`,
      ),
    ];

  const verdicts: Verdict[] = [...guides];
  // A PARTIALLY built plugin is a refusal, not a note: one entry present proves
  // a build ran, so a missing sibling is a real defect rather than "no build yet".
  for (const { kind, rel } of declared) {
    if (existsSync(resolve(root, rel))) continue;
    verdicts.push(
      refuse("artifact", "artifact-missing", `entries.${kind} names ${rel}, which is not on disk`, {
        pointer: `/entries/${kind}`,
      }),
    );
  }

  for (const { kind, rel } of present) {
    const source = readFileSync(resolve(root, rel), "utf8");
    const unmappable = findUnmappableSpecifiers(emittedSpecifiers(source));
    for (const spec of unmappable)
      verdicts.push(
        refuse(
          "artifact",
          "artifact-unmappable-specifier",
          `${rel} imports ${spec}, which the host import map cannot bind (§11.6)`,
          { pointer: rel },
        ),
      );
    if (unmappable.length === 0)
      verdicts.push(pass("artifact", `${kind} artifact ${rel} imports only mappable specifiers`));
  }

  verdicts.push(
    note(
      "artifact",
      "artifact-singleton-build-time",
      "duplicate-singleton detection reads the bundler's module list, so plugin-build refuses that at build time",
    ),
  );
  return verdicts;
}
