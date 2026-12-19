// Sizes as Finder counts them (DESIGN.md §9): in thousands — bytes, KB, MB, GB, TB.
// One formatter for every page that says a size: Settings → Storage and its
// pages, Settings → Terminal's scrollback, the History pane's agents
// (track AO, AO-3) and a Vitals capture's file. The frame's sentences — a refusal that names a size beside
// a bound, a card's facts — say theirs through `sizeWords`. Both choose the
// unit after rounding (2026-12-19), so no size reads "1000 KB" or "1000 GB".

/** Bytes as the page says them: whole KB, then MB, GB and TB to a tenth. */
export function formatBytes(bytes: number): string {
  const { value, unit } = bytesParts(bytes);
  return `${value} ${unit}`;
}

/** A size split for the data numeral (DESIGN.md §3): "97.1" over "GB", as `formatBytes` says it whole. */
export function bytesParts(bytes: number): { value: string; unit: string } {
  if (bytes < 1_000) return { value: `${bytes}`, unit: "bytes" };
  const kb = Math.round(bytes / 1e3);
  if (kb < 1_000) return { value: `${kb}`, unit: "KB" };
  const mb = Math.round(bytes / 1e5) / 10;
  if (mb < 1_000) return { value: `${mb}`, unit: "MB" };
  const gb = Math.round(bytes / 1e8) / 10;
  if (gb < 1_000) return { value: gb.toFixed(1), unit: "GB" };
  return { value: (Math.round(bytes / 1e11) / 10).toFixed(1), unit: "TB" };
}

/** A size in the frame's words, counted in thousands as Finder counts it
 * (DESIGN.md §9): bytes below a kilobyte, whole KB below a megabyte, then MB,
 * GB and TB to a tenth. `round` says which way — a size beside a bound is
 * rounded up and the bound down, so the two never read as equal; a size alone
 * is rounded to the nearest. The unit is chosen after the rounding: 999,999
 * bytes rounded up is "1 MB", never "1000 KB". (Moved from `frame/line-door.ts`,
 * the D6 refusal's, for every sentence of the frame that names a size — HN B2.) */
export function sizeWords(bytes: number, round: (value: number) => number = Math.round): string {
  if (bytes < 1_000) return bytes === 1 ? "1 byte" : `${bytes} bytes`;
  const kb = round(bytes / 1_000);
  if (kb < 1_000) return `${kb} KB`;
  const mb = round(bytes / 100_000) / 10;
  if (mb < 1_000) return `${mb} MB`;
  const gb = round(bytes / 100_000_000) / 10;
  if (gb < 1_000) return `${gb} GB`;
  return `${round(bytes / 100_000_000_000) / 10} TB`;
}
