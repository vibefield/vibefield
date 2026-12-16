import { runVault } from "./offline";
import { Refusal } from "./refusal";

// Recovery can fail inside a JSON parser or a filesystem call. Either
// diagnostic can contain private data or the location of a recovery key.
// A refusal of our own is one fixed word, which can be said.
const privateCommands = new Set([
  "prepare",
  "recovery-key",
  "plan-backup",
  "backup",
  "verify",
  "restore",
  "review-recovery",
  "review-peer-recovery",
]);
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
