// CP-5c (2026-12-22) — a run's HELPER: what an agent that keeps its tool servers outside its terminal starts beside
// them (an app-server of its own). A real process, a child of whoever started it, because the floor names a caller by
// the kernel's word alone. A test drives it over one control socket (argv[2]), a JSON line each way:
//   open {server, shell}           start the briefing's bridge below this process, or below a shell of its own (what a
//                                  command the agent runs is), and say `initialize`; answers its number and what it said
//   ask  {bridge, method, params}  one request over an opened bridge; answers its result or its error. It carries the
//                                  stateless protocol's `_meta`, so a door that outlived the fieldd which heard its
//                                  handshake is refused for who it is, never for its protocol
//   left {control}                 start another of these below this one, in a session of its own: what a command the
//                                  agent ran can leave behind it
// Its bridges end with it, because their stdin closes. It ends itself once the test's connection closes, so a row that
// failed, or a run that was killed, leaves none behind.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
/** How long it waits for the test to connect before it ends by itself. */
const LONELY_MS = 30_000;
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};

const bridges = [];

function start({ server, shell }) {
  // the shell stays between: with a command after it, `sh -c` cannot exec the bridge in its own place
  const [command, args] = shell
    ? ["/bin/sh", ["-c", '"$0" "$@"; exit $?', server.command, ...server.args]]
    : [server.command, server.args];
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map();
  let nextId = 0;
  child.stdin.on("error", () => undefined);
  child.once("error", (error) => settle({ error: { message: error.message } }));
  child.once("exit", () => settle({ error: { message: "the bridge ended" } }));
  function settle(answer) {
    for (const resolve of waiting.values()) resolve(answer);
    waiting.clear();
  }
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id, result, error } = JSON.parse(line);
    waiting.get(id)?.(error === undefined ? { result } : { error });
    waiting.delete(id);
  });
  const send = (message) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  return {
    ask(method, params = {}) {
      if (child.exitCode !== null || child.signalCode !== null)
        return Promise.resolve({ error: { message: "the bridge ended" } });
      const id = ++nextId;
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        send({ id, method, params });
      });
    },
    tell: (method) => send({ method }),
  };
}

const verbs = {
  async open(params) {
    const bridge = start(params);
    const said = await bridge.ask("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "run-helper", version: "1" },
    });
    bridge.tell("notifications/initialized");
    bridges.push(bridge);
    return { bridge: bridges.length - 1, ...said };
  },
  ask: ({ bridge, method, params }) => bridges[bridge].ask(method, { ...params, _meta: META }),
  async left({ control }) {
    const child = spawn(process.execPath, [SELF, control], { detached: true, stdio: "ignore" });
    child.unref();
    return { pid: child.pid };
  },
};

const lonely = setTimeout(() => process.exit(1), LONELY_MS);
createServer((socket) => {
  clearTimeout(lonely);
  socket.on("error", () => undefined);
  socket.on("close", () => process.exit(0));
  createInterface({ input: socket }).on("line", async (line) => {
    const { id, verb, params } = JSON.parse(line);
    socket.write(`${JSON.stringify({ id, answer: await verbs[verb](params) })}\n`);
  });
}).listen(process.argv[2]);
