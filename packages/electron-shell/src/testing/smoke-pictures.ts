// THE PRINT'S PICTURE ARRIVED (2026-12-16). A print's bytes are fieldd's (field-app's desk-pictures.ts): the window reads
// them over fieldd's picture door, which only the real window can prove, its Origin, its grant and the packaged policy's
// `connect-src` all at once. ICE draws a print with no picture as bare paper and says nothing, so a desk whose census is
// whole can still have lost every picture on it: this reads the photo kind's own count of them (`Prints.pictures()`). A
// picture fieldd does not hold stays `loading`, since the window waits for it to be placed, so time alone tells it apart.

import type { BrowserWindow } from "electron";

/** The pictures the desk's prints asked for, by what became of them. */
export interface PicturesSeen {
  readonly ready: number;
  readonly loading: number;
  readonly failed: number;
}

/** A print on the screen has its picture: one at least is drawn, none is missing and none is still on its way. `asked`:
 * whether a print is known to be on the screen; where it may not be, a desk that asked for none is no failure. */
export function judgePictures(seen: PicturesSeen | null, asked: boolean): string[] {
  if (seen === null) return ["the desk keeps no prints to read"];
  if (seen.failed > 0) return [`${seen.failed} of the prints' pictures did not come`];
  if (seen.loading > 0) return [`${seen.loading} of the prints' pictures have not come`];
  return asked && seen.ready === 0 ? ["no print asked for its picture"] : [];
}

const READ = `(() => {
  const seen = globalThis.__vfDesk?.local("photo")?.pictures?.();
  return seen === undefined ? null : { ready: seen.ready, loading: seen.loading, failed: seen.failed };
})()`;

/** Read until it holds, or the time is up. */
export async function printPictures(
  win: BrowserWindow,
  asked: boolean,
  timeoutMs = 15_000,
): Promise<{ seen: PicturesSeen | null; problems: string[] }> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const seen = (await win.webContents.executeJavaScript(READ, true)) as PicturesSeen | null;
    const problems = judgePictures(seen, asked);
    if (problems.length === 0 || Date.now() >= deadline) return { seen, problems };
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
