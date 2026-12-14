import type { TestProject } from "vitest/node";
import { setupRunAliasParent } from "../../../scripts/run-alias-parent.mjs";

// The full fieldd setup also builds field-native. These fixtures only need
// its socket isolation and teardown witness, even when a server is mocked.
export function setup(project: TestProject) {
  return setupRunAliasParent(
    (parent) => project.provide("socketAliasParent", parent),
    "vault fixtures",
  );
}
