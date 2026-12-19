import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface CurveRunner {
  readonly p0x: number;
  readonly p0y: number;
  readonly cx: number;
  readonly cy: number;
  readonly p2x: number;
  readonly p2y: number;
  readonly t: number;
  readonly speed: number;
  readonly hazard: boolean;
}

interface Pt {
  readonly x: number;
  readonly y: number;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly history: readonly Pt[];
  readonly runners: readonly CurveRunner[];
  readonly swapCd: number;
  readonly score: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function bezierPt(r: CurveRunner, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * r.p0x + 2 * u * t * r.cx + t * t * r.p2x,
    y: u * u * r.p0y + 2 * u * t * r.cy + t * t * r.p2y,
  };
}

function spawnRunner(w: number, h: number, rand: () => number, hazard: boolean): CurveRunner {
  const leftToRight = rand() > 0.5;
  const p0x = leftToRight ? -10 : w + 10;
  const p2x = leftToRight ? w + 10 : -10;
  const p0y = 52 + rand() * (h - 80);
  const p2y = 52 + rand() * (h - 80);
  const cx = 60 + rand() * (w - 120);
  const cy = 44 + rand() * (h - 68);
  return {
    p0x,
    p0y,
    cx,
    cy,
    p2x,
    p2y,
    t: 0,
    speed: hazard ? 0.34 + rand() * 0.16 : 0.24 + rand() * 0.12,
    hazard,
  };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_06_echo_bezier",
    parentId: "gen_05_doppler_graph",
    generation: 6,
    title: "Echo Bezier",
    primitives: ["echo_delay", "bezier_intercept"],
    mechanicFamily: "spatial",
    tempoClass: "reflex",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    const px = w * 0.5;
    const py = h * 0.52;
    return {
      px,
      py,
      history: [{ x: px, y: py }],
      runners: [
        spawnRunner(w, h, rand, false),
        spawnRunner(w, h, rand, false),
        spawnRunner(w, h, rand, false),
        spawnRunner(w, h, rand, true),
        spawnRunner(w, h, rand, true),
      ],
      swapCd: 0,
      score: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    if (!s.alive) return s;

    const echo = s.history[0] ?? { x: s.px, y: s.py };
    let swapCd = Math.max(0, s.swapCd - dt);
    let px = s.px;
    let py = s.py;

    if (input.secondary && swapCd <= 0 && Math.hypot(px - echo.x, py - echo.y) > 22) {
      px = echo.x;
      py = echo.y;
      swapCd = 0.65;
    } else {
      const spd = input.primary ? 280 : 185;
      px = clamp(px + input.moveX * spd * dt, 16, s.w - 16);
      py = clamp(py + input.moveY * spd * dt, 40, s.h - 16);
    }

    const history = [...s.history, { x: px, y: py }];
    while (history.length > 18) history.shift();
    const curEcho = history[0];

    let score = s.score;
    let alive = true;
    const runners: CurveRunner[] = [];
    for (const r of s.runners) {
      const nt = r.t + r.speed * dt;
      if (nt >= 1) {
        runners.push(spawnRunner(s.w, s.h, rand, r.hazard));
        continue;
      }
      const pos = bezierPt(r, nt);
      const dPlayer = Math.hypot(px - pos.x, py - pos.y);
      const dEcho = Math.hypot(curEcho.x - pos.x, curEcho.y - pos.y);

      if (r.hazard) {
        if (dPlayer < 17) alive = false;
        runners.push({ ...r, t: nt });
      } else {
        if (dEcho < 25) {
          score += 3; // Echo intercept bonus
          runners.push(spawnRunner(s.w, s.h, rand, false));
        } else if (dPlayer < 24) {
          score += 1;
          runners.push(spawnRunner(s.w, s.h, rand, false));
        } else {
          runners.push({ ...r, t: nt });
        }
      }
    }

    return {
      px,
      py,
      history,
      runners,
      swapCd,
      score,
      alive,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    const echo = s.history[0] ?? { x: s.px, y: s.py };
    let minTarget = diag;
    let minHaz = diag;
    for (const r of s.runners) {
      const pos = bezierPt(r, r.t);
      const d = Math.hypot(s.px - pos.x, s.py - pos.y);
      if (r.hazard) minHaz = Math.min(minHaz, d);
      else minTarget = Math.min(minTarget, d);
    }
    const echoDist = Math.hypot(s.px - echo.x, s.py - echo.y);
    const progress = clamp(0.6 * (1 - minTarget / diag) + 0.4 * Math.min(1, minHaz / 130), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        echoDist / diag,
        minTarget / diag,
        minHaz / diag,
        s.swapCd / 0.65,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    ctx.fillStyle = "#070b14";
    ctx.fillRect(0, 0, w, h);

    for (const r of s.runners) {
      ctx.strokeStyle = r.hazard ? "rgba(244, 63, 94, 0.28)" : "rgba(56, 189, 248, 0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r.p0x, r.p0y);
      ctx.quadraticCurveTo(r.cx, r.cy, r.p2x, r.p2y);
      ctx.stroke();

      const pos = bezierPt(r, r.t);
      ctx.fillStyle = r.hazard ? "#fb7185" : "#38bdf8";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r.hazard ? 9 : 8, 0, Math.PI * 2);
      ctx.fill();
    }

    if (s.history.length > 1) {
      ctx.strokeStyle = "rgba(167, 139, 250, 0.5)";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(s.history[0].x, s.history[0].y);
      for (let i = 1; i < s.history.length; i++) {
        ctx.lineTo(s.history[i].x, s.history[i].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#a78bfa";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(s.history[0].x, s.history[0].y, 12, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = s.alive ? "#34d399" : "#64748b";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0b1120";
    ctx.fillRect(0, 0, w, 30);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`ECHO-BEZIER ${s.score}  CD ${s.swapCd.toFixed(1)}  T ${s.ticks}`, 14, 20);
  },
};

export default genome;
