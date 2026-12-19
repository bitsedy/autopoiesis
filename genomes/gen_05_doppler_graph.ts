import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface NodePt {
  readonly x: number;
  readonly y: number;
  readonly adj: readonly number[];
}

interface Wave {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
}

interface S extends Record<string, unknown> {
  readonly curNode: number;
  readonly targetNode: number;
  readonly lerp: number;
  readonly px: number;
  readonly py: number;
  readonly beaconNode: number;
  readonly phaseInvert: number;
  readonly cooldown: number;
  readonly waves: readonly Wave[];
  readonly score: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function buildNodes(w: number, h: number): NodePt[] {
  const cx = w * 0.5;
  const cy = h * 0.53;
  const nodes: NodePt[] = [{ x: cx, y: cy, adj: [1, 2, 3, 4, 5, 6] }];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI * 0.5;
    const prev = ((i + 5) % 6) + 1;
    const next = ((i + 1) % 6) + 1;
    nodes.push({
      x: cx + Math.cos(a) * 145,
      y: cy + Math.sin(a) * 108,
      adj: [0, prev, next],
    });
  }
  return nodes;
}

function spawnWave(w: number, h: number, rand: () => number): Wave {
  const edge = Math.floor(rand() * 4);
  let x = 0;
  let y = 0;
  let vx = 0;
  let vy = 0;
  if (edge === 0) { x = 10; y = 50 + rand() * (h - 80); vx = 95 + rand() * 55; vy = (rand() - 0.5) * 40; }
  else if (edge === 1) { x = w - 10; y = 50 + rand() * (h - 80); vx = -(95 + rand() * 55); vy = (rand() - 0.5) * 40; }
  else if (edge === 2) { x = 40 + rand() * (w - 80); y = 40; vx = (rand() - 0.5) * 40; vy = 85 + rand() * 45; }
  else { x = 40 + rand() * (w - 80); y = h - 10; vx = (rand() - 0.5) * 40; vy = -(85 + rand() * 45); }
  return { x, y, vx, vy, radius: 10 };
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_05_doppler_graph",
    parentId: "gen_04_phyllotaxis_bloom",
    generation: 5,
    title: "Doppler Graph",
    primitives: ["doppler_sweep", "graph_traversal"],
    mechanicFamily: "rhythm",
    tempoClass: "tactical",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    const nodes = buildNodes(w, h);
    return {
      curNode: 0,
      targetNode: 0,
      lerp: 1,
      px: nodes[0].x,
      py: nodes[0].y,
      beaconNode: 1 + Math.floor(rand() * 6),
      phaseInvert: 0,
      cooldown: 0,
      waves: [spawnWave(w, h, rand), spawnWave(w, h, rand), spawnWave(w, h, rand)],
      score: 0,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    if (!s.alive) return s;

    const nodes = buildNodes(s.w, s.h);
    let curNode = s.curNode;
    let targetNode = s.targetNode;
    let lerp = s.lerp;

    if (lerp >= 1 && (input.moveX !== 0 || input.moveY !== 0)) {
      const origin = nodes[curNode];
      const mag = Math.hypot(input.moveX, input.moveY);
      const ix = input.moveX / mag;
      const iy = input.moveY / mag;
      let bestScore = 0.25;
      let chosen = curNode;
      for (const nIdx of origin.adj) {
        const dx = nodes[nIdx].x - origin.x;
        const dy = nodes[nIdx].y - origin.y;
        const d = Math.hypot(dx, dy);
        const dot = (dx / d) * ix + (dy / d) * iy;
        if (dot > bestScore) {
          bestScore = dot;
          chosen = nIdx;
        }
      }
      if (chosen !== curNode) {
        targetNode = chosen;
        lerp = 0;
      }
    }

    if (lerp < 1) {
      const travelRate = input.primary ? 4.4 : 2.8;
      lerp = Math.min(1, lerp + travelRate * dt);
      if (lerp >= 1) curNode = targetNode;
    }

    const fromPt = nodes[s.curNode];
    const toPt = nodes[targetNode];
    const px = fromPt.x + (toPt.x - fromPt.x) * lerp;
    const py = fromPt.y + (toPt.y - fromPt.y) * lerp;

    let cooldown = Math.max(0, s.cooldown - dt);
    let phaseInvert = Math.max(0, s.phaseInvert - 1);
    if (input.secondary && cooldown <= 0) {
      phaseInvert = 14;
      cooldown = 0.7;
    }

    let score = s.score;
    let beaconNode = s.beaconNode;
    const bPt = nodes[beaconNode];
    if (Math.hypot(px - bPt.x, py - bPt.y) < 22) {
      score += input.primary ? 4 : 3;
      const pool = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== beaconNode);
      beaconNode = pool[Math.floor(rand() * pool.length)];
    }

    let alive = true;
    let minApproach = 0;
    const waves: Wave[] = [];
    for (const wv of s.waves) {
      const nx = wv.x + wv.vx * dt;
      const ny = wv.y + wv.vy * dt;
      if (nx < -24 || nx > s.w + 24 || ny < 20 || ny > s.h + 24) {
        waves.push(spawnWave(s.w, s.h, rand));
        continue;
      }
      const dx = px - nx;
      const dy = py - ny;
      const d = Math.max(1, Math.hypot(dx, dy));
      const approach = (wv.vx * dx + wv.vy * dy) / d; // >0 means approaching
      if (approach > minApproach) minApproach = approach;
      const dopplerR = clamp(10 + (approach / 140) * 10, 6, 22);
      if (d < dopplerR + 8) {
        if (phaseInvert > 0) {
          score += 2;
          waves.push(spawnWave(s.w, s.h, rand));
          continue;
        }
        alive = false;
      }
      waves.push({ x: nx, y: ny, vx: wv.vx, vy: wv.vy, radius: dopplerR });
    }

    return {
      curNode,
      targetNode,
      lerp,
      px,
      py,
      beaconNode,
      phaseInvert,
      cooldown,
      waves,
      score,
      alive,
      ticks: s.ticks + 1,
      w: s.w,
      h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const nodes = buildNodes(s.w, s.h);
    const diag = Math.hypot(s.w, s.h);
    const bPt = nodes[s.beaconNode];
    const bDist = Math.hypot(s.px - bPt.x, s.py - bPt.y);
    let minW = diag;
    for (const wv of s.waves) minW = Math.min(minW, Math.hypot(s.px - wv.x, s.py - wv.y));
    const progress = clamp(0.65 * (1 - bDist / diag) + 0.35 * Math.min(1, minW / 140), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        s.curNode / 6,
        s.beaconNode / 6,
        bDist / diag,
        minW / diag,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    const nodes = buildNodes(w, h);
    ctx.fillStyle = "#080c18";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "#1e3a5f";
    ctx.lineWidth = 2;
    for (let i = 0; i < nodes.length; i++) {
      for (const j of nodes[i].adj) {
        if (j > i) {
          ctx.beginPath();
          ctx.moveTo(nodes[i].x, nodes[i].y);
          ctx.lineTo(nodes[j].x, nodes[j].y);
          ctx.stroke();
        }
      }
    }

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const isBeacon = i === s.beaconNode;
      ctx.fillStyle = isBeacon ? "#22d3ee" : "#334155";
      ctx.beginPath();
      ctx.arc(n.x, n.y, isBeacon ? 14 : 9, 0, Math.PI * 2);
      ctx.fill();
      if (isBeacon) {
        ctx.strokeStyle = "#cffafe";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(n.x, n.y, 18 + (s.ticks % 12), 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (const wv of s.waves) {
      ctx.strokeStyle = wv.radius > 12 ? "#fb7185" : "#818cf8";
      ctx.lineWidth = wv.radius > 12 ? 3 : 2;
      ctx.beginPath();
      ctx.arc(wv.x, wv.y, wv.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = wv.radius > 12 ? "#f43f5e" : "#6366f1";
      ctx.beginPath();
      ctx.arc(wv.x, wv.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (s.phaseInvert > 0) {
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.px, s.py, 22, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = s.alive ? "#34d399" : "#64748b";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`DOPPLER ${s.score}  NODE ${s.curNode}  T ${s.ticks}`, 14, 22);
  },
};

export default genome;
