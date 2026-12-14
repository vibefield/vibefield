import { open } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import type { ShellSimulatorControlResult, SimulatorCommand } from "@vibefield/contracts";
import { productionStills } from "../pages/broker";
import {
  folderShape,
  judgeFolder,
  mintStillName,
  pngSize,
  STILL_NAME_RANDOM_BYTES,
  stillPath,
} from "../pages/core/still-folder";
import { type SimulatorInput, simulatorKeyUsage } from "./simulator-input";

type Screenshot = Extract<SimulatorCommand, { action: "simulator_screenshot" }>;
type Gesture = Exclude<SimulatorCommand, Screenshot | { action: "simulator_status" }>;

// Physical US keyboard positions, shared with the desk's HID translation. Text is preflighted
// in full before sending anything. No pasteboard, IME changes, shell arguments or input logging.
const positions = [
  ["Digit1", "1!"],
  ["Digit2", "2@"],
  ["Digit3", "3#"],
  ["Digit4", "4$"],
  ["Digit5", "5%"],
  ["Digit6", "6^"],
  ["Digit7", "7&"],
  ["Digit8", "8*"],
  ["Digit9", "9("],
  ["Digit0", "0)"],
  ["Minus", "-_"],
  ["Equal", "=+"],
  ["BracketLeft", "[{"],
  ["BracketRight", "]}"],
  ["Backslash", "\\|"],
  ["Semicolon", ";:"],
  ["Quote", "'\""],
  ["Backquote", "\u0060~"],
  ["Comma", ",<"],
  ["Period", ".>"],
  ["Slash", "/?"],
  ["Space", " "],
] as const;

function stroke(char: string) {
  const position = positions.find(([, pair]) => pair.includes(char));
  const code = position?.[0] ?? `Key${char.toUpperCase()}`;
  const usage = simulatorKeyUsage(code);
  if (usage === undefined) throw new Error("Unsupported iPhone keyboard input");
  return { usage, shift: position ? char === position[1][1] : char !== char.toLowerCase() };
}

/** The only asynchronous gap with a contact down is a gesture. Abort releases it
 * synchronously, before the user's first input. A stale timer never releases a user's touch. */
export async function sendSimulatorGesture(
  command: Gesture,
  send: (event: SimulatorInput) => void,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const key = (usage: number, down: boolean) => send({ kind: "key", usage, down });
  if (command.action === "simulator_press") {
    if (command.key === "Home") return send({ kind: "home" });
    const usage = simulatorKeyUsage(command.key);
    if (usage === undefined) throw new Error("Unsupported iPhone key");
    key(usage, true);
    key(usage, false);
    return;
  }
  if (command.action === "simulator_type") {
    const strokes = Array.from(command.text, stroke);
    const shiftUsage = simulatorKeyUsage("ShiftLeft")!;
    for (const { usage, shift } of strokes) {
      signal.throwIfAborted();
      if (shift) key(shiftUsage, true);
      key(usage, true);
      key(usage, false);
      if (shift) key(shiftUsage, false);
      await wait(18, undefined, { signal });
    }
    return;
  }
  const tap = command.action === "simulator_tap";
  const x = tap ? command.x : command.fromX;
  const y = tap ? command.y : command.fromY;
  const duration = command.durationMs ?? (tap ? 65 : 300);
  const steps = tap ? 1 : Math.ceil(duration / 16);
  send({ kind: "touch", phase: "down", x, y });
  for (let i = 1; i <= steps; i++) {
    await wait(duration / steps, undefined, { signal });
    signal.throwIfAborted();
    send({
      kind: "touch",
      phase: i === steps ? "up" : "move",
      x: tap ? x : x + (command.toX - x) * (i / steps),
      y: tap ? y : y + (command.toY - y) * (i / steps),
    });
  }
}

/** Use the same folder policy and random names as browser_screenshot. Only a checked PNG
 * travels to disk and only its metadata leaves main. Never overwrite an existing file. */
export async function simulatorScreenshot(
  command: Screenshot,
  capture: () => Promise<Buffer>,
  check: () => void,
): Promise<ShellSimulatorControlResult> {
  const disk = productionStills();
  const folder = folderShape(command.folder);
  if (!folder.ok) return { result: "refused", fact: "unavailable" };
  const privateFolder = async () => {
    const parts = [];
    for (const path of folder.prefixes) {
      const part = await disk.lstat(path);
      if (!part) return false;
      parts.push(part);
    }
    return judgeFolder(parts, disk.uid).ok;
  };
  if (!(await privateFolder())) return { result: "refused", fact: "unavailable" };
  check();
  const data = await capture();
  check();
  if (data.length > command.budget) return { result: "refused", fact: "limit" };
  const size = pngSize(data);
  if (!size || size.width > 16384 || size.height > 16384)
    return { result: "refused", fact: "unavailable" };
  // simctl can take several seconds. Check the folder again before creating a file.
  if (!(await privateFolder())) return { result: "refused", fact: "unavailable" };
  check();
  const file = stillPath(command.folder, mintStillName(disk.random(STILL_NAME_RANDOM_BYTES)));
  const handle = await open(file, "wx", 0o600);
  try {
    try {
      check();
      await handle.writeFile(data);
    } finally {
      await handle.close();
    }
    check();
    return { result: "screenshot", file, mime: "image/png", bytes: data.length, ...size };
  } catch (error) {
    await disk.remove(file);
    throw error;
  }
}
