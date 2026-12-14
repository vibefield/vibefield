// Native keychain test double. Only the test-owned directory is used.
const { writeFileSync, readFileSync, appendFileSync, existsSync } = require("node:fs");
const { dirname, join } = require("node:path");
const here = dirname(process.execPath);
const args = process.argv.slice(2);
writeFileSync(join(here, "args"), `${args.join("\n")}\n`);
writeFileSync(
  join(here, "env"),
  Object.entries(process.env)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n"),
);
writeFileSync(join(here, "stdin"), readFileSync(0));
appendFileSync(join(here, "calls"), `${args[0]}\n`);
const config = join(here, "mode");
const mode = existsSync(config) ? readFileSync(config, "utf8") : "";
if (mode === "refuse") process.exitCode = 51;
else if (args[0] === "find-generic-password") {
  if (mode === "absent") process.exitCode = 44;
  else if (mode === "slow") setTimeout(() => {}, 3000);
  else process.stdout.write("stub-answer\n");
}
