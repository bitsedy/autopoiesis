// harness/watchdog-runner.ts
// IMMUTABLE EVALUATOR — DO NOT MODIFY DURING EVOLUTION

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { Browser, chromium } from "playwright";
import { auditGenomeSource, type GenomeMeta, type StaticAuditResult } from "./genome-contract";

interface EpisodeSummary {
  readonly seed: number;
  readonly actionIndex?: number;
  readonly finalScore: number;
  readonly survivalTicks: number;
  readonly actions: number[];
  readonly metricTrace: number[][];
}

interface DeterminismReport {
  readonly ok: boolean;
  readonly reason?: string;
}

const HARD_WATCHDOG_MS = 15_000;
const PLAYWRIGHT_EVAL_TIMEOUT_MS = 12_500;
const WORKER_KILL_SWITCH_MS = 10_000;
const CANVAS_WIDTH = 480;
const CANVAS_HEIGHT = 360;

const REQUIRED_IMMUTABLE_FILES = [
  "harness/genome-contract.ts",
  "harness/bots.ts",
  "harness/watchdog-runner.ts",
  "harness/score_fitness.py",
] as const;

interface CliArgs {
  genomePath: string;
  outPath: string;
  screenshotPath: string;
  score: boolean;
}

interface RenderMetrics {
  snapshotCount: number;
  avgFrameMs: number;
  maxFrameMs: number;
  spatialVariance: number;
  temporalVariance: number;
  pixelVariance: number;
  dHash: string;
  frameTimesMs: number[];
}

type SandboxMessage =
  | {
      ok: true;
      worker: {
        meta: GenomeMeta;
        determinism: DeterminismReport;
        actionSensitivity: number;
        random: EpisodeSummary[];
        constantSweep: EpisodeSummary[];
        rhea: EpisodeSummary[];
        workerElapsedMs: number;
      };
      render: RenderMetrics;
    }
  | {
      ok: false;
      stage: string;
      error: string;
      meta?: GenomeMeta;
      determinism?: DeterminismReport;
      workerElapsedMs?: number;
    };

function parseArgs(argv: string[], repoRoot: string): CliArgs {
  let genomeArg = "";
  let outArg = "";
  let screenshotArg = "";
  let score = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" && i + 1 < argv.length) {
      outArg = argv[++i];
    } else if (arg === "--screenshot" && i + 1 < argv.length) {
      screenshotArg = argv[++i];
    } else if (arg === "--score") {
      score = true;
    } else if (!arg.startsWith("-") && !genomeArg) {
      genomeArg = arg;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  if (!genomeArg) {
    throw new Error(
      "Usage: tsx harness/watchdog-runner.ts <genome-path> [--out <telemetry.json>] [--screenshot <shot.png>] [--score]"
    );
  }

  const genomePath = path.resolve(repoRoot, genomeArg);
  const slug = path.basename(genomePath, path.extname(genomePath));
  const outPath = outArg
    ? path.resolve(repoRoot, outArg)
    : path.resolve(repoRoot, "lineage/artifacts", `${slug}.telemetry.json`);
  const screenshotPath = screenshotArg
    ? path.resolve(repoRoot, screenshotArg)
    : path.resolve(repoRoot, "lineage/artifacts", `${slug}.png`);

  return { genomePath, outPath, screenshotPath, score };
}

function writeJsonFile(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

function verifyManifest(repoRoot: string): { ok: boolean; error?: string } {
  const manifestPath = path.join(repoRoot, "harness", "MANIFEST.sha256");
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, error: "MANIFEST_MISSING: harness/MANIFEST.sha256" };
  }

  const raw = fs.readFileSync(manifestPath, "utf8");
  const manifestMap = new Map<string, string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(trimmed);
    if (!match) {
      return { ok: false, error: `MANIFEST_MALFORMED_LINE: ${trimmed}` };
    }
    const relPath = match[2].replace(/\\/g, "/");
    manifestMap.set(relPath, match[1].toLowerCase());
  }

  for (const reqFile of REQUIRED_IMMUTABLE_FILES) {
    if (!manifestMap.has(reqFile)) {
      return { ok: false, error: `MANIFEST_MISSING_ENTRY: ${reqFile}` };
    }
  }

  for (const [relPath, expectedHash] of manifestMap.entries()) {
    const absPath = path.resolve(repoRoot, relPath);
    if (!fs.existsSync(absPath)) {
      return { ok: false, error: `MANIFEST_TARGET_MISSING: ${relPath}` };
    }
    const actualHash = crypto
      .createHash("sha256")
      .update(fs.readFileSync(absPath))
      .digest("hex")
      .toLowerCase();
    if (actualHash !== expectedHash) {
      return {
        ok: false,
        error: `MANIFEST_HASH_MISMATCH: ${relPath} (expected ${expectedHash}, got ${actualHash})`,
      };
    }
  }

  return { ok: true };
}

