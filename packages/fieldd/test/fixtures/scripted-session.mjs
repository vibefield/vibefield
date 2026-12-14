// The scripted agent on ConPTY. Report the exact environment received, then
// keep the PTY input, with the same interrupt modes as the shell fixture.
import { appendFileSync, existsSync, renameSync, writeFileSync } from "node:fs";

const mode = process.argv[2];
const out = process.env.SCRIPTED_ENV_OUT;
const typed = process.env.SCRIPTED_TYPED_OUT;
if (mode === "exit") process.exit(0);
if (!["record", "ignore", "release"].includes(mode)) throw new Error("Unknown scripted program");

let ignoresInterrupt = mode !== "record";
process.stdin.setRawMode(true);
process.stdin.on("data", (bytes) => {
  const input = Buffer.alloc(bytes.length);
  let at = 0;
  for (const byte of bytes) {
    if (byte === 3) {
      if (!ignoresInterrupt) {
        if (at) appendFileSync(typed, input.subarray(0, at));
        process.exit(130);
      }
    } else {
      input[at++] = byte === 13 ? 10 : byte;
    }
  }
  if (at) appendFileSync(typed, input.subarray(0, at));
});
writeFileSync(typed, "");
if (mode === "record") {
  writeFileSync(
    `${out}.part`,
    `${Object.entries(process.env)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n")}\n`,
  );
  renameSync(`${out}.part`, out);
} else {
  writeFileSync(`${out}.trapped`, "");
}
if (mode === "release") {
  while (!existsSync(`${out}.release`)) await new Promise((resolve) => setTimeout(resolve, 50));
  ignoresInterrupt = false;
}
writeFileSync(`${typed}.ready`, String(process.pid));
