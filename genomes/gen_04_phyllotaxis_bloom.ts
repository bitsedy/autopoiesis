import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface Spore {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly gen: number; // 0 = mother (splittable), 1 = daughter (collectible)
  readonly hazard: boolean;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly angleIdx: number;
  readonly spores: readonly Spore[];
  readonly shieldTicks: number;
  readonly cooldown: number;
  readonly score: number;
  readonly splits: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const GOLDEN_ANGLE = 2.399963229728653;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function spawnSpiral(w: number, h: number, idx: number, hazard: boolean): Spore {
  const a = idx * GOLDEN_ANGLE;
  const spd = hazard ? 88 : 58;
  return {
    x: w * 0.5 + Math.cos(a) * 14,
    y: h * 0.52 + Math.sin(a) * 14,
    vx: Math.cos(a) * spd,
    vy: Math.sin(a) * spd,
    gen: 0,
    hazard,
  };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_04_phyllotaxis_bloom",
    parentId: "gen_03_voronoi_orbit",
    generation: 4,
    title: "Phyllotaxis Bloom",
    primitives: ["fibonacci_spiral", "mitosis_split"],
    mechanicFamily: "rhythm",
    tempoClass: "reflex",
  },

  init(_seed: number, w: number, h: number, _rand: () => number): S {
    const spores: Spore[] = [
      spawnSpiral(w, h, 1, false),
      spawnSpiral(w, h, 2, false),
      spawnSpiral(w, h, 3, true),
      spawnSpiral(w, h, 4, false),
    ];
    return {
      px: w * 0.5 + 88,
      py: h * 0.52,
      angleIdx: 5,
      spores,
      shieldTicks: 0,
      cooldown: 0,
      score: 0,
      splits: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    if (!s.alive) return s;

    const spd = input.primary ? 275 : 180;
    const px = clamp(s.px + input.moveX * spd * dt, 18, s.w - 18);
    const py = clamp(s.py + input.moveY * spd * dt, 42, s.h - 18);

    const beatPhase = (s.ticks % 24) / 24;
    const onBeat = beatPhase < 0.25 || beatPhase > 0.85;

    let cooldown = Math.max(0, s.cooldown - dt);
    let shieldTicks = Math.max(0, s.shieldTicks - 1);
    if (input.secondary && cooldown <= 0) {
      shieldTicks = 10;
      cooldown = 0.55;
    }

    let score = s.score;
    let splits = s.splits;
    let alive = true;
    const nextSpores: Spore[] = [];

    for (const sp of s.spores) {
      const nx = sp.x + sp.vx * dt;
      const ny = sp.y + sp.vy * dt;
      if (nx < -20 || nx > s.w + 20 || ny < 20 || ny > s.h + 20) continue;

      const d = Math.hypot(px - nx, py - ny);
      if (sp.hazard) {
        if (shieldTicks > 0 && d < 52) {
          score += onBeat ? 2 : 1;
          continue;
        }
        if (d < 16) alive = false;
        nextSpores.push({ ...sp, x: nx, y: ny });
      } else if (sp.gen === 0 && (d < 26 || (input.primary && d < 36))) {
        splits += 1;
        score += onBeat ? 3 : 1;
        if (nextSpores.length < 12) {
          const baseA = Math.atan2(sp.vy, sp.vx);
          const off = 0.6 + rand() * 0.25;
          for (const sign of [-1, 1]) {
            nextSpores.push({
              x: nx,
              y: ny,
              vx: Math.cos(baseA + sign * off) * 72,
              vy: Math.sin(baseA + sign * off) * 72,
              gen: 1,
              hazard: false,
            });
          }
        }
      } else if (sp.gen === 1 && d < 28) {
        score += onBeat ? 2 : 1;
      } else {
        nextSpores.push({ ...sp, x: nx, y: ny });
      }
    }

    let angleIdx = s.angleIdx;
    if (s.ticks % 24 === 0 && nextSpores.length < 14) {
      const isHazard = angleIdx % 4 === 0;
      nextSpores.push(spawnSpiral(s.w, s.h, angleIdx, isHazard));
      angleIdx += 1;
    }

    return {
      px,
      py,
      angleIdx,
      spores: nextSpores.slice(0, 14),
      shieldTicks,
      cooldown,
      score,
      splits,
      alive,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minTarget = diag;
    let minHaz = diag;
    for (const sp of s.spores) {
      const d = Math.hypot(s.px - sp.x, s.py - sp.y);
      if (sp.hazard) minHaz = Math.min(minHaz, d);
      else minTarget = Math.min(minTarget, d);
    }
    const beatPhase = (s.ticks % 24) / 24;
    const progress = clamp(0.6 * (1 - minTarget / diag) + 0.4 * Math.min(1, minHaz / 130), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        s.spores.length / 14,
        beatPhase,
        minTarget / diag,
        minHaz / diag,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    const cx = w * 0.5;
    const cy = h * 0.52;
    const beat = (s.ticks % 24) / 24;
    ctx.fillStyle = "#0b0916";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = beat < 0.25 ? "#facc15" : "#2e1065";
    ctx.lineWidth = beat < 0.25 ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 24 + beat * 110, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fill();

    for (const sp of s.spores) {
      if (sp.hazard) {
        ctx.fillStyle = "#f43f5e";
        ctx.fillRect(sp.x - 7, sp.y - 7, 14, 14);
      } else if (sp.gen === 0) {
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 11, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (s.shieldTicks > 0) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.px, s.py, 26, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = s.alive ? "#34d399" : "#64748b";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`BLOOM ${s.score}  SPLITS ${s.splits}  T ${s.ticks}`, 14, 22);
  },
};

export default genome;
