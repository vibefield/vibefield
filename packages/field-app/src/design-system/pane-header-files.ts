import type { FileSource } from "@vibefield/rosetta-room";

// THE FILES THE PANE HEADER'S DECK NAMES (`pane-header-fixtures.ts`), by their paths, for the viewer a row opens one in. The
// one of its own that has no words here, MEMORY.md, shows what the viewer says of a file that is gone.

const FIGMA_SKILLS = ["figma-use", "figma-swiftui", "figma-generate-design", "figma-code-connect"];

const FILES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    FIGMA_SKILLS.map((name) => [
      `/Users/kai/.claude/plugins/figma/skills/${name}/SKILL.md`,
      `---
name: ${name}
description: One of the skills that come with the Figma plugin
---

# ${name}

Read the file first, and say what you will change before you change it.
`,
    ]),
  ),
  "/Users/kai/code/vibe-field/CLAUDE.md": `# vibe-field

One window for many agents at once: every terminal, every board, every past session.

## Commands

- \`pnpm dev\` starts the app and reloads what you change
- \`pnpm test\` runs the tests of what you touched
- \`pnpm verify\` is the gate. Run it before every commit

## Rules

- A shape that goes over the wire is a schema in \`packages/contracts\`, first
- Read \`DESIGN.md\` before any UI. A colour is a token, never a hex
- A fix comes with a test that failed before it

## Style

Biome formats TypeScript: double quotes, two spaces, 100 columns. Rust is \`cargo fmt\`.
`,
  "/Users/kai/.claude/CLAUDE.md": `# How I work

- Ask before you delete anything
- Say what you did not check
`,
  "/Users/kai/.claude/skills/release-notes/SKILL.md": `---
name: release-notes
description: Write a release's notes from its commits, for the people who use the app
---

# Release notes

Say what changed for the person who uses the app, not for the one who built it.

1. Read the commits since the last tag: \`git log --oneline v1.8.0..HEAD\`
2. Leave out what nobody can see: refactors, tests, build files
3. Put the rest under **New**, **Better** and **Fixed**
4. One line each, in plain words, the most useful first

## Never

- Promise what no commit shows
- Name a person, a ticket or a branch
`,
};

export const HEADER_FILES: FileSource = {
  async read({ path }) {
    const words = path === null ? undefined : FILES[path];
    if (words === undefined) throw new Error("There is no file at this path.");
    return new TextEncoder().encode(words);
  },
};
