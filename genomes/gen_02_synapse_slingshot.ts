import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface Spark {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly hazard: boolean;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly vx: number;
  readonly vy: number;
  readonly charge: number;
  readonly refractory: number;
  readonly pulseTicks: number;
  readonly tethered: boolean;
  readonly sparks: readonly Spark[];
  readonly score: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function spawnSpark(w: number, h: number, rand: () => number, hazard: boolean): Spark {
  const cx = w * 0.5;
  const cy = h * 0.52;
  const angle = rand() * Math.PI * 2;
  const dist = hazard ? 195 + rand() * 45 : 65 + rand() * 85;
  const speed = hazard ? 62 + rand() * 46 : 24 + rand() * 28;
  const dir = hazard ? angle + Math.PI + (rand() - 0.5) * 0.35 : angle + Math.PI * 0.5;
  return {
    x: clamp(cx + Math.cos(angle) * dist, 18, w - 18),
    y: clamp(cy + Math.sin(angle) * dist, 42, h - 18),
    vx: Math.cos(dir) * speed,
    vy: Math.sin(dir) * speed,
    hazard,
  };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_02_synapse_slingshot",
    parentId: "gen_01_metabolic_siphon",
    generation: 2,
    title: "Synapse Slingshot",
    primitives: ["orbital_slingshot", "neural_reflex"],
    mechanicFamily: "physics",
    tempoClass: "reflex",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    return {
      px: w * 0.5 + 95,
      py: h * 0.52,
      vx: 0,
      vy: 145,
      charge: 0.5,
      refractory: 0,
      pulseTicks: 0,
      tethered: false,
      sparks: [
        spawnSpark(w, h, rand, false),
        spawnSpark(w, h, rand, false),
        spawnSpark(w, h, rand, false),
        spawnSpark(w, h, rand, true),
        spawnSpark(w, h, rand, true),
        spawnSpark(w, h, rand, true),
      ],
      score: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    if (!s.alive) return s;

    const cx = s.w * 0.5;
    const cy = s.h * 0.52;
    let vx = s.vx + input.moveX * 380 * dt;
    let vy = s.vy + input.moveY * 380 * dt;

    const rx = cx - s.px;
    const ry = cy - s.py;
    const rDist = Math.max(18, Math.hypot(rx, ry));
    const nx = rx / rDist;
    const ny = ry / rDist;
    const tx = -ny;
    const ty = nx;

    let charge = s.charge;
    const tethered = input.primary;
    if (tethered) {
      const pull = clamp((rDist - 55) * 4.5, 160, 520);
      vx += (nx * pull + tx * 140) * dt;
      vy += (ny * pull + ty * 140) * dt;
      charge = Math.min(1, charge + 0.55 * dt);
    } else {
      charge = Math.min(1, charge + 0.14 * dt);
    }

    vx *= 0.96;
    vy *= 0.96;
    const speed = Math.hypot(vx, vy);
    if (speed > 340) {
      vx = (vx / speed) * 340;
      vy = (vy / speed) * 340;
    }

    let px = s.px + vx * dt;
    let py = s.py + vy * dt;
    if (px < 16 || px > s.w - 16) {
      vx = -vx * 0.85;
      px = clamp(px, 16, s.w - 16);
    }
    if (py < 40 || py > s.h - 16) {
      vy = -vy * 0.85;
      py = clamp(py, 40, s.h - 16);
    }

    let refractory = Math.max(0, s.refractory - dt);
    let pulseTicks = Math.max(0, s.pulseTicks - 1);
    let fired = false;
    if (input.secondary && charge >= 0.45 && refractory <= 0) {
      fired = true;
      charge = 0;
      refractory = 0.65;
      pulseTicks = 10;
    }

    let score = s.score;
    let alive = true;
    const sparks: Spark[] = [];
    for (const sp of s.sparks) {
      let sx = sp.x + sp.vx * dt;
      let sy = sp.y + sp.vy * dt;
      let svx = sp.vx;
      let svy = sp.vy;

      if (sx < 14 || sx > s.w - 14) {
        svx = -svx;
        sx = clamp(sx, 14, s.w - 14);
      }
      if (sy < 38 || sy > s.h - 14) {
        svy = -svy;
        sy = clamp(sy, 38, s.h - 14);
      }

      const d = Math.hypot(px - sx, py - sy);
      if (sp.hazard) {
        if ((fired || pulseTicks > 0) && d < 88) {
          score += 2;
          sparks.push(spawnSpark(s.w, s.h, rand, true));
          continue;
        }
        if (d < 18) {
          alive = false;
        }
        sparks.push({ x: sx, y: sy, vx: svx, vy: svy, hazard: true });
      } else {
        if (d < 26 || (pulseTicks > 0 && d < 92)) {
          score += 1 + Math.floor(speed / 160);
          charge = Math.min(1, charge + 0.25);
          sparks.push(spawnSpark(s.w, s.h, rand, false));
          continue;
        }
        sparks.push({ x: sx, y: sy, vx: svx, vy: svy, hazard: false });
      }
    }

    return {
      px,
      py,
      vx,
      vy,
      charge,
      refractory,
      pulseTicks,
      tethered,
      sparks,
      score,
      alive,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minSpark = diag;
    let minHaz = diag;
    for (const sp of s.sparks) {
      const d = Math.hypot(s.px - sp.x, s.py - sp.y);
      if (sp.hazard) minHaz = Math.min(minHaz, d);
      else minSpark = Math.min(minSpark, d);
    }
    const speed = Math.hypot(s.vx, s.vy);
    const progress = clamp(0.5 * (1 - minSpark / diag) + 0.3 * s.charge + 0.2 * Math.min(1, minHaz / 140), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        speed / 340,
        s.charge,
        minSpark / diag,
        minHaz / diag,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    const cx = w * 0.5;
    const cy = h * 0.52;
    ctx.fillStyle = "#090a14";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "#1c1f3a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 95, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 150, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#a78bfa";
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fill();

    if (s.tethered) {
      ctx.strokeStyle = "#c084fc";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(s.px, s.py);
      ctx.stroke();
    }

    if (s.pulseTicks > 0) {
      const pr = 24 + (10 - s.pulseTicks) * 8;
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.px, s.py, pr, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const sp of s.sparks) {
      if (sp.hazard) {
        ctx.fillStyle = "#fb7185";
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 10);
        ctx.lineTo(sp.x + 10, sp.y);
        ctx.lineTo(sp.x, sp.y + 10);
        ctx.lineTo(sp.x - 10, sp.y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = "#22d3ee";
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(s.px, s.py, 17, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * s.charge);
    ctx.stroke();

    ctx.fillStyle = s.alive ? "#e2e8f0" : "#64748b";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`SYNAPSE ${s.score}  CHG ${Math.round(s.charge * 100)}%  T ${s.ticks}`, 14, 22);
  },
};

export default genome;
