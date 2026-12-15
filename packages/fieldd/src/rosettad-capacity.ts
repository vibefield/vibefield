import type { ChildProcess } from "node:child_process";

export type ReserveHistory = (peak: number) => () => void;
const prefix = "@vf-capacity/1 ";
const startup = 64 * 1024 * 1024;
const MAX_OUTSTANDING = 256;
const MAX_RECORD = 8192;

/** Every spawn has a new pair of pipes and a private sequence namespace.
 * No bearer, path, profile, or vault identifier crosses this channel. Never
 * release the last grants on a signal, pipe error, or shutdown timeout. */
export class HistoryCapacity {
  private sequence = 0;
  private partial = "";
  private disposed = false;
  private denied = false;
  private readonly held = new Map<number, () => void>();
  constructor(
    private readonly proc: ChildProcess,
    private readonly check: () => void,
    private readonly reserve: ReserveHistory,
    private readonly fail: (detail: string) => void,
  ) {
    proc.stdin?.on("error", () => this.reject());
    proc.once("exit", () => this.dispose());
    proc.once("close", () => this.dispose());
  }
  confirmed() {
    return this.sequence > 0 && !this.denied;
  }
  private reject() {
    if (this.disposed || this.denied) return;
    this.denied = true;
    // A child waiting for its next grant cannot drain on a Windows stop
    // message alone. Wake it with a terminal response before termination.
    try {
      if (this.proc.stdin?.writable) this.proc.stdin.write("deny\n");
    } catch {
      // A broken pipe is already terminal. Still initiate shutdown.
    }
    this.fail(
      "History could not verify its storage or reserve free space. Check the drive before retrying.",
    );
  }
  private retire(id: number) {
    const release = this.held.get(id);
    if (!release) throw new Error("Unknown History reservation");
    this.held.delete(id);
    release();
  }
  private dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of this.held.keys()) {
      try {
        this.retire(id);
      } catch {
        /* A lost drive retains the journal charge for offline reconciliation. */
      }
    }
  }
  /** Parse only bounded private records, including records fragmented or
   * joined by Node's pipe. Existing JSON reports keep their normal parser. */
  accept(chunk: string) {
    if (this.denied || this.disposed) return;
    try {
      this.partial += chunk;
      let end = this.partial.indexOf("\n");
      while (end !== -1) {
        const line = this.partial.slice(0, end).trimEnd();
        this.partial = this.partial.slice(end + 1);
        if (line.startsWith("@vf-capacity")) this.request(line);
        else if (!this.sequence && line.trim() && !/^clock: wall_ms=\d+$/.test(line)) {
          // serve emits a clock anchor and its JSON event before opening
          // storage. Rebuild starts directly with the first request.
          if (line.length > MAX_RECORD || JSON.parse(line)?.event !== "clock")
            throw new Error("Missing History capacity handshake");
        }
        end = this.partial.indexOf("\n");
      }
      if (this.partial.length > MAX_RECORD) {
        if (!this.sequence || this.partial.startsWith("@vf-capacity"))
          throw new Error("Oversized History capacity request");
        // Discard a long JSON progress report until its newline. A suffix
        // of non-protocol output must never turn into a grant request.
        this.partial = "...";
      }
    } catch {
      this.reject();
    }
  }
  private request(line: string) {
    if (!line.startsWith(prefix) || line.length > MAX_RECORD)
      throw new Error("Bad History capacity request");
    const fields = line.slice(prefix.length).split(" ");
    if (
      fields.length < 2 ||
      fields.length > MAX_OUTSTANDING + 2 ||
      fields.some(
        (value) => !/^(0|[1-9]\d{0,15})$/.test(value) || !Number.isSafeInteger(Number(value)),
      )
    )
      throw new Error("Invalid History capacity amounts");
    const [id, bytes, ...retire] = fields.map(Number);
    if (
      !id ||
      id !== this.sequence + 1 ||
      bytes === undefined ||
      (id === 1 && bytes !== startup) ||
      new Set(retire).size !== retire.length ||
      retire.some((key) => key === 1 || !this.held.has(key))
    )
      throw new Error("Invalid History capacity sequence");
    this.check();
    for (const key of retire) this.retire(key);
    if (bytes) {
      if (this.held.size >= MAX_OUTSTANDING) throw new Error("Too many History reservations");
      this.held.set(id, this.reserve(bytes));
    }
    this.check();
    this.sequence = id;
    if (!this.proc.stdin?.writable) throw new Error("History capacity pipe closed");
    this.proc.stdin.write("allow " + id + "\n");
  }
}
