import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface Nutrient {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly energy: number;
  readonly toxic: boolean;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly vx: number;
  readonly vy: number;
  readonly energy: number;
  readonly siphoning: boolean;
  readonly nutrients: readonly Nutrient[];
  readonly score: number;
  readonly combo: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function spawnNutrient(w: number, h: number, rand: () => number, toxic: boolean): Nutrient {
  const angle = rand() * Math.PI * 2;
  const speed = 22 + rand() * 34;
  return {
    x: 36 + rand() * (w - 72),
    y: 52 + rand() * (h - 88),
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    energy: toxic ? -28 : 22 + rand() * 14,
    toxic,
  };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_01_metabolic_siphon",
    parentId: "gen_000_seed",
    generation: 1,
    title: "Metabolic Siphon",
    primitives: ["metabolic_decay", "target_attraction"],
    mechanicFamily: "ecosystem",
    tempoClass: "tactical",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    const nutrients: Nutrient[] = [
      spawnNutrient(w, h, rand, false),
      spawnNutrient(w, h, rand, false),
      spawnNutrient(w, h, rand, false),
      spawnNutrient(w, h, rand, false),
      spawnNutrient(w, h, rand, true),
      spawnNutrient(w, h, rand, true),
    ];
    return {
      px: w * 0.5,
      py: h * 0.54,
      vx: 0,
      vy: 0,
      energy: 100,
      siphoning: false,
      nutrients,
      score: 0,
      combo: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    if (!s.alive) return s;

    const thrust = input.primary ? 640 : 420;
    const vx = (s.vx + input.moveX * thrust * dt) * 0.89;
    const vy = (s.vy + input.moveY * thrust * dt) * 0.89;
    const px = clamp(s.px + vx * dt, 18, s.w - 18);
    const py = clamp(s.py + vy * dt, 42, s.h - 18);

    const moving = input.moveX !== 0 || input.moveY !== 0;
    const burnRate = 5.2 + (moving ? 2.4 : 0) + (input.primary ? 5.5 : 0) + (input.secondary ? 3.8 : 0);
    let energy = s.energy - burnRate * dt;
    let score = s.score;
    let combo = s.combo;

    const nutrients: Nutrient[] = [];
    for (const n of s.nutrients) {
      let nvx = n.vx;
      let nvy = n.vy;
      let nx = n.x;
      let ny = n.y;
      const dx = px - nx;
      const dy = py - ny;
      const dist = Math.max(8, Math.hypot(dx, dy));

      if (input.secondary && dist < 175) {
        const pull = n.toxic ? 115 : 220;
        nvx += (dx / dist) * pull * dt;
        nvy += (dy / dist) * pull * dt;
      }

      nvx *= 0.985;
      nvy *= 0.985;
      nx += nvx * dt;
      ny += nvy * dt;

      if (nx < 16 || nx > s.w - 16) {
        nvx = -nvx;
        nx = clamp(nx, 16, s.w - 16);
      }
      if (ny < 40 || ny > s.h - 16) {
        nvy = -nvy;
        ny = clamp(ny, 40, s.h - 16);
      }

      if (Math.hypot(px - nx, py - ny) <= 22) {
        if (n.toxic) {
          energy += n.energy;
          combo = 0;
          score = Math.max(0, score - 1);
        } else {
          combo += 1;
          energy = Math.min(100, energy + n.energy);
          score += 1 + Math.min(3, Math.floor(combo / 2));
        }
        nutrients.push(spawnNutrient(s.w, s.h, rand, n.toxic));
      } else {
        nutrients.push({ x: nx, y: ny, vx: nvx, vy: nvy, energy: n.energy, toxic: n.toxic });
      }
    }

    const alive = energy > 0;
    return {
      px,
      py,
      vx,
      vy,
      energy: clamp(energy, 0, 100),
      siphoning: input.secondary,
      nutrients,
      score,
      combo,
      alive,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minGoodDist = diag;
    let minToxicDist = diag;
    for (const n of s.nutrients) {
      const d = Math.hypot(s.px - n.x, s.py - n.y);
      if (n.toxic) {
        if (d < minToxicDist) minToxicDist = d;
      } else if (d < minGoodDist) {
        minGoodDist = d;
      }
    }
    const progress = clamp(0.65 * (1 - minGoodDist / diag) + 0.35 * (s.energy / 100), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        s.energy / 100,
        minGoodDist / diag,
        minToxicDist / diag,
        s.combo / 10,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    ctx.fillStyle = "#081018";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "#10212e";
    ctx.lineWidth = 1;
    for (let x = 48; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 32);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    if (s.siphoning) {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(s.px, s.py, 110 + (s.ticks % 12) * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const n of s.nutrients) {
      ctx.fillStyle = n.toxic ? "#f43f5e" : "#22d3ee";
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.toxic ? 11 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = n.toxic ? "#fda4af" : "#cffafe";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    const r = 10 + (s.energy / 100) * 8;
    ctx.fillStyle = s.energy > 35 ? "#34d399" : "#fbbf24";
    ctx.beginPath();
    ctx.arc(s.px, s.py, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, w, 32);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(14, 10, 140, 12);
    ctx.fillStyle = s.energy > 35 ? "#34d399" : "#f97316";
    ctx.fillRect(14, 10, (140 * s.energy) / 100, 12);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`SCORE ${s.score}  x${s.combo}  E ${Math.round(s.energy)}`, 170, 21);
  },
};

export default genome;
