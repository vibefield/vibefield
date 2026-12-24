import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Track HR, 2026-11-27 (the umbrella page's spark-transcript seam, docs/agent-plane/architecture.html). The seam's
// paragraph says which of the thread's road is built and which is designed. Chat's switch to the shared view landed
// after the paragraph was written, and the page went on saying that nothing mounts the thread's port and that Chat
// draws the record; nothing held the page to the code, and a read-back found it. This holds the switch's half both
// ways: while the thread's controller (`chat/spark-thread.tsx`; ChatView until SA-7) mounts the thread's chunk the page
// says it is built, at its files, and no longer says it is designed; while it does not, the page says it is designed.
// Every file the built half names exists.

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const SRC = join(ROOT, "packages/field-app/src");
const page = readFileSync(join(ROOT, "docs/agent-plane/architecture.html"), "utf8");

/** The `#spark-transcript` section, its tags kept, its whitespace as single spaces. */
function seamSection(): string {
  const start = page.indexOf('<section id="spark-transcript">');
  const end = page.indexOf("</section>", start);
  expect(start, "architecture.html has no #spark-transcript section").toBeGreaterThanOrEqual(0);
  return page.slice(start, end).replace(/\s+/g, " ");
}

/** The section's built half and designed half: the text after each badge, to the next badge or the paragraph's end. */
function halves(): { built: string; designed: string } {
  const section = seamSection();
  const builtAt = section.indexOf('class="badge tone-built"');
  const designedAt = section.indexOf('class="badge tone-designed"', builtAt);
  expect(builtAt, "the seam's paragraph has no Built badge").toBeGreaterThanOrEqual(0);
  expect(designedAt, "the seam's paragraph has no Designed badge after Built").toBeGreaterThan(
    builtAt,
  );
  const paragraphEnd = section.indexOf("</p>", designedAt);
  // a dated correction says what the paragraph said before; it is not a claim of today
  const designed = section
    .slice(designedAt, paragraphEnd)
    .replace(/<em>\(Corrected [^)]*\)<\/em>/g, "");
  return { built: section.slice(builtAt, designedAt), designed };
}

/** Whether a file the page cites exists: a `packages/…` path from the root, any other from field-app's source. */
function cited(file: string): boolean {
  return existsSync(file.startsWith("packages/") ? join(ROOT, file) : join(SRC, file));
}

const controller = readFileSync(join(SRC, "chat/spark-thread.tsx"), "utf8");
const switched =
  /from "\.\/thread-chunk"/.test(controller) &&
  controller.includes("<ThreadConversationMount") &&
  existsSync(join(SRC, "chat/thread-chunk.tsx"));

describe("architecture.html: the spark-transcript seam says what the code does", () => {
  it("names only files that exist in its built half", () => {
    const files = [...halves().built.matchAll(/<code>([\w./-]+\.tsx?)<\/code>/g)].map(
      (m) => m[1] ?? "",
    );
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !cited(file))).toEqual([]);
  });

  it("says Chat's switch as the code stands", () => {
    const { built, designed } = halves();
    if (switched) {
      for (const file of [
        "chat/spark-thread.tsx",
        "chat/thread-chunk.tsx",
        "chat/ThreadConversation.tsx",
      ])
        expect(built, `the built half does not name ${file}`).toContain(`<code>${file}</code>`);
      expect(designed).not.toMatch(
        /Chat's switch|lazy chunk|nothing mounts the port|Chat draws the record/,
      );
    } else {
      expect(designed).toMatch(/Chat's switch/);
    }
  });
});
