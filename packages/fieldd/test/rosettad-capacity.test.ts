import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import { HistoryCapacity } from "../src/rosettad-capacity";

function fixture() {
  const stdin = new PassThrough();
  let reply = "";
  stdin.on("data", (data) => {
    reply += data.toString();
  });
  const proc = Object.assign(new EventEmitter(), { stdin });
  const failed = vi.fn();
  const held = new Set<number>();
  let attached = true;
  const reserve = vi.fn((bytes: number) => {
    if (bytes > 100 * 1024 * 1024) throw new Error("private profile path");
    held.add(bytes);
    return () => {
      held.delete(bytes);
    };
  });
  const channel = new HistoryCapacity(
    proc as unknown as ChildProcess,
    () => {
      if (!attached) throw new Error("detached");
    },
    reserve,
    failed,
  );
  return {
    channel,
    proc,
    held,
    reserve,
    failed,
    reply: () => reply,
    detach: () => {
      attached = false;
    },
  };
}
const hello = "@vf-capacity/2 1 67108864\n";

it("checks reservation sequence and lifetime independently of JSON readiness", () => {
  const { channel, proc, held, reply, failed } = fixture();
  channel.accept('clock: wall_ms=1797\n{"event":"clock","wallMs":1797}\n' + hello.slice(0, 7));
  expect(channel.confirmed()).toBe(false);
  channel.accept(hello.slice(7) + '{"event":"ready"}\n@vf-capacity/2 2 8388608\n');
  expect(channel.confirmed()).toBe(true);
  expect([...held]).toEqual([67108864, 8388608]);
  expect(reply()).toBe("allow 1\nallow 2\n");
  channel.accept("@vf-capacity/2 3 0 2\n");
  expect([...held]).toEqual([67108864]);
  expect(failed).not.toHaveBeenCalled();
  proc.emit("exit");
  proc.emit("close");
  expect(held.size).toBe(0);
  channel.accept("@vf-capacity/2 4 8388608\n");
  expect(held.size).toBe(0);
});

it("rejects a ready event that precedes a handshake in the same chunk", () => {
  const { channel, failed, held } = fixture();
  channel.accept('{"event":"ready","vault_capacity":1}\n' + hello);
  expect(channel.confirmed()).toBe(false);
  expect(failed).toHaveBeenCalledTimes(1);
  expect(held.size).toBe(0);
});

it.each([
  "1 0",
  "3 0",
  "2 -4",
  "2 0 1",
  "2 0 7",
  "2 0 2 2",
  "2 0.5",
  "2 999999999999999999",
  "2 134217728",
  "2 0 99",
])("rejects replay, malformed grants and denied growth: %s", (request) => {
  const { channel, proc, held, failed, reply } = fixture();
  channel.accept(hello + "@vf-capacity/2 " + request + "\n");
  expect(channel.confirmed()).toBe(false);
  expect(failed).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(failed.mock.calls)).not.toContain("private profile path");
  expect(reply()).toBe("allow 1\ndeny\n");
  expect(held.size).toBe(1);
  proc.emit("close");
  expect(held.size).toBe(0);
});

it("refuses old epoch heartbeats even when no additional capacity is requested", () => {
  const { channel, held, proc, detach, reply, failed } = fixture();
  channel.accept(hello);
  detach();
  channel.accept("@vf-capacity/2 2 0\n");
  expect(reply()).toBe("allow 1\ndeny\n");
  expect(failed).toHaveBeenCalledTimes(1);
  expect(held.size).toBe(1);
  proc.emit("exit");
  expect(held.size).toBe(0);
});

it("binds the startup charge to exactly one newly spawned process", () => {
  const expired = fixture(),
    next = fixture();
  expired.channel.accept(hello);
  next.channel.accept(hello);
  expired.proc.emit("exit");
  expect(next.held.size).toBe(1);
  next.proc.emit("close");
  expect(next.held.size).toBe(0);
});

it("continues releasing other grants after one drive-loss settlement throws", () => {
  const { channel, held, proc, reserve } = fixture();
  reserve.mockImplementationOnce(() => () => {
    throw new Error("journal unreachable");
  });
  channel.accept(hello + "@vf-capacity/2 2 8388608\n");
  expect(held.size).toBe(1);
  expect(() => proc.emit("exit")).not.toThrow();
  expect(held.size).toBe(0);
});

it("refuses the pre-SQLite-admission worker before its first write grant", () => {
  const { channel, reserve, failed, reply } = fixture();
  channel.accept("@vf-capacity/1 1 67108864\n");
  expect(failed).toHaveBeenCalledOnce();
  expect(reserve).not.toHaveBeenCalled();
  expect(reply()).toBe("deny\n");
  expect(channel.confirmed()).toBe(false);
});
