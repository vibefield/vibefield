import { join } from "node:path";
import { profileHomes, type SparksHome } from "../src/store-homes";

/** The sparks' home of a fieldd with no vault (store-homes.ts), its folders under `root` as the stores' own suites name
 * them, and what a row changes of it: `managed` and `check`, for a vault whose drive or whose key is gone. */
export const sparksHomeIn = (root: string, over: Partial<SparksHome> = {}): SparksHome => ({
  ...profileHomes(root).sparks,
  records: join(root, "sparks"),
  files: join(root, "spark-files"),
  cleared: join(root, "spark-files", ".cleared"),
  ...over,
});
