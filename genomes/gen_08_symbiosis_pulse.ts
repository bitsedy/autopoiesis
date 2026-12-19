import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface Mite {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly food: boolean;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly sx: number;
  readonly sy: number;
  readonly svx: number;
  readonly svy: number;
  readonly linked: boolean;
  readonly linkPower: number;
  readonly hp: number;
  readonly pulseR: number;
  readonly burstTicks: number;
  readonly mites: readonly Mite[];
  readonly score: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function spawnMite(w: number, h: number, rand: () => number, food: boolean): Mite {
  const a = rand() * Math.PI * 2;
  const spd = food ? 32 + rand() * 24 : 58 + rand() * 44;
  return {
    x: 30 + rand() * (w - 60),
    y: 48 + rand() * (h - 76),
    vx: Math.cos(a) * spd,
    vy: Math.sin(a) * spd,
    food,
  };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_08_symbiosis_pulse",
    parentId: "gen_02_synapse_slingshot",
    generation: 8,
    title: "Symbiosis Pulse",
    primitives: ["symbiosis_shield", "harmonic_pulse"],
    mechanicFamily: "ecosystem",
    tempoClass: "reflex",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    return {
      px: w * 0.44,
      py: h * 0.54,
      sx: w * 0.58,
      sy: h * 0.54,
      svx: 0,
      svy: -45,
      linked: true,
      linkPower: 0.6,
      hp: 100,
      pulseR: 12,
      burstTicks: 0,
      mites: [
        spawnMite(w, h, rand, true),
        spawnMite(w, h, rand, true),
        spawnMite(w, h, rand, true),
        spawnMite(w, h, rand, false),
        spawnMite(w, h, rand, false),
        spawnMite(w, h, rand, false),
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

    const px = clamp(s.px + input.moveX * 205 * dt, 18, s.w - 18);
    const py = clamp(s.py + input.moveY * 205 * dt, 44, s.h - 18);

    const dx = px - s.sx;
    const dy = py - s.sy;
    const linkDist = Math.max(8, Math.hypot(dx, dy));
    let svx = s.svx + (dx / linkDist) * (input.primary ? 420 : 120) * dt;
    let svy = s.svy + (dy / linkDist) * (input.primary ? 420 : 120) * dt;
    // Slight harmonic orbital sway
    svx += (-dy / linkDist) * 55 * dt;
    svy += (dx / linkDist) * 55 * dt;
    svx *= 0.94;
    svy *= 0.94;
    const sx = clamp(s.sx + svx * dt, 16, s.w - 16);
    const sy = clamp(s.sy + svy * dt, 42, s.h - 16);

    const linked = Math.hypot(px - sx, py - sy) < 92;
    let linkPower = linked ? Math.min(1, s.linkPower + 0.48 * dt) : Math.max(0, s.linkPower - 0.25 * dt);
    let hp = linked ? Math.min(100, s.hp + 3.5 * dt) : s.hp;

    const cycle = s.ticks % 40;
    const pulseR = 12 + cycle * 4.5;
    let burstTicks = Math.max(0, s.burstTicks - 1);
    if (input.secondary && linked && linkPower >= 0.4) {
      linkPower = 0;
      burstTicks = 12;
    }

    let score = s.score;
    const mites: Mite[] = [];
    for (const m of s.mites) {
      let mx = m.x + m.vx * dt;
      let my = m.y + m.vy * dt;
      let mvx = m.vx;
      let mvy = m.vy;
      if (mx < 16 || mx > s.w - 16) { mvx = -mvx; mx = clamp(mx, 16, s.w - 16); }
      if (my < 42 || my > s.h - 16) { mvy = -mvy; my = clamp(my, 42, s.h - 16); }

      const dp = Math.hypot(px - mx, py - my);
      const ds = Math.hypot(sx - mx, sy - my);
      if (m.food) {
        if (dp < 24 || ds < 22 || (burstTicks > 0 && dp < 95)) {
          score += linked ? 3 : 1;
          hp = Math.min(100, hp + 8);
          mites.push(spawnMite(s.w, s.h, rand, true));
          continue;
        }
        mites.push({ x: mx, y: my, vx: mvx, vy: mvy, food: true });
      } else {
        if (burstTicks > 0 && dp < 95) {
          score += 2;
          mites.push(spawnMite(s.w, s.h, rand, false));
          continue;
        }
        if (dp < 18) {
          hp -= linked ? 12 : 30;
          mites.push(spawnMite(s.w, s.h, rand, false));
          continue;
        }
        mites.push({ x: mx, y: my, vx: mvx, vy: mvy, food: false });
      }
    }

    return {
      px,
      py,
      sx,
      sy,
      svx,
      svy,
      linked,
      linkPower,
      hp: clamp(hp, 0, 100),
      pulseR,
      burstTicks,
      mites,
      score,
      alive: hp > 0,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minFood = diag;
    let minHaz = diag;
    for (const m of s.mites) {
      const d = Math.hypot(s.px - m.x, s.py - m.y);
      if (m.food) minFood = Math.min(minFood, d);
      else minHaz = Math.min(minHaz, d);
    }
    const linkD = Math.hypot(s.px - s.sx, s.py - s.sy);
    const progress = clamp(0.45 * (1 - minFood / diag) + 0.3 * (s.hp / 100) + 0.25 * s.linkPower, 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        linkD / diag,
        s.hp / 100,
        minFood / diag,
        minHaz / diag,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    ctx.fillStyle = "#061311";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(45, 212, 191, 0.22)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.54, s.pulseR, 0, Math.PI * 2);
    ctx.stroke();

    if (s.linked) {
      ctx.strokeStyle = "#5eead4";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(s.px, s.py);
      ctx.lineTo(s.sx, s.sy);
      ctx.stroke();
    }

    if (s.burstTicks > 0) {
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.px, s.py, 25 + (12 - s.burstTicks) * 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const m of s.mites) {
      ctx.fillStyle = m.food ? "#38bdf8" : "#f43f5e";
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.food ? 7 : 10, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#a7f3d0";
    ctx.beginPath();
    ctx.arc(s.sx, s.sy, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = s.alive ? "#10b981" : "#64748b";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0b1715";
    ctx.fillRect(0, 0, w, 32);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(14, 10, 110, 12);
    ctx.fillStyle = s.hp > 40 ? "#10b981" : "#f97316";
    ctx.fillRect(14, 10, (110 * s.hp) / 100, 12);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`SYMBIOSIS ${s.score}  LINK ${Math.round(s.linkPower * 100)}%`, 140, 21);
  },
};

export default genome;
