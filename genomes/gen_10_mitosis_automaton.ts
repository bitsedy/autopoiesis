import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface Mother {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly split: boolean;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly grid: readonly number[]; // 16 x 10: 0 empty, 1 culture, 2 infection
  readonly mothers: readonly Mother[];
  readonly flashTicks: number;
  readonly flashCd: number;
  readonly hp: number;
  readonly score: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const COLS = 16;
const ROWS = 10;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function spawnMother(w: number, h: number, rand: () => number, split: boolean): Mother {
  const a = rand() * Math.PI * 2;
  const spd = split ? 85 : 52;
  return {
    x: 28 + rand() * (w - 56),
    y: 48 + rand() * (h - 72),
    vx: Math.cos(a) * spd,
    vy: Math.sin(a) * spd,
    split,
  };
}

function evolveDish(grid: readonly number[]): number[] {
  const next = new Array<number>(COLS * ROWS).fill(0);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      let cCount = 0;
      let iCount = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = (r + dr + ROWS) % ROWS;
          const nc = (c + dc + COLS) % COLS;
          const v = grid[nr * COLS + nc];
          if (v === 1) cCount++;
          else if (v === 2) iCount++;
        }
      }
      const idx = r * COLS + c;
      const cur = grid[idx];
      if (iCount >= 2 && cur !== 2) next[idx] = 2;
      else if (cur === 2) next[idx] = iCount <= 3 ? 2 : 0;
      else if (cur === 1 && (cCount === 2 || cCount === 3)) next[idx] = 1;
      else if (cur === 0 && cCount === 3) next[idx] = 1;
    }
  }
  return next;
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_10_mitosis_automaton",
    parentId: "gen_09_harmonic_magnet",
    generation: 10,
    title: "Mitosis Automaton",
    primitives: ["mitosis_split", "cellular_automata"],
    mechanicFamily: "hybrid",
    tempoClass: "reflex",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    const grid = new Array<number>(COLS * ROWS).fill(0).map(() => {
      const r = rand();
      return r < 0.24 ? 1 : r < 0.30 ? 2 : 0;
    });
    return {
      px: w * 0.5,
      py: h * 0.54,
      grid,
      mothers: [
        spawnMother(w, h, rand, false),
        spawnMother(w, h, rand, false),
        spawnMother(w, h, rand, false),
      ],
      flashTicks: 0,
      flashCd: 0,
      hp: 100,
      score: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    if (!s.alive) return s;

    const spd = input.primary ? 275 : 185;
    const px = clamp(s.px + input.moveX * spd * dt, 16, s.w - 16);
    const py = clamp(s.py + input.moveY * spd * dt, 44, s.h - 16);

    const cw = s.w / COLS;
    const ch = (s.h - 34) / ROWS;
    const pc = clamp(Math.floor(px / cw), 0, COLS - 1);
    const pr = clamp(Math.floor((py - 34) / ch), 0, ROWS - 1);

    let grid = [...s.grid];
    let score = s.score;
    let hp = s.hp;
    let flashCd = Math.max(0, s.flashCd - dt);
    let flashTicks = Math.max(0, s.flashTicks - 1);

    if (input.secondary && flashCd <= 0) {
      flashCd = 0.6;
      flashTicks = 10;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nc = (pc + dc + COLS) % COLS;
          const nr = (pr + dr + ROWS) % ROWS;
          const idx = nr * COLS + nc;
          if (grid[idx] === 2) {
            grid[idx] = 1;
            score += 2;
          }
        }
      }
    }

    const pIdx = pr * COLS + pc;
    if (grid[pIdx] === 1) {
      score += 1;
      grid[pIdx] = 0;
    } else if (grid[pIdx] === 2 && flashTicks === 0) {
      hp -= 28 * dt;
    }

    const nextMothers: Mother[] = [];
    for (const m of s.mothers) {
      let mx = m.x + m.vx * dt;
      let my = m.y + m.vy * dt;
      let mvx = m.vx;
      let mvy = m.vy;
      if (mx < 16 || mx > s.w - 16) { mvx = -mvx; mx = clamp(mx, 16, s.w - 16); }
      if (my < 44 || my > s.h - 16) { mvy = -mvy; my = clamp(my, 44, s.h - 16); }

      if (Math.hypot(px - mx, py - my) < 24) {
        if (!m.split) {
          score += 3;
          if (nextMothers.length < 8) {
            const baseA = Math.atan2(mvy, mvx);
            nextMothers.push({ x: mx, y: my, vx: Math.cos(baseA + 0.7) * 85, vy: Math.sin(baseA + 0.7) * 85, split: true });
            nextMothers.push({ x: mx, y: my, vx: Math.cos(baseA - 0.7) * 85, vy: Math.sin(baseA - 0.7) * 85, split: true });
          }
        } else {
          score += 2;
          hp = Math.min(100, hp + 6);
        }
      } else {
        nextMothers.push({ x: mx, y: my, vx: mvx, vy: mvy, split: m.split });
      }
    }
    while (nextMothers.length < 3) {
      nextMothers.push(spawnMother(s.w, s.h, rand, false));
    }

    if (s.ticks % 22 === 21) {
      grid = evolveDish(grid);
      let inf = 0;
      let cul = 0;
      for (const v of grid) {
        if (v === 1) cul++;
        else if (v === 2) inf++;
      }
      if (cul < 12) {
        for (let k = 0; k < 10; k++) grid[Math.floor(rand() * grid.length)] = 1;
      }
      if (inf < 3) {
        for (let k = 0; k < 4; k++) grid[Math.floor(rand() * grid.length)] = 2;
      }
    }

    return {
      px,
      py,
      grid,
      mothers: nextMothers.slice(0, 8),
      flashTicks,
      flashCd,
      hp: clamp(hp, 0, 100),
      score,
      alive: hp > 0,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minM = diag;
    for (const m of s.mothers) minM = Math.min(minM, Math.hypot(s.px - m.x, s.py - m.y));
    let cul = 0;
    let inf = 0;
    for (const v of s.grid) {
      if (v === 1) cul++;
      else if (v === 2) inf++;
    }
    const progress = clamp(0.6 * (1 - minM / diag) + 0.4 * (s.hp / 100), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        cul / (COLS * ROWS),
        inf / (COLS * ROWS),
        minM / diag,
        s.hp / 100,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    ctx.fillStyle = "#090f13";
    ctx.fillRect(0, 0, w, h);

    const cw = w / COLS;
    const ch = (h - 34) / ROWS;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const v = s.grid[r * COLS + c];
        if (v === 1) ctx.fillStyle = "#0e7490";
        else if (v === 2) ctx.fillStyle = "#9f1239";
        else ctx.fillStyle = "#101820";
        ctx.fillRect(c * cw + 1, 34 + r * ch + 1, cw - 2, ch - 2);
      }
    }

    for (const m of s.mothers) {
      ctx.fillStyle = m.split ? "#38bdf8" : "#facc15";
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.split ? 7 : 11, 0, Math.PI * 2);
      ctx.fill();
    }

    if (s.flashTicks > 0) {
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.px, s.py, 28 + (10 - s.flashTicks) * 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = s.alive ? "#34d399" : "#64748b";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, w, 32);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`MITOSIS-CA ${s.score}  HP ${Math.round(s.hp)}  T ${s.ticks}`, 14, 21);
  },
};

export default genome;
