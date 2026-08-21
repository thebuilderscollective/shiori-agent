import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const standaloneRoot = join(process.cwd(), ".next", "standalone");

if (!existsSync(standaloneRoot)) {
  throw new Error("Next.js standalone output was not generated.");
}

const staticSource = join(process.cwd(), ".next", "static");
const staticTarget = join(standaloneRoot, ".next", "static");
mkdirSync(join(standaloneRoot, ".next"), { recursive: true });
cpSync(staticSource, staticTarget, { recursive: true });

const publicSource = join(process.cwd(), "public");
if (existsSync(publicSource)) {
  cpSync(publicSource, join(standaloneRoot, "public"), { recursive: true });
}

console.log("Prepared standalone Next.js assets.");
