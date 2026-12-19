import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly vx: number;
  readonly vy: number;
  readonly grid: readonly number[]; // 12 x 8 flattened: 0 dead, 1 alive, 2 mature (golden)
  readonly tethered: boolean;
  readonly seedCd: number;
  readonly liveCount: number;
  readonly score: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const COLS = 12;
const ROWS = 8;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function stepAutomata(grid: readonly number[]): { next: number[]; born: number; live: number } {
  const next: number[] = new Array(COLS * ROWS).fill(0);
  let born = 0;
  let live = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = (r + dr + ROWS) % ROWS;
          const nc = (c + dc + COLS) % COLS;
          if (grid[nr * COLS + nc] > 0) n++;
        }
      }
      const idx = r * COLS + c;
      const cur = grid[idx];
      if (cur > 0 && (n === 2 || n === 3)) {
        next[idx] = Math.min(2, cur + 1);
        live++;
      } else if (cur === 0 && n === 3) {
        next[idx] = 1;
        born++;
        live++;
      }
    }
  }
  return { next, born, live };
}

function cellCenter(c: number, r: number, w: number, h: number): { x: number; y: number } {
  const cw = w / COLS;
  const ch = (h - 36) / ROWS;
  return { x: c * cw + cw * 0.5, y: 36 + r * ch + ch * 0.5 };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_07_life_slingshot",
    parentId: "gen_04_phyllotaxis_bloom",
    generation: 7,
    title: "Life Slingshot",
    primitives: ["cellular_automata", "orbital_slingshot"],
    mechanicFamily: "puzzle",
    tempoClass: "contemplative",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    const grid: number[] = [];
    let liveCount = 0;
    for (let i = 0; i < COLS * ROWS; i++) {
      const val = rand() < 0.34 ? (rand() < 0.25 ? 2 : 1) : 0;
      if (val > 0) liveCount++;
      grid.push(val);
    }
    return {
      px: w * 0.5 + 80,
      py: h * 0.54,
      vx: 0,
      vy: 90,
      grid,
      tethered: false,
      seedCd: 0,
      liveCount,
      score: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    const cx = s.w * 0.5;
    const cy = 36 + (s.h - 36) * 0.5;
    let vx = s.vx + input.moveX * 340 * dt;
    let vy = s.vy + input.moveY * 340 * dt;

    const tethered = input.primary;
    if (tethered) {
      const rx = cx - s.px;
      const ry = cy - s.py;
      const d = Math.max(18, Math.hypot(rx, ry));
      const nx = rx / d;
      const ny = ry / d;
      vx += (nx * 230 - ny * 210) * dt;
      vy += (ny * 230 + nx * 210) * dt;
    }

    vx *= 0.93;
    vy *= 0.93;
    let px = s.px + vx * dt;
    let py = s.py + vy * dt;
    if (px < 14 || px > s.w - 14) { vx = -vx * 0.8; px = clamp(px, 14, s.w - 14); }
    if (py < 48 || py > s.h - 14) { vy = -vy * 0.8; py = clamp(py, 48, s.h - 14); }

    const cw = s.w / COLS;
    const ch = (s.h - 36) / ROWS;
    const pc = clamp(Math.floor(px / cw), 0, COLS - 1);
    const pr = clamp(Math.floor((py - 36) / ch), 0, ROWS - 1);
    const pIdx = pr * COLS + pc;

    let grid = [...s.grid];
    let score = s.score;
    let seedCd = Math.max(0, s.seedCd - dt);

    // Harvest mature golden cells
    if (grid[pIdx] === 2) {
      score += 2;
      grid[pIdx] = 1;
    }

    // Seed live cells in a cross pattern when secondary pressed
    if (input.secondary && seedCd <= 0) {
      seedCd = 0.4;
      for (const [dc, dr] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = (pc + dc + COLS) % COLS;
        const nr = (pr + dr + ROWS) % ROWS;
        if (grid[nr * COLS + nc] === 0) {
          grid[nr * COLS + nc] = 1;
        }
      }
    }

    let liveCount = grid.reduce((acc, v) => acc + (v > 0 ? 1 : 0), 0);
    if (s.ticks % 22 === 21) {
      const evolved = stepAutomata(grid);
      grid = evolved.next;
      liveCount = evolved.live;
      score += Math.min(4, evolved.born);
      if (liveCount < 4) {
        for (let k = 0; k < 6; k++) {
          const ri = Math.floor(rand() * COLS * ROWS);
          grid[ri] = 1;
        }
        liveCount = grid.reduce((acc, v) => acc + (v > 0 ? 1 : 0), 0);
      }
    }

    return {
      px,
      py,
      vx,
      vy,
      grid,
      tethered,
      seedCd,
      liveCount,
      score,
      alive: true,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minMature = diag;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (s.grid[r * COLS + c] === 2) {
          const pt = cellCenter(c, r, s.w, s.h);
          minMature = Math.min(minMature, Math.hypot(s.px - pt.x, s.py - pt.y));
        }
      }
    }
    const progress = clamp(0.55 * (1 - minMature / diag) + 0.45 * Math.min(1, s.liveCount / 36), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        s.liveCount / (COLS * ROWS),
        minMature / diag,
        Math.hypot(s.vx, s.vy) / 260,
        s.seedCd / 0.4,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    ctx.fillStyle = "#080d14";
    ctx.fillRect(0, 0, w, h);

    const cw = w / COLS;
    const ch = (h - 36) / ROWS;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const val = s.grid[r * COLS + c];
        if (val === 2) ctx.fillStyle = "#eab308";
        else if (val === 1) ctx.fillStyle = "#0d9488";
        else ctx.fillStyle = "#111827";
        ctx.fillRect(c * cw + 2, 36 + r * ch + 2, cw - 4, ch - 4);
      }
    }

    const cx = w * 0.5;
    const cy = 36 + (h - 36) * 0.5;
    if (s.tethered) {
      ctx.strokeStyle = "#f472b6";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(s.px, s.py);
      ctx.stroke();
    }

    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`LIFE-ORBIT ${s.score}  CELLS ${s.liveCount}  T ${s.ticks}`, 14, 22);
  },
};

export default genome;
