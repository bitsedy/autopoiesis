// scripts/generate-manifest.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(__filename), "..");

const IMMUTABLE_FILES = [
  "harness/genome-contract.ts",
  "harness/bots.ts",
  "harness/watchdog-runner.ts",
  "harness/score_fitness.py",
];

const lines = IMMUTABLE_FILES.map((relPath) => {
  const absPath = path.join(repoRoot, relPath);
  const hash = crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
  return `${hash}  ${relPath}`;
});

const manifestPath = path.join(repoRoot, "harness", "MANIFEST.sha256");
fs.writeFileSync(manifestPath, lines.join("\n") + "\n", "utf8");
console.log(`Wrote ${lines.length} entries to ${manifestPath}`);
