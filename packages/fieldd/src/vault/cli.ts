import { runVault } from "./offline";

runVault(process.argv.slice(2))
  .then((value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`))
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : "Vault operation failed"}\n`);
    process.exitCode = 1;
  });
