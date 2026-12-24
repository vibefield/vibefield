import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { METHODS } from "../src/methods";
import { SPARK_PINS_MAX, SPARK_PINS_RESOURCE } from "../src/registries";

// HR (2026-11-27, S16 items 1, 2, 7, 8; S17; S18) — the doors page (`docs/agent-plane/api.html`) names History's
// four new doors, each in a catalogue row that says the scope, the idempotence and the locality METHODS gives it, and
// the transcript wire's spine and streamed reply. The doors were in the registry before the page named them, and a
// read-back of the page found it; these rows hold the page to the registry for the doors this track added.

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PAGE = readFileSync(join(REPO, "docs", "agent-plane", "api.html"), "utf8");

/** The catalogue row whose route cell is `method`, from its `<tr>` to its `</tr>`. */
function rowOf(method: string): string | undefined {
  const cell = `<span class="route">${method}</span>`;
  const at = PAGE.indexOf(cell);
  if (at < 0 || PAGE.indexOf(cell, at + cell.length) >= 0) return undefined;
  const start = PAGE.lastIndexOf("<tr>", at);
  const end = PAGE.indexOf("</tr>", at);
  return start < 0 || end < 0 ? undefined : PAGE.slice(start, end);
}

const HISTORY_DOORS = [
  "index.bulks",
  "index.bulks.clear",
  "compose.sparks.history",
  "compose.sparks.history.clear",
] as const;

describe("the doors page names History's doors as the registry declares them", () => {
  for (const method of HISTORY_DOORS) {
    it(method, () => {
      const def = METHODS.find((m) => m.method === method);
      expect(def, `${method} is not in METHODS`).toBeDefined();
      const row = rowOf(method);
      expect(row, `api.html has no single catalogue row for ${method}`).toBeDefined();
      expect(row).toContain(`<code>${def?.scope}</code>`);
      expect(row).toContain(`<code>${def?.locality}</code>`);
      expect(row).toContain(def?.idempotent ? "<p>yes</p>" : "<strong>no</strong>");
    });
  }
});

// 2026-12-22 — what sessions used, and what stands in a running one's context
// window, held to the registry the same way.
describe("the doors page names agent.spend and agent.context as the registry declares them", () => {
  for (const method of ["agent.spend", "agent.context"]) {
    it(method, () => {
      const def = METHODS.find((m) => m.method === method);
      const row = rowOf(method);
      expect(row, `api.html has no single catalogue row for ${method}`).toBeDefined();
      expect(row).toContain(`<code>${def?.scope}</code>`);
      expect(row).toContain(`<code>${def?.locality}</code>`);
      expect(row).toContain("<p>yes</p>");
    });
  }
});

// PB-1 and PB-2 (track PB, 2026-12-03) — the published apps' versions doors and Share's doors, held to the registry the
// same way; and the agents' five artifacts rows, each named once in the tool door's table.
const PUBLISH_DOORS = [
  "artifact.versions",
  "artifact.version.show",
  "artifact.version.drop",
  "artifact.version.dropOlder",
  "artifact.share.open",
  "artifact.share.close",
  "artifact.share.state",
  "artifact.share.subscribe",
] as const;

describe("the doors page names the published apps' doors as the registry declares them", () => {
  for (const method of PUBLISH_DOORS) {
    it(method, () => {
      const def = METHODS.find((m) => m.method === method);
      expect(def, `${method} is not in METHODS`).toBeDefined();
      const row = rowOf(method);
      expect(row, `api.html has no single catalogue row for ${method}`).toBeDefined();
      expect(row).toContain(`<code>${def?.scope}</code>`);
      expect(row).toContain(`<code>${def?.locality}</code>`);
      expect(row).toContain(def?.idempotent ? "<p>yes</p>" : "<strong>no</strong>");
    });
  }
  for (const tool of [
    "artifacts_list",
    "artifact_preview",
    "app_publish",
    "app_update",
    "artifact_unpublish",
    "page_publish",
    "page_update",
  ]) {
    it(`the tool door names ${tool} in the artifacts family`, () => {
      expect(rowOf(tool)).toContain("<code>artifacts</code>");
    });
  }
});

// Settings → Storage's doors (2026-12-19), held to the registry the same way.
const STORAGE_DOORS = [
  "storage.capacity",
  "storage.usage",
  "storage.detail",
  "storage.cache.clear",
] as const;

describe("the doors page names Storage's doors as the registry declares them", () => {
  for (const method of STORAGE_DOORS) {
    it(method, () => {
      const def = METHODS.find((m) => m.method === method);
      expect(def, `${method} is not in METHODS`).toBeDefined();
      const row = rowOf(method);
      expect(row, `api.html has no single catalogue row for ${method}`).toBeDefined();
      expect(row).toContain(`<code>${def?.scope}</code>`);
      expect(row).toContain(`<code>${def?.locality}</code>`);
      expect(row).toContain(def?.idempotent ? "<p>yes</p>" : "<strong>no</strong>");
    });
  }
});

// SA-1 (2026-12-24) — a spark's pin, and a desktop's sparks as they change, held to the registry the same way.
const PIN_DOORS = ["compose.sparks.pin", "compose.sparks.subscribe"] as const;

describe("the doors page names a spark's pin and the sparks' stream as the registry declares them", () => {
  for (const method of PIN_DOORS) {
    it(method, () => {
      const def = METHODS.find((m) => m.method === method);
      expect(def, `${method} is not in METHODS`).toBeDefined();
      const row = rowOf(method);
      expect(row, `api.html has no single catalogue row for ${method}`).toBeDefined();
      expect(row).toContain(`<code>${def?.scope}</code>`);
      expect(row).toContain(`<code>${def?.locality}</code>`);
      expect(row).toContain(def?.idempotent ? "<p>yes</p>" : "<strong>no</strong>");
    });
  }

  it("says how a sixth pin is refused: by its kind, what ran out, and the limit", () => {
    const row = rowOf("compose.sparks.pin");
    expect(row).toContain(`<code>SPARK_PINS_MAX</code> (${SPARK_PINS_MAX})`);
    expect(row).toContain(
      `<code>RESOURCE_EXHAUSTED {resource: "${SPARK_PINS_RESOURCE}", limit}</code>`,
    );
  });
});

describe("the doors page describes the spine and the streamed reply on the transcript wire", () => {
  const wire = PAGE.slice(PAGE.indexOf('<section id="spark-transcript">'));
  const section = wire.slice(0, wire.indexOf("</section>"));

  it("names the session line and the ticket's spine (S17)", () => {
    expect(section).toContain('kind: "session"');
    expect(section).toContain("spine: true");
  });

  it("lists both frames of a streamed reply (S18)", () => {
    expect(section).toContain("<tr><td><code>partial</code></td>");
    expect(section).toContain("<tr><td><code>partial-clear</code></td>");
    expect(section).toContain("PARTIAL_FLOOR_MS");
  });
});
