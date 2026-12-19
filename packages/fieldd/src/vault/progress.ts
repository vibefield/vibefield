import { AsyncLocalStorage } from "node:async_hooks";

// WHAT THE WORKER SAYS WHILE IT WORKS, AND HOW IT IS TOLD TO STOP (2026-12-19). A move, an export and an import read and
// write every byte of a vault, and a person watches them: so each says which step it is in and how many bytes of it are
// done, and each asks between two files whether it was told to stop. The desktop's worker writes that as lines and
// hears the stop on its input (`lines`). Everything else that runs these operations says nothing and is never stopped.

/** Reading what will be copied · copying · checking every file of the copy · making the copy the one in use. */
export type Step = "reading" | "copying" | "checking" | "switching";
export type Progress = { step: Step; done?: number; total?: number };

export interface Said {
  /** A step begins. `total`: its bytes, where they are known before it starts. */
  step(step: Step, total?: number): void;
  /** Bytes of this step done since the last call. */
  add(bytes: number): void;
  /** Asked between two files, never inside one. Throws `Stopped` once the person asked to stop, until the switch. */
  check(): void;
}

/** The person stopped the operation. What it made is removed by the operation itself, and nothing else changed. */
export class Stopped extends Error {
  constructor() {
    super("The operation was stopped");
  }
}

const silent: Said = { step() {}, add() {}, check() {} };
const current = new AsyncLocalStorage<Said>();

/** Who the running operation speaks to. */
export const said = (): Said => current.getStore() ?? silent;
/** `work`, with everything it runs speaking to `to`. */
export const speaking = <T>(to: Said, work: () => Promise<T>): Promise<T> => current.run(to, work);
/** `work`, saying nothing and never stopped: what an operation still does once it can no longer be stopped. */
export const quietly = <T>(work: () => Promise<T>): Promise<T> => current.run(silent, work);

/** A count of a step's bytes as a stream passes: each chunk is said as it goes by. */
export async function* counted<T extends Uint8Array>(chunks: AsyncIterable<T>): AsyncGenerator<T> {
  const to = said();
  for await (const chunk of chunks) {
    to.add(chunk.length);
    yield chunk;
  }
}

/** One line a step, and one more each time another hundredth of it is done: never more than a hundred and two lines a
 * step, whatever the number of files. `stop()` is the person's Cancel. From the switch on it changes nothing: the copy
 * is becoming the one in use, and half of that is no state to leave. */
export function lines(write: (progress: Progress) => void): Said & { stop(): void } {
  let step: Step | undefined;
  let done = 0;
  let total: number | undefined;
  let told = -1;
  let stopped = false;
  function tell() {
    if (step === undefined) return;
    write({ step, ...(total === undefined ? {} : { done: Math.min(done, total), total }) });
  }
  return {
    step(next, bytes) {
      step = next;
      done = 0;
      total = bytes;
      told = 0;
      tell();
    },
    add(bytes) {
      done += bytes;
      if (total === undefined || total <= 0) return;
      const hundredth = Math.floor((Math.min(done, total) * 100) / total);
      if (hundredth === told) return;
      told = hundredth;
      tell();
    },
    check() {
      if (stopped && step !== "switching") throw new Stopped();
    },
    stop() {
      stopped = true;
    },
  };
}
