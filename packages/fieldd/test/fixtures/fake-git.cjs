// A native executable for the observer and stalled-cleanup rows. The fixture's
// directory holds its state. No environment values are written to the log.
const { appendFileSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { spawnSync } = require("node:child_process");
const dir = dirname(process.execPath);
const config = JSON.parse(readFileSync(join(dir, "fake-git.json"), "utf8"));
if (config.stallMs) {
  appendFileSync(join(dir, "pids"), `${process.pid}\n`);
  setTimeout(() => process.exit(0), config.stallMs);
} else {
  const calls = join(dir, "calls");
  const temp = join(calls, `.${process.pid}`);
  const args = process.argv.slice(2);
  const names = Object.keys(process.env).map((k) => `NAME\t${k.toUpperCase()}`);
  writeFileSync(temp, [["CALL", ...args].join("\t"), ...names, ""].join("\n"));
  renameSync(temp, join(calls, String(process.pid)));
  const git = spawnSync(config.git, args, { stdio: "inherit", windowsHide: true });
  if (git.error) throw git.error;
  process.exitCode = git.status ?? 1;
}
