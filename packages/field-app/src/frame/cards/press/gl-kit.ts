import { PAPER_TEX, paperTexture } from "@vibecook/ice/desk/kit";
import type { BackPrints, PressSurface } from "./back-print";
import type { Rgb } from "./press-colours";
import { CARD_DESIGN, LAMP_COLOUR, PRESS, type SurfaceSize } from "./press-numbers";

/**
 * WHAT THE PRESS AND THE LAMP ASK OF WebGL2 (DESIGN.md §5 "the press", "The lamp, live"): the one quad both draw and a
 * program to shade it, a texture laid in a unit, the desk's own paper, and the light both draw in (the press's numbers,
 * handed to `light-glsl.ts`'s uniforms). The press prints with them and lets its context go; a held card's lamp draws with
 * them while the card is up.
 */

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (s === null) throw new Error("WebGL2 made no shader for the hand's cards");
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  return s;
}

/** The one quad every ground is drawn on, over the whole surface: `vUV` runs from its top left. */
const QUAD_VS = `#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

function linkProgram(gl: WebGL2RenderingContext, fs: string): WebGLProgram {
  const p = gl.createProgram();
  if (p === null) throw new Error("WebGL2 made no program for the hand's cards");
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, QUAD_VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(p) ?? "program");
  return p;
}

function bindQuad(gl: WebGL2RenderingContext, prog: WebGLProgram): void {
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
}

const LINKED = new WeakMap<WebGL2RenderingContext, Map<string, WebGLProgram>>();

/** The program that shades the quad with `fs`, in use: linked once a context, however many prints it makes. It throws
 * what the compiler said. */
export function quadProgram(gl: WebGL2RenderingContext, fs: string): WebGLProgram {
  const linked = LINKED.get(gl) ?? new Map<string, WebGLProgram>();
  LINKED.set(gl, linked);
  const prog = linked.get(fs) ?? linkProgram(gl, fs);
  linked.set(fs, prog);
  // Item 596 (2026-11-20): WebGL's own `useProgram`, not a React hook (the hook rule is item 620's)
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's own call, not a hook
  gl.useProgram(prog);
  bindQuad(gl, prog);
  return prog;
}

/** The quad drawn, over the whole surface. */
export function drawQuad(gl: WebGL2RenderingContext): void {
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

/** Draws the quad for a side turned: `frame` is where its right, its down and its normal point (`frameOf`). */
export type DrawTurned = (frame: readonly number[]) => void;

/** What draws the program in use for a side's frame, its `uFrame`. */
export function turnedQuad(gl: WebGL2RenderingContext, u: UniformOf): DrawTurned {
  const frameAt = u("uFrame");
  const turned = new Float32Array(9);
  return (frame) => {
    turned.set(frame);
    gl.uniformMatrix3fv(frameAt, false, turned);
    drawQuad(gl);
  };
}

/** A square of bytes (the desk's paper), a painted surface (a back's print), or nothing (an empty slot). */
export type TextureSource =
  | { readonly bytes: Uint8Array; readonly size: number }
  | PressSurface
  | null;

/** `source` laid in texture unit `unit`, in the texture that stands there if one does: bytes are mipmapped, a surface is
 * read as it is, nothing is one clear pixel. */
export function bindTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  source: TextureSource,
  repeat: boolean,
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  const standing = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
  if (standing === null) gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (source === null) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  } else if ("bytes" in source) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      source.size,
      source.size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source.bytes,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
  }
}

let PAPER: Uint8Array | null = null;

/** The desk's own page: ICE's paper at its own seed, the one its notebook and calendar bake. Made once. */
export function deskPaper(): { readonly bytes: Uint8Array; readonly size: number } {
  PAPER ??= paperTexture();
  return { bytes: PAPER, size: PAPER_TEX };
}

/** What a side is lit as: in which light, on which paper, over a surface of which size. */
export interface LightSpec extends SurfaceSize {
  readonly night: boolean;
  /** the side's paper */
  readonly paper: Rgb;
  /** a picture's paper: smooth and glossy, with no weave */
  readonly glossy: boolean;
}

/** Where a program's uniforms stand, by name: null for one it does not read, which WebGL then leaves alone. */
export type UniformOf = (name: string) => WebGLUniformLocation | null;

/**
 * The light, set on `prog`: the desk's paper in unit 0, the card's size, its paper's colour, and the press's numbers for
 * the lamp, the room, the weave, the varnish and the cut edge. It answers the program's uniform reader, for what a caller
 * sets beside them.
 */
export function setLight(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  spec: LightSpec,
): UniformOf {
  const u: UniformOf = (name) => gl.getUniformLocation(prog, name);
  const varnish = spec.glossy ? PRESS.glossy : PRESS.varnish;
  bindTexture(gl, 0, deskPaper(), true);
  gl.viewport(0, 0, spec.width, spec.height);
  gl.uniform1i(u("uPaper"), 0);
  gl.uniform2f(u("uSize"), CARD_DESIGN.width, CARD_DESIGN.height);
  gl.uniform1f(u("uRadius"), PRESS.corner);
  gl.uniform3fv(u("uPaperC"), unit(spec.paper));
  gl.uniform3fv(u("uLight"), [...PRESS.lamp]);
  gl.uniform3fv(u("uRoom"), [...PRESS.room]);
  gl.uniform3fv(u("uLamp"), [...(spec.night ? LAMP_COLOUR.night : LAMP_COLOUR.day)]);
  gl.uniform1f(u("uNight"), spec.night ? 1 : 0);
  gl.uniform1f(u("uAmb"), spec.night ? PRESS.ambient.night : PRESS.ambient.day);
  gl.uniform1f(u("uPitch"), PRESS.linen.pitch);
  gl.uniform1f(u("uTip"), spec.glossy ? 0 : PRESS.linen.tip);
  gl.uniform1f(u("uShin"), varnish.shininess);
  gl.uniform1f(u("uKs"), varnish.strength);
  gl.uniform1f(u("uEdgeShade"), PRESS.edge.shade);
  gl.uniform1f(u("uEdgeW"), PRESS.edge.width);
  return u;
}

/** A colour as a shader takes it, 0 to 1 a channel. */
export const unit = (colour: Rgb): number[] => colour.map((channel) => channel / 255);

/** The side of a paper card: its front, plain; or its back, whose three prints (its colour, its mask and its height) stand
 * in units 1, 2 and 3. */
export function setSide(
  gl: WebGL2RenderingContext,
  u: UniformOf,
  back: BackPrints | null,
  { width, height }: SurfaceSize,
): void {
  bindTexture(gl, 1, back?.color ?? null, false);
  bindTexture(gl, 2, back?.mask ?? null, false);
  bindTexture(gl, 3, back?.height ?? null, false);
  gl.uniform1i(u("uBackC"), 1);
  gl.uniform1i(u("uBackM"), 2);
  gl.uniform1i(u("uBackH"), 3);
  gl.uniform1i(u("uSide"), back === null ? 0 : 1);
  gl.uniform2f(u("uHs"), 1.6 / Math.max(1, width), 1.6 / Math.max(1, height));
}
