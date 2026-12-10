import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
export function relateBin() {
  for (const bin of [join(homedir(), ".local/bin/relate"), "relate"]) {
    const p = spawnSync(bin, ["--version"], { stdio: "ignore" });
    if (!p.error && p.status === 0) return bin;
  }
  return null;
}
export function relate(args: string[]) {
  for (const bin of [join(homedir(), ".local/bin/relate"), "relate"]) {
    const p = spawnSync(bin, args, { stdio: "inherit" });
    if ((p.error as NodeJS.ErrnoException)?.code === "ENOENT") continue;
    if (p.error || p.status !== 0)
      throw p.error ?? new Error("Relate exited " + p.status);
    return true;
  }
  return false;
}
