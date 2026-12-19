import { runVault } from "./offline";
import { Refusal } from "./refusal";

// What reads a person's own files can fail inside a JSON parser or a filesystem call, and either diagnostic can hold
// what was read or where it is. A refusal of our own is one fixed word, which can be said.
const privateCommands = new Set(["prepare", "export", "import-check", "import"]);
const args = process.argv.slice(2);
runVault(args)
  .then((value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`))
  .catch((error) => {
    if (privateCommands.has(args[0] ?? "")) {
      process.stderr.write(
        "Private vault operation failed. Check the inputs and storage access.\n" +
          (error instanceof Refusal ? `Reason: ${error.reason}\n` : ""),
      );
    } else {
      process.stderr.write(
        `${error instanceof Error ? error.message : "Vault operation failed"}\n`,
      );
    }
    process.exitCode = 1;
  });
