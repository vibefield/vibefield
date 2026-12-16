import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SparkPalette } from "@vibefield/design-kit/spark-face";
import { vi } from "vitest";
import { colourOf } from "../src/frame/cards/press/press-colours";

/**
 * What the press's and the lamp's rows stand on: the GPU is not here, so a recording stand-in for WebGL2 holds what is
 * asked of it, and a reader over tokens.css stands in for the root.
 */

const TOKENS = readFileSync(join(process.cwd(), "../design-kit/src/tokens.css"), "utf8");

/** One theme's block of tokens.css, as written. */
export function block(theme: ":root" | ".dark"): string {
  const start = TOKENS.indexOf(`\n${theme} {`);
  return start < 0 ? "" : TOKENS.slice(start, TOKENS.indexOf("\n}", start));
}

/** A token as the root holds it, its value in its theme's block or else by day, a `var()` followed to its own. */
export function tokenIn(night: boolean): (name: string) => string {
  const read = (name: string): string => {
    const written = (css: string): string | undefined =>
      new RegExp(`\\s${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim();
    const value = (night ? written(block(".dark")) : undefined) ?? written(block(":root")) ?? "";
    const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    return alias === undefined ? value : read(alias);
  };
  return read;
}
export const tokenOf = tokenIn(false);

/** A token's colour as a shader is handed it. */
export const unitOf = (name: string): number[] =>
  (colourOf(tokenOf(name))?.rgb ?? []).map((channel) => channel / 255);

/** Periwinkle, the palette seed 29 is dealt, as the kit's engine holds it. */
export const PERIWINKLE: SparkPalette = {
  name: "Periwinkle",
  c: ["#5468ff", "#3f6ff7", "#7fb4fc", "#eef4ff", "#a9a4ff", "#c9d3ff", "#6c7bff", "#ff8fc8"],
  deep: ["#2433b8", "#3f6ff7"],
};

type Call = readonly [name: string, args: unknown[]];

/** A WebGL2 stand-in: every call is a no-op that is kept; shaders compile and programs link. */
export function fakeGl() {
  const log: Call[] = [];
  const lose = vi.fn();
  let lost = false;
  const gl = new Proxy(
    {},
    {
      get(_target, name: string) {
        if (name === "getShaderParameter" || name === "getProgramParameter") return () => true;
        if (name === "getExtension")
          return (ext: string) => (ext === "WEBGL_lose_context" ? { loseContext: lose } : null);
        if (name === "isContextLost") return () => lost;
        // a constant is its own name, so a call says which it was made with
        if (/^[A-Z_0-9]+$/.test(name)) return name;
        return (...args: unknown[]) => {
          log.push([name, args]);
          return name.startsWith("create") || name.startsWith("get") ? { name, args } : undefined;
        };
      },
    },
  ) as WebGL2RenderingContext;
  /** the GPU's process goes, and the context with it */
  const loseNow = (): void => {
    lost = true;
  };
  return { gl, log, lose, loseNow };
}
export type FakeGl = ReturnType<typeof fakeGl>;

export const countOf = (made: FakeGl | undefined, name: string): number =>
  made?.log.filter(([call]) => call === name).length ?? 0;

/** Every uniform as it last stood, by name (the stand-in's location is the `getUniformLocation` call itself). */
export function uniforms(made: FakeGl | undefined): Map<string, unknown[]> {
  const standing = new Map<string, unknown[]>();
  for (const [call, [at, ...values]] of made?.log ?? []) {
    const name = (at as { args?: unknown[] } | null)?.args?.[1];
    if (call.startsWith("uniform") && typeof name === "string")
      standing.set(
        name,
        values.map((value) => (ArrayBuffer.isView(value) ? [...(value as Float32Array)] : value)),
      );
  }
  return standing;
}

/** The fragment shader of each program linked, in order. */
export const shadersOf = (made: FakeGl | undefined): unknown[] =>
  (made?.log ?? [])
    .filter(([call]) => call === "shaderSource")
    .map(([, args]) => args[1])
    .filter((source) => String(source).includes("outColor"));

/** A byte array as one line, its kind, its length and its bytes' SHA-256, so that two pictures are compared whole and at
 * once and never a byte at a time (a press's textures are a million and more). Anything else is itself. */
export const digest = (value: unknown): unknown =>
  ArrayBuffer.isView(value)
    ? `${value.constructor.name} ${value.byteLength} ${createHash("sha256")
        .update(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
        .digest("hex")}`
    : value;

/** Every texture laid, as its upload was asked. */
export const uploadsOf = (made: FakeGl | undefined): unknown[][] =>
  (made?.log ?? []).filter(([call]) => call === "texImage2D").map(([, args]) => args);
