import path from "node:path";
import * as esbuild from "esbuild";
import { NextResponse } from "next/server";
import {
  HARNESS_DIR,
  REPO_ROOT,
  resolveGenomeFile,
  sanitizeId,
} from "@/lib/autopoiesis";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const safeId = sanitizeId(id);
    const genomePath = resolveGenomeFile(safeId);

    if (!genomePath) {
      return NextResponse.json({ error: "GENOME_NOT_FOUND" }, { status: 404 });
    }

    const absGenome = genomePath.replace(/\\/g, "/");
    const absContract = path.join(HARNESS_DIR, "genome-contract.ts").replace(/\\/g, "/");
    const absBots = path.join(HARNESS_DIR, "bots.ts").replace(/\\/g, "/");

    const entrySource = `
      import * as genomeNs from "${absGenome}";
      import { SeededRng } from "${absContract}";
      import {
        MACRO_ACTIONS,
        DEFAULT_EPISODE_CONFIG,
        RandomMacroBot,
        RheaPlanningBot,
      } from "${absBots}";

      const genome = genomeNs.default ?? genomeNs.genome ?? genomeNs;

      (function bootLiveArena() {
        const canvas = document.getElementById("stage");
        const ctx = canvas.getContext("2d");
        const W = 480;
        const H = 360;
        const DT = 1 / 60;
        const FRAME_SKIP = 6;

        let mode = "human";
        let paused = false;
        let seed = 101;
        let worldRng = new SeededRng(seed);
        let state = genome.init(seed, W, H, worldRng.next);
        let rheaBot = new RheaPlanningBot(seed + 5000, 12, 8, 12);
        let randBot = new RandomMacroBot(seed + 999);
        let tick = 0;
        let currentActionIdx = 0;
        let humanInput = { moveX: 0, moveY: 0, primary: false, secondary: false };
        let lastFrameTime = performance.now();
        let fpsSmooth = 60;
        let accumulator = 0;
        let lastHudSent = 0;

        function reset(newSeed) {
          seed = Number.isFinite(newSeed) ? newSeed : seed;
          worldRng = new SeededRng(seed);
          state = genome.init(seed, W, H, worldRng.next);
          rheaBot = new RheaPlanningBot(seed + 5000, 12, 8, 12);
          randBot = new RandomMacroBot(seed + 999);
          tick = 0;
          currentActionIdx = 0;
          paused = false;
        }

        window.addEventListener("message", (ev) => {
          const msg = ev.data;
          if (!msg || typeof msg !== "object") return;
          if (msg.type === "INPUT" && msg.input) {
            humanInput = msg.input;
          } else if (msg.type === "MODE" && msg.mode) {
            mode = msg.mode;
            reset(seed);
          } else if (msg.type === "RESET") {
            reset(msg.seed ?? seed);
          } else if (msg.type === "PAUSE") {
            paused = Boolean(msg.paused);
          }
        });

        function stepOneTick() {
          let activeInput = humanInput;
          if (mode === "rhea") {
            if (tick % FRAME_SKIP === 0) {
              currentActionIdx = rheaBot.chooseAction(
                genome,
                state,
                worldRng,
                DEFAULT_EPISODE_CONFIG
              );
            }
            activeInput = MACRO_ACTIONS[currentActionIdx];
          } else if (mode === "random") {
            if (tick % FRAME_SKIP === 0) {
              currentActionIdx = randBot.chooseAction(
                genome,
                state,
                worldRng,
                DEFAULT_EPISODE_CONFIG
              );
            }
            activeInput = MACRO_ACTIONS[currentActionIdx];
          }

          state = genome.step(state, activeInput, DT, worldRng.next);
          tick++;
        }

        function loop(now) {
          const elapsed = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
          lastFrameTime = now;
          if (elapsed > 0) {
            fpsSmooth = fpsSmooth * 0.9 + (1 / elapsed) * 0.1;
          }

          try {
            const t0 = performance.now();
            if (!paused) {
              accumulator += elapsed;
              let guard = 0;
              while (accumulator >= DT && guard < 3) {
                const obsBefore = genome.observe(state);
                if (!obsBefore.alive) {
                  if (mode !== "human") {
                    reset(seed + 1);
                  }
                  break;
                }
                stepOneTick();
                accumulator -= DT;
                guard++;
              }
            }

            ctx.clearRect(0, 0, W, H);
            genome.render(ctx, state, W, H);

            const frameCost = performance.now() - t0;
            if (frameCost > 80) {
              paused = true;
              window.parent.postMessage(
                { type: "ERROR", message: "FRAME_BUDGET_WATCHDOG: " + frameCost.toFixed(1) + "ms" },
                "*"
              );
            }

            if (now - lastHudSent > 75) {
              lastHudSent = now;
              const obs = genome.observe(state);
              window.parent.postMessage(
                {
                  type: "HUD",
                  score: obs.score,
                  progress: obs.progress,
                  alive: obs.alive,
                  tick,
                  fps: Math.round(fpsSmooth),
                  mode,
                  seed,
                },
                "*"
              );
            }
          } catch (err) {
            paused = true;
            window.parent.postMessage(
              { type: "ERROR", message: String(err) },
              "*"
            );
          }

          requestAnimationFrame(loop);
        }

        window.parent.postMessage({ type: "READY" }, "*");
        requestAnimationFrame(loop);
      })();
    `;

    const built = await esbuild.build({
      stdin: {
        contents: entrySource,
        resolveDir: REPO_ROOT,
        loader: "ts",
      },
      bundle: true,
      format: "iife",
      platform: "browser",
      write: false,
    });

    const outFile = built.outputFiles?.[0];
    if (!outFile) {
      throw new Error("ESBUILD_EMPTY_OUTPUT");
    }

    const jsBase64 = Buffer.from(outFile.text, "utf8").toString("base64");

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; connect-src 'none';" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #05070b;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  canvas {
    width: 100%;
    height: 100%;
    object-fit: contain;
    image-rendering: crisp-edges;
  }
</style>
</head>
<body>
<canvas id="stage" width="480" height="360"></canvas>
<script>
  const bytes = Uint8Array.from(atob("${jsBase64}"), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: "application/javascript" });
  const script = document.createElement("script");
  script.src = URL.createObjectURL(blob);
  document.body.appendChild(script);
</script>
</body>
</html>`;

    return new NextResponse(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: "BUNDLE_FAILED", detail: String(err) },
      { status: 500 }
    );
  }
}