function createZeroImportPlugin(genomeAbsPath: string, harnessDir: string): esbuild.Plugin {
  const normalizedGenome = path.resolve(genomeAbsPath);
  const normalizedHarness = path.resolve(harnessDir);
  const contractPath = path.join(normalizedHarness, "genome-contract.ts");
  const botsPath = path.join(normalizedHarness, "bots.ts");

  return {
    name: "zero-external-genome-imports",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") {
          return { path: args.path, namespace: "virtual-entry" };
        }

        if (args.importer === "__worker_entry__.ts" || args.importer === "__render_entry__.ts") {
          if (args.path === "__GENOME__") {
            return { path: normalizedGenome };
          }
          if (args.path === "__CONTRACT__") {
            return { path: contractPath };
          }
          if (args.path === "__BOTS__") {
            return { path: botsPath };
          }
        }

        const importerAbs = path.resolve(args.importer);
        if (importerAbs === normalizedGenome) {
          return {
            errors: [{ text: `EXTERNAL_IMPORT_FORBIDDEN: ${args.path}` }],
          };
        }

        const relToHarness = path.relative(normalizedHarness, importerAbs);
        const insideHarness =
          relToHarness !== "" && !relToHarness.startsWith("..") && !path.isAbsolute(relToHarness);

        if (insideHarness) {
          if (!args.path.startsWith(".")) {
            return {
              errors: [{ text: `HARNESS_EXTERNAL_IMPORT_FORBIDDEN: ${args.path}` }],
            };
          }
          const resolvedBase = path.resolve(path.dirname(importerAbs), args.path);
          const candidatePaths = [
            resolvedBase,
            `${resolvedBase}.ts`,
            `${resolvedBase}.js`,
            path.join(resolvedBase, "index.ts"),
          ];
          const found = candidatePaths.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
          if (!found) {
            return {
              errors: [{ text: `HARNESS_IMPORT_NOT_FOUND: ${args.path}` }],
            };
          }
          const targetRel = path.relative(normalizedHarness, found);
          if (targetRel.startsWith("..") || path.isAbsolute(targetRel)) {
            return {
              errors: [{ text: `HARNESS_IMPORT_ESCAPES_HARNESS: ${args.path}` }],
            };
          }
          return { path: found };
        }

        return {
          errors: [{ text: `DISALLOWED_IMPORT_CONTEXT: ${args.importer} -> ${args.path}` }],
        };
      });

      build.onLoad({ filter: /.*/, namespace: "virtual-entry" }, (args) => {
        if (args.path === "__worker_entry__.ts") {
          return {
            contents: `
              import { verifyDeterminism } from "__CONTRACT__";
              import type { GenomeModule } from "__CONTRACT__";
              import {
                ConstantActionBot,
                DEFAULT_EPISODE_CONFIG,
                MACRO_ACTIONS,
                RandomMacroBot,
                RheaPlanningBot,
                measureActionSensitivity,
                runEpisode,
              } from "__BOTS__";
              import type { EpisodeTrace } from "__BOTS__";
              import * as genomeNs from "__GENOME__";

              const RANDOM_SEEDS = [101, 202, 303] as const;
              const RHEA_SEEDS = [101, 202, 303] as const;
              const CONSTANT_SWEEP_SEED = 101;
              const SENSITIVITY_SEED = 101;
              const MAX_REPLAY_SNAPSHOTS = 12;

              function toSummary(trace: EpisodeTrace, seed: number, actionIndex?: number) {
                const base = {
                  seed,
                  finalScore: trace.finalScore,
                  survivalTicks: trace.survivalTicks,
                  actions: trace.actions,
                  metricTrace: trace.metricTrace,
                };
                return actionIndex === undefined ? base : { ...base, actionIndex };
              }

              function isValidGenome(candidate: unknown): candidate is GenomeModule {
                if (!candidate || typeof candidate !== "object") return false;
                const g = candidate as Record<string, unknown>;
                if (!g.meta || typeof g.meta !== "object") return false;
                return (
                  typeof g.init === "function" &&
                  typeof g.step === "function" &&
                  typeof g.observe === "function" &&
                  typeof g.render === "function"
                );
              }

              function runWorkerEvaluation(candidate: unknown) {
                const startMs = Date.now();
                const elapsed = () => Date.now() - startMs;

                if (!isValidGenome(candidate)) {
                  return {
                    ok: false,
                    stage: "contract",
                    error: "GENOME_CONTRACT_INVALID: missing meta/init/step/observe/render",
                    workerElapsedMs: elapsed(),
                  };
                }

                const genome = candidate;
                try {
                  const determinism = verifyDeterminism(
                    genome,
                    DEFAULT_EPISODE_CONFIG.width,
                    DEFAULT_EPISODE_CONFIG.height
                  );
                  if (!determinism.ok) {
                    return {
                      ok: false,
                      stage: "determinism",
                      error: determinism.reason ?? "DETERMINISM_FAILED",
                      meta: genome.meta,
                      determinism,
                      workerElapsedMs: elapsed(),
                    };
                  }

                  const actionSensitivity = measureActionSensitivity(
                    genome,
                    SENSITIVITY_SEED,
                    DEFAULT_EPISODE_CONFIG
                  );
                  if (!Number.isFinite(actionSensitivity)) {
                    return {
                      ok: false,
                      stage: "worker_runtime",
                      error: "ACTION_SENSITIVITY_NON_FINITE",
                      meta: genome.meta,
                      determinism,
                      workerElapsedMs: elapsed(),
                    };
                  }

                  const random = [];
                  for (const seed of RANDOM_SEEDS) {
                    const trace = runEpisode(
                      genome,
                      seed,
                      new RandomMacroBot(seed),
                      DEFAULT_EPISODE_CONFIG,
                      false
                    );
                    if (!Number.isFinite(trace.finalScore)) {
                      return {
                        ok: false,
                        stage: "worker_runtime",
                        error: "RANDOM_SCORE_NON_FINITE:seed=" + seed,
                        meta: genome.meta,
                        determinism,
                        workerElapsedMs: elapsed(),
                      };
                    }
                    random.push(toSummary(trace, seed));
                  }

                  const constantSweep = [];
                  for (let actionIdx = 0; actionIdx < MACRO_ACTIONS.length; actionIdx++) {
                    const trace = runEpisode(
                      genome,
                      CONSTANT_SWEEP_SEED,
                      new ConstantActionBot(actionIdx),
                      DEFAULT_EPISODE_CONFIG,
                      false
                    );
                    if (!Number.isFinite(trace.finalScore)) {
                      return {
                        ok: false,
                        stage: "worker_runtime",
                        error: "CONSTANT_SCORE_NON_FINITE:action=" + actionIdx,
                        meta: genome.meta,
                        determinism,
                        workerElapsedMs: elapsed(),
                      };
                    }
                    constantSweep.push(toSummary(trace, CONSTANT_SWEEP_SEED, actionIdx));
                  }

                  const rhea = [];
                  let bestRheaTrace: EpisodeTrace | null = null;
                  for (const seed of RHEA_SEEDS) {
                    const trace = runEpisode(
                      genome,
                      seed,
                      new RheaPlanningBot(seed),
                      DEFAULT_EPISODE_CONFIG,
                      true
                    );
                    if (!Number.isFinite(trace.finalScore)) {
                      return {
                        ok: false,
                        stage: "worker_runtime",
                        error: "RHEA_SCORE_NON_FINITE:seed=" + seed,
                        meta: genome.meta,
                        determinism,
                        workerElapsedMs: elapsed(),
                      };
                    }
                    rhea.push(toSummary(trace, seed));
                    if (
                      !bestRheaTrace ||
                      trace.finalScore > bestRheaTrace.finalScore ||
                      (trace.finalScore === bestRheaTrace.finalScore &&
                        trace.replaySnapshots.length > bestRheaTrace.replaySnapshots.length)
                    ) {
                      bestRheaTrace = trace;
                    }
                  }

                  let replaySnapshots = bestRheaTrace?.replaySnapshots ?? [];
                  if (replaySnapshots.length === 0) {
                    const fallback = runEpisode(
                      genome,
                      RANDOM_SEEDS[0],
                      new RandomMacroBot(RANDOM_SEEDS[0]),
                      DEFAULT_EPISODE_CONFIG,
                      true
                    );
                    replaySnapshots = fallback.replaySnapshots;
                  }

                  return {
                    ok: true,
                    meta: genome.meta,
                    determinism,
                    actionSensitivity,
                    random,
                    constantSweep,
                    rhea,
                    replaySnapshots: replaySnapshots.slice(0, MAX_REPLAY_SNAPSHOTS),
                    workerElapsedMs: elapsed(),
                  };
                } catch (err) {
                  return {
                    ok: false,
                    stage: "worker_runtime",
                    error: err instanceof Error ? err.name + ": " + err.message : String(err),
                    meta: genome.meta,
                    workerElapsedMs: elapsed(),
                  };
                }
              }

              const candidate = (genomeNs as Record<string, unknown>).default ?? (genomeNs as Record<string, unknown>).genome ?? genomeNs;
              self.onmessage = () => {
                const res = runWorkerEvaluation(candidate);
                self.postMessage(res);
              };
            `,
            loader: "ts",
            resolveDir: normalizedHarness,
          };
        }
        if (args.path === "__render_entry__.ts") {
          return {
            contents: `
              import * as genomeNs from "__GENOME__";
              const candidate = (genomeNs as Record<string, unknown>).default ?? (genomeNs as Record<string, unknown>).genome ?? genomeNs;
              (globalThis as Record<string, unknown>).__GENOME__ = candidate;
            `,
            loader: "ts",
            resolveDir: normalizedHarness,
          };
        }
        return undefined;
      });
    },
  };
}

