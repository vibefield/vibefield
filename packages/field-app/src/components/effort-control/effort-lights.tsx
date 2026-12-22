import type { CSSProperties, ReactElement } from "react";

// THE LIGHTS OF CODEX'S TOP LEVELS (DESIGN.md §8 "The effort control"): what drifts through Ultra's field, the burst as
// it is reached, and what circles a track that is Persistent. Ornament alone, dealt from fixed numbers so every control
// is the same picture; effort-control.css moves them, and stands them still where motion is not wanted.

/** A fraction for light `n`, the same each time. */
const dealt = (n: number, salt: number): number => {
  const x = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const lights = (count: number, of: (n: number) => Record<string, string>): CSSProperties[] =>
  Array.from({ length: count }, (_, n) => of(n) as CSSProperties);

const DRIFT = lights(14, (n) => ({
  left: `${(dealt(n, 1) * 100).toFixed(1)}%`,
  top: `${(12 + dealt(n, 2) * 76).toFixed(1)}%`,
  "--size": `${(1 + dealt(n, 5) * 1.6).toFixed(2)}px`,
  animationDuration: `${(3.4 + dealt(n, 6) * 3.6).toFixed(2)}s`,
  animationDelay: `-${(dealt(n, 7) * 6).toFixed(2)}s`,
}));

const BURST = lights(16, (n) => ({
  "--angle": `${(n * 22.5 + dealt(n, 8) * 14).toFixed(0)}deg`,
  "--reach": `${(20 + dealt(n, 9) * 20).toFixed(0)}px`,
}));

const ORBIT = lights(42, (n) => {
  const lap = 5 + 4 * dealt(n, 3);
  return {
    "--radius": `${(34 + 12 * dealt(n, 12)).toFixed(1)}cqw`,
    "--size": `${(1.2 + 0.8 * dealt(n, 4)).toFixed(2)}px`,
    animationDuration: `${(8 * lap).toFixed(1)}s`,
    animationDelay: `-${(((n % 8) + dealt(n, 14)) * lap).toFixed(1)}s`,
  };
});

const drawn = (className: string, all: readonly CSSProperties[]): ReactElement => (
  <span className={className} aria-hidden="true">
    {all.map((style, n) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: a fixed deal, never reordered
      <u key={n} style={style} />
    ))}
  </span>
);

export const Drift = (): ReactElement => drawn("vf-effort-drift", DRIFT);
export const Burst = (): ReactElement => drawn("vf-effort-burst", BURST);
export const Orbit = (): ReactElement => drawn("vf-effort-orbit", ORBIT);
