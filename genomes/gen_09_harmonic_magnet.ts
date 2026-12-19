import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface Orb {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly discord: boolean;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly attract: boolean;
  readonly repel: boolean;
  readonly waveY: number;
  readonly orbs: readonly Orb[];
  readonly score: number;
  readonly chain: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function spawnOrb(w: number, h: number, rand: () => number, discord: boolean): Orb {
  return {
    x: 34 + rand() * (w - 68),
    y: 48 + rand() * (h - 76),
    vx: (rand() - 0.5) * 90,
    vy: (rand() - 0.5) * 90,
    discord,
  };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_09_harmonic_magnet",
    parentId: "gen_08_symbiosis_pulse",
    generation: 9,
    title: "Harmonic Magnet",
    primitives: ["target_attraction", "harmonic_pulse"],
    mechanicFamily: "hybrid",
    tempoClass: "tactical",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    return {
      px: w * 0.5,
      py: h * 0.54,
      attract: false,
      repel: false,
      waveY: h * 0.5,
      orbs: [
        spawnOrb(w, h, rand, false),
        spawnOrb(w, h, rand, false),
        spawnOrb(w, h, rand, false),
        spawnOrb(w, h, rand, false),
        spawnOrb(w, h, rand, true),
        spawnOrb(w, h, rand, true),
      ],
      score: 0,
      chain: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    if (!s.alive) return s;

    const px = clamp(s.px + input.moveX * 215 * dt, 18, s.w - 18);
    const py = clamp(s.py + input.moveY * 215 * dt, 42, s.h - 18);
    const waveY = 48 + ((s.ticks * 4.5) % (s.h - 68));
    const attract = input.primary;
    const repel = input.secondary;

    let score = s.score;
    let chain = s.chain;
    let alive = true;
    const orbs: Orb[] = [];

    for (const o of s.orbs) {
      let ovx = o.vx;
      let ovy = o.vy;
      const dx = px - o.x;
      const dy = py - o.y;
      const dist = Math.max(10, Math.hypot(dx, dy));

      if (attract && dist < 190) {
        const strength = o.discord ? 105 : 260;
        ovx += (dx / dist) * strength * dt;
        ovy += (dy / dist) * strength * dt;
      } else if (repel && dist < 175) {
        const strength = o.discord ? 360 : 90;
        ovx -= (dx / dist) * strength * dt;
        ovy -= (dy / dist) * strength * dt;
      }

      ovx *= 0.975;
      ovy *= 0.975;
      let ox = o.x + ovx * dt;
      let oy = o.y + ovy * dt;

      if (ox < 16 || ox > s.w - 16) { ovx = -ovx; ox = clamp(ox, 16, s.w - 16); }
      if (oy < 42 || oy > s.h - 16) { ovy = -ovy; oy = clamp(oy, 42, s.h - 16); }

      const onWave = Math.abs(oy - waveY) < 18;
      const hitPlayer = Math.hypot(px - ox, py - oy) < 22;

      if (o.discord) {
        if (repel && onWave && Math.hypot(ovx, ovy) > 95) {
          score += 3;
          orbs.push(spawnOrb(s.w, s.h, rand, true));
        } else if (hitPlayer) {
          alive = false;
          orbs.push({ x: ox, y: oy, vx: ovx, vy: ovy, discord: true });
        } else {
          orbs.push({ x: ox, y: oy, vx: ovx, vy: ovy, discord: true });
        }
      } else {
        if (hitPlayer) {
          chain += 1;
          score += (onWave ? 4 : 2) + Math.min(3, Math.floor(chain / 2));
          orbs.push(spawnOrb(s.w, s.h, rand, false));
        } else {
          orbs.push({ x: ox, y: oy, vx: ovx, vy: ovy, discord: false });
        }
      }
    }

    return {
      px,
      py,
      attract,
      repel,
      waveY,
      orbs,
      score,
      chain,
      alive,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minCore = diag;
    let minDiscord = diag;
    for (const o of s.orbs) {
      const d = Math.hypot(s.px - o.x, s.py - o.y);
      if (o.discord) minDiscord = Math.min(minDiscord, d);
      else minCore = Math.min(minCore, d);
    }
    const progress = clamp(0.6 * (1 - minCore / diag) + 0.4 * Math.min(1, minDiscord / 130), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        s.waveY / s.h,
        minCore / diag,
        minDiscord / diag,
        s.chain / 10,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    ctx.fillStyle = "#120c18";
    ctx.fillRect(0, 0, w, h);

    // Distinct vertical harmonic stripes
    ctx.fillStyle = "#1c1328";
    for (let x = 24; x < w; x += 64) {
      ctx.fillRect(x, 32, 22, h - 32);
    }

    // Sweeping horizontal harmonic pulse bar
    ctx.fillStyle = "rgba(250, 204, 21, 0.22)";
    ctx.fillRect(0, s.waveY - 12, w, 24);
    ctx.fillStyle = "#facc15";
    ctx.fillRect(0, s.waveY - 2, w, 4);

    if (s.attract || s.repel) {
      ctx.strokeStyle = s.attract ? "rgba(56, 189, 248, 0.6)" : "rgba(251, 113, 133, 0.6)";
      ctx.lineWidth = 2;
      for (const o of s.orbs) {
        if (Math.hypot(s.px - o.x, s.py - o.y) < 175) {
          ctx.beginPath();
          ctx.moveTo(s.px, s.py);
          ctx.lineTo(o.x, o.y);
          ctx.stroke();
        }
      }
    }

    for (const o of s.orbs) {
      ctx.fillStyle = o.discord ? "#f43f5e" : "#38bdf8";
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.discord ? 11 : 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.fillStyle = s.alive ? "#facc15" : "#64748b";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#191024";
    ctx.fillRect(0, 0, w, 32);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`MAGNET ${s.score}  CHAIN x${s.chain}  T ${s.ticks}`, 14, 21);
  },
};

export default genome;
