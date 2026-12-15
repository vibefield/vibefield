// H27 preloads this observer only in its direct test host. maxRSS is the OS peak in KiB.
// A self-SIGKILL skips the exit event, so capture the peak just before forwarding it.
const { writeFileSync } = require("node:fs");
const { isMainThread } = require("node:worker_threads");

if (isMainThread) {
  // The Windows host strips inherited environment variables when it starts.
  const peakFile = process.env.VF_HOST_PEAK_FILE;
  const record = () => writeFileSync(peakFile, String(process.resourceUsage().maxRSS));
  process.once("exit", record);
  const kill = process.kill;
  process.kill = (pid, signal) => {
    if (pid === process.pid && signal === "SIGKILL") record();
    return kill.call(process, pid, signal);
  };
}