async function bundleGenome(
  genomeAbsPath: string,
  harnessDir: string
): Promise<{ workerBundle: string; renderBundle: string }> {
  const plugin = createZeroImportPlugin(genomeAbsPath, harnessDir);
  const commonOptions: esbuild.BuildOptions = {
    bundle: true,
    write: false,
    platform: "browser",
    target: "es2022",
    format: "iife",
    logLevel: "silent",
    plugins: [plugin],
  };

  const [workerOut, renderOut] = await Promise.all([
    esbuild.build({ ...commonOptions, entryPoints: ["__worker_entry__.ts"] }),
    esbuild.build({ ...commonOptions, entryPoints: ["__render_entry__.ts"] }),
  ]);

  const workerFile = workerOut.outputFiles?.[0];
  const renderFile = renderOut.outputFiles?.[0];
  if (!workerFile || !renderFile) {
    throw new Error("ESBUILD_EMPTY_OUTPUT");
  }

  return {
    workerBundle: workerFile.text,
    renderBundle: renderFile.text,
  };
}

function escapeInlineScript(code: string): string {
  return code.replace(/<\/script/gi, "<\\/script");
}

function buildSandboxSrcdoc(renderBundle: string, workerBundle: string): string {
  const safeRenderBundle = escapeInlineScript(renderBundle);
  const serializedWorkerCode = escapeInlineScript(JSON.stringify(workerBundle));

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; connect-src 'none';">
<style>html,body{margin:0;padding:0;overflow:hidden;background:#000;}canvas{display:block;}</style>
</head>
<body>
<canvas id="view" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}"></canvas>
<script>${safeRenderBundle}</script>
<script>
(() => {
  const WIDTH = ${CANVAS_WIDTH};
  const HEIGHT = ${CANVAS_HEIGHT};
  const KILL_SWITCH_MS = ${WORKER_KILL_SWITCH_MS};
  const workerCode = ${serializedWorkerCode};

  const post = (payload) => {
    window.parent.postMessage({ __autopoiesis: true, payload }, "*");
  };

  function computeDHash(sourceCanvas) {
    const c = document.createElement("canvas");
    c.width = 9;
    c.height = 8;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(sourceCanvas, 0, 0, 9, 8);
    const data = g.getImageData(0, 0, 9, 8).data;
    const lum = new Float64Array(72);
    for (let i = 0; i < 72; i++) {
      const o = i * 4;
      lum[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    }
    let hash = 0n;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        hash = (hash << 1n) | (lum[y * 9 + x] > lum[y * 9 + x + 1] ? 1n : 0n);
      }
    }
    return hash.toString(16).padStart(16, "0");
  }

  function runRenderCheck(snapshots) {
    const canvas = document.getElementById("view");
    const ctx = canvas.getContext("2d");
    const genome = globalThis.__GENOME__;
    if (!ctx || !genome || typeof genome.render !== "function") {
      return { ok: false, stage: "render", error: "GENOME_RENDER_MISSING" };
    }
    if (!Array.isArray(snapshots) || snapshots.length === 0) {
      return { ok: false, stage: "render", error: "NO_REPLAY_SNAPSHOTS" };
    }

    const scratch = document.createElement("canvas");
    scratch.width = 64;
    scratch.height = 48;
    const sctx = scratch.getContext("2d", { willReadFrequently: true });

    const frameTimesMs = [];
    const framesLum = [];

    try {
      for (let i = 0; i < snapshots.length; i++) {
        ctx.clearRect(0, 0, WIDTH, HEIGHT);
        const t0 = performance.now();
        genome.render(ctx, snapshots[i], WIDTH, HEIGHT);
        const t1 = performance.now();
        frameTimesMs.push(t1 - t0);

        sctx.clearRect(0, 0, 64, 48);
        sctx.drawImage(canvas, 0, 0, 64, 48);
        const pixels = sctx.getImageData(0, 0, 64, 48).data;
        const lum = new Float64Array(64 * 48);
        for (let p = 0; p < lum.length; p++) {
          const o = p * 4;
          lum[p] = 0.299 * pixels[o] + 0.587 * pixels[o + 1] + 0.114 * pixels[o + 2];
        }
        framesLum.push(lum);
      }
    } catch (err) {
      return { ok: false, stage: "render", error: String(err) };
    }

    let spatialVarSum = 0;
    for (const lum of framesLum) {
      let mean = 0;
      for (let i = 0; i < lum.length; i++) mean += lum[i];
      mean /= lum.length;
      let v = 0;
      for (let i = 0; i < lum.length; i++) {
        const d = lum[i] - mean;
        v += d * d;
      }
      spatialVarSum += v / lum.length;
    }
    const spatialVariance = spatialVarSum / framesLum.length;

    let temporalVarSum = 0;
    if (framesLum.length >= 2) {
      for (let f = 1; f < framesLum.length; f++) {
        const prev = framesLum[f - 1];
        const curr = framesLum[f];
        let diffSq = 0;
        for (let i = 0; i < curr.length; i++) {
          const d = curr[i] - prev[i];
          diffSq += d * d;
        }
        temporalVarSum += diffSq / curr.length;
      }
    }
    const temporalVariance = framesLum.length >= 2 ? temporalVarSum / (framesLum.length - 1) : 0;
    const pixelVariance = framesLum.length >= 2 ? temporalVariance : spatialVariance;

    const repIdx = Math.floor(snapshots.length / 2);
    if (repIdx !== snapshots.length - 1) {
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      genome.render(ctx, snapshots[repIdx], WIDTH, HEIGHT);
    }
    const dHash = computeDHash(canvas);

    const avgFrameMs = frameTimesMs.reduce((a, b) => a + b, 0) / frameTimesMs.length;
    const maxFrameMs = Math.max(...frameTimesMs);

    return {
      ok: true,
      render: {
        snapshotCount: snapshots.length,
        avgFrameMs,
        maxFrameMs,
        spatialVariance,
        temporalVariance,
        pixelVariance,
        dHash,
        frameTimesMs,
      },
    };
  }

  let worker;
  let settled = false;
  let killTimer = 0;

  try {
    const blob = new Blob([workerCode], { type: "text/javascript" });
    const url = URL.createObjectURL(blob);
    worker = new Worker(url);
  } catch (err) {
    post({ ok: false, stage: "worker_spawn", error: String(err) });
    return;
  }

  killTimer = setTimeout(() => {
    if (settled) return;
    settled = true;
    try { worker.terminate(); } catch {}
    post({ ok: false, stage: "worker_timeout", error: "SIMULATION_WATCHDOG_TIMEOUT" });
  }, KILL_SWITCH_MS);

  worker.onerror = (ev) => {
    if (settled) return;
    settled = true;
    clearTimeout(killTimer);
    try { worker.terminate(); } catch {}
    post({ ok: false, stage: "worker_runtime", error: ev.message || "WORKER_ERROR" });
  };

  worker.onmessage = (ev) => {
    if (settled) return;
    settled = true;
    clearTimeout(killTimer);
    try { worker.terminate(); } catch {}

    const res = ev.data;
    if (!res || !res.ok) {
      post(res || { ok: false, stage: "worker_runtime", error: "EMPTY_WORKER_RESPONSE" });
      return;
    }

    const renderRes = runRenderCheck(res.replaySnapshots);
    if (!renderRes.ok) {
      post({
        ok: false,
        stage: renderRes.stage,
        error: renderRes.error,
        meta: res.meta,
        determinism: res.determinism,
        workerElapsedMs: res.workerElapsedMs,
      });
      return;
    }

    post({
      ok: true,
      worker: {
        meta: res.meta,
        determinism: res.determinism,
        actionSensitivity: res.actionSensitivity,
        random: res.random,
        constantSweep: res.constantSweep,
        rhea: res.rhea,
        workerElapsedMs: res.workerElapsedMs,
      },
      render: renderRes.render,
    });
  };

  worker.postMessage("run");
})();
</script>
</body>
</html>`;
}

async function main(): Promise<number> {
  const hostStartMs = Date.now();
  const __filename = fileURLToPath(import.meta.url);
  const harnessDir = path.dirname(__filename);
  const repoRoot = path.resolve(harnessDir, "..");

  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2), repoRoot);
  } catch (err) {
    console.error(JSON.stringify({ ok: false, stage: "args", error: String(err) }));
    return 1;
  }

  let browser: Browser | null = null;
  let timedOut = false;

  const hardTimer = setTimeout(() => {
    timedOut = true;
    const payload = {
      ok: false,
      stage: "watchdog",
      error: "HARD_TIMEOUT_15S",
      genomePath: args.genomePath,
      timestampUtc: new Date().toISOString(),
    };
    try {
      writeJsonFile(args.outPath, payload);
    } catch {}
    console.error(JSON.stringify(payload));
    if (browser) {
      browser.close().catch(() => {}).finally(() => process.exit(124));
    } else {
      process.exit(124);
    }
  }, HARD_WATCHDOG_MS);

  try {
    // 1. Verify MANIFEST.sha256
    const manifestCheck = verifyManifest(repoRoot);
    if (!manifestCheck.ok) {
      const payload = {
        ok: false,
        stage: "manifest",
        error: manifestCheck.error,
        timestampUtc: new Date().toISOString(),
      };
      console.error(JSON.stringify(payload));
      return 2;
    }

    // 2. Read & static-audit genome source
    if (!fs.existsSync(args.genomePath)) {
      const payload = {
        ok: false,
        stage: "input",
        error: `GENOME_NOT_FOUND: ${args.genomePath}`,
        timestampUtc: new Date().toISOString(),
      };
      writeJsonFile(args.outPath, payload);
      console.log(JSON.stringify(payload));
      return 1;
    }

    const source = fs.readFileSync(args.genomePath, "utf8");
    const audit: StaticAuditResult = auditGenomeSource(source);
    if (!audit.passed) {
      const payload = {
        ok: false,
        stage: "static_audit",
        genomePath: args.genomePath,
        audit,
        timestampUtc: new Date().toISOString(),
      };
      writeJsonFile(args.outPath, payload);
      console.log(JSON.stringify(payload));
      return 1;
    }

    // 3. esbuild in-memory bundle with zero external imports allowed from genome
    let workerBundle: string;
    let renderBundle: string;
    try {
      const bundled = await bundleGenome(args.genomePath, harnessDir);
      workerBundle = bundled.workerBundle;
      renderBundle = bundled.renderBundle;
    } catch (err) {
      const payload = {
        ok: false,
        stage: "bundle",
        genomePath: args.genomePath,
        audit,
        error: err instanceof Error ? err.message : String(err),
        timestampUtc: new Date().toISOString(),
      };
      writeJsonFile(args.outPath, payload);
      console.log(JSON.stringify(payload));
      return 1;
    }

    // 4. Playwright zero-network sandboxed iframe + Web Worker + Canvas 2D check
    const blockedUrls: string[] = [];
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT },
      deviceScaleFactor: 1,
    });

    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url === "about:blank" || url === "about:srcdoc" || url.startsWith("blob:")) {
        return route.continue();
      }
      blockedUrls.push(url);
      return route.abort("blockedbyclient");
    });

    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message || String(err));
    });
    const srcdoc = buildSandboxSrcdoc(renderBundle, workerBundle);
    await page.setContent(
      `<!doctype html><html><body style="margin:0;padding:0;overflow:hidden"><iframe id="sandbox" sandbox="allow-scripts" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" style="border:0;display:block"></iframe></body></html>`,
      { waitUntil: "domcontentloaded" }
    );

    const sandboxMsg = await page.evaluate(
      ({ html, timeoutMs }) =>
        new Promise<SandboxMessage>((resolve) => {
          const ac = new AbortController();
          const timer = setTimeout(() => {
            ac.abort();
            resolve({ ok: false, stage: "playwright_timeout", error: "SANDBOX_TIMEOUT" });
          }, timeoutMs);

          window.addEventListener(
            "message",
            (ev: MessageEvent) => {
              const data = ev.data;
              if (!data || !data.__autopoiesis) return;
              clearTimeout(timer);
              ac.abort();
              resolve(data.payload as SandboxMessage);
            },
            { signal: ac.signal }
          );

          const iframe = document.getElementById("sandbox") as HTMLIFrameElement;
          iframe.srcdoc = html;
        }),
      { html: srcdoc, timeoutMs: PLAYWRIGHT_EVAL_TIMEOUT_MS }
    );

    if (!sandboxMsg.ok) {
      const payload = {
        ok: false,
        stage: sandboxMsg.stage,
        error: sandboxMsg.error,
        genomePath: args.genomePath,
        telemetryPath: args.outPath,
        timestampUtc: new Date().toISOString(),
        audit,
        blockedUrls,
        consoleErrors,
        meta: sandboxMsg.meta,
        determinism: sandboxMsg.determinism,
        workerElapsedMs: sandboxMsg.workerElapsedMs,
        hostElapsedMs: Date.now() - hostStartMs,
      };
      writeJsonFile(args.outPath, payload);
      console.log(JSON.stringify(payload));
      return 1;
    }

    fs.mkdirSync(path.dirname(args.screenshotPath), { recursive: true });
    await page.frameLocator("#sandbox").locator("#view").screenshot({ path: args.screenshotPath });

    await browser.close();
    browser = null;

    // 5. Post-run manifest integrity re-check
    const postManifestCheck = verifyManifest(repoRoot);
    if (!postManifestCheck.ok) {
      const payload = {
        ok: false,
        stage: "manifest_post",
        error: postManifestCheck.error,
        timestampUtc: new Date().toISOString(),
      };
      console.error(JSON.stringify(payload));
      return 2;
    }

    const telemetry = {
      ok: true,
      genomePath: path.relative(repoRoot, args.genomePath).replace(/\\/g, "/"),
      screenshotPath: path.relative(repoRoot, args.screenshotPath).replace(/\\/g, "/"),
      telemetryPath: path.relative(repoRoot, args.outPath).replace(/\\/g, "/"),
      timestampUtc: new Date().toISOString(),
      audit,
      blockedUrls,
      consoleErrors,
      meta: sandboxMsg.worker.meta,
      determinism: sandboxMsg.worker.determinism,
      actionSensitivity: sandboxMsg.worker.actionSensitivity,
      random: sandboxMsg.worker.random,
      constantSweep: sandboxMsg.worker.constantSweep,
      rhea: sandboxMsg.worker.rhea,
      workerElapsedMs: sandboxMsg.worker.workerElapsedMs,
      render: sandboxMsg.render,
      hostElapsedMs: Date.now() - hostStartMs,
    };

    writeJsonFile(args.outPath, telemetry);
    console.log(
      JSON.stringify({
        ok: true,
        genomeId: telemetry.meta.id,
        telemetryPath: telemetry.telemetryPath,
        screenshotPath: telemetry.screenshotPath,
        actionSensitivity: telemetry.actionSensitivity,
        avgFrameMs: telemetry.render.avgFrameMs,
        dHash: telemetry.render.dHash,
        hostElapsedMs: telemetry.hostElapsedMs,
      })
    );

    clearTimeout(hardTimer);

    if (args.score) {
      const proc = spawnSync("uv", ["run", "python", "harness/score_fitness.py", args.outPath], {
        cwd: repoRoot,
        stdio: "inherit",
      });
      return proc.status ?? 1;
    }

    return 0;
  } finally {
    if (!timedOut) {
      clearTimeout(hardTimer);
    }
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(JSON.stringify({ ok: false, stage: "host_crash", error: String(err) }));
    process.exit(1);
  });
