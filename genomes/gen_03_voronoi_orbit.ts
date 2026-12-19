import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";

interface Site {
  readonly x: number;
  readonly y: number;
  readonly owner: number; // 0 = neutral/rival, 1 = player
  readonly phase: number;
}

interface S extends Record<string, unknown> {
  readonly px: number;
  readonly py: number;
  readonly vx: number;
  readonly vy: number;
  readonly sites: readonly Site[];
  readonly activeIdx: number;
  readonly tethered: boolean;
  readonly claimFlash: number;
  readonly score: number;
  readonly ownedCount: number;
  readonly alive: boolean;
  readonly ticks: number;
  readonly w: number;
  readonly h: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function makeSites(w: number, h: number, rand: () => number): Site[] {
  const pts: Site[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + rand() * 0.4;
    const rad = i % 2 === 0 ? 118 : 82;
    pts.push({
      x: clamp(w * 0.5 + Math.cos(angle) * rad * 1.25, 48, w - 48),
      y: clamp(h * 0.52 + Math.sin(angle) * rad, 56, h - 36),
      owner: i === 0 ? 1 : 0,
      phase: i * 1.05,
    });
  }
  return pts;
}

function nearestSite(px: number, py: number, sites: readonly Site[]): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < sites.length; i++) {
    const d = (px - sites[i].x) ** 2 + (py - sites[i].y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export const genome: GenomeModule<S> = {
  meta: {
    id: "gen_03_voronoi_orbit",
    parentId: "gen_02_synapse_slingshot",
    generation: 3,
    title: "Voronoi Orbit",
    primitives: ["orbital_slingshot", "voronoi_territory"],
    mechanicFamily: "puzzle",
    tempoClass: "tactical",
  },

  init(_seed: number, w: number, h: number, rand: () => number): S {
    const sites = makeSites(w, h, rand);
    return {
      px: w * 0.5,
      py: h * 0.52,
      vx: 65,
      vy: -45,
      sites,
      activeIdx: 0,
      tethered: false,
      claimFlash: 0,
      score: 0,
      ownedCount: 1,
      alive: true,
      ticks: 0,
      w,
      h,
    };
  },

  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    const activeIdx = nearestSite(s.px, s.py, s.sites);
    const anchor = s.sites[activeIdx];
    let vx = s.vx + input.moveX * 360 * dt;
    let vy = s.vy + input.moveY * 360 * dt;

    const tethered = input.primary;
    if (tethered) {
      const rx = anchor.x - s.px;
      const ry = anchor.y - s.py;
      const rDist = Math.max(18, Math.hypot(rx, ry));
      const nx = rx / rDist;
      const ny = ry / rDist;
      const tx = -ny;
      const ty = nx;
      vx += (nx * 240 + tx * 220) * dt;
      vy += (ny * 240 + ty * 220) * dt;
    }

    vx *= 0.94;
    vy *= 0.94;
    let px = s.px + vx * dt;
    let py = s.py + vy * dt;
    if (px < 18 || px > s.w - 18) { vx = -vx * 0.8; px = clamp(px, 18, s.w - 18); }
    if (py < 42 || py > s.h - 18) { vy = -vy * 0.8; py = clamp(py, 42, s.h - 18); }

    let score = s.score;
    let claimFlash = Math.max(0, s.claimFlash - 1);
    const sites: Site[] = s.sites.map((site, i) => {
      const angle = s.ticks * 0.01 + site.phase;
      const nx = clamp(site.x + Math.cos(angle) * 14 * dt, 40, s.w - 40);
      const ny = clamp(site.y + Math.sin(angle * 0.8) * 12 * dt, 54, s.h - 30);
      let owner = site.owner;
      const d = Math.hypot(px - nx, py - ny);
      if (i === activeIdx && input.secondary && owner === 0 && d < 110) {
        owner = 1;
        score += 3;
        claimFlash = 8;
      }
      return { x: nx, y: ny, owner, phase: site.phase };
    });

    // Periodic rival flip on a random owned cell after all are owned to keep game dynamic
    let ownedCount = sites.reduce((acc, st) => acc + st.owner, 0);
    if (ownedCount === sites.length) {
      score += 8;
      const flipped = sites.map((st, idx) => ({
        ...st,
        owner: idx === Math.floor(rand() * sites.length) ? 1 : 0,
      }));
      return {
        px, py, vx, vy, sites: flipped, activeIdx, tethered, claimFlash: 14,
        score, ownedCount: 1, alive: true, ticks: s.ticks + 1, w: s.w, h: s.h,
      };
    }

    if (s.ticks % 70 === 69 && ownedCount > 1) {
      const rivalIdx = Math.floor(rand() * sites.length);
      if (rivalIdx !== activeIdx && sites[rivalIdx].owner === 1) {
        sites[rivalIdx] = { ...sites[rivalIdx], owner: 0 };
        ownedCount -= 1;
      }
    }

    if (s.ticks % 30 === 29) {
      score += ownedCount;
    }

    return {
      px, py, vx, vy, sites, activeIdx, tethered, claimFlash,
      score, ownedCount, alive: true, ticks: s.ticks + 1, w: s.w, h: s.h,
    };
  },

  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    let minUnowned = diag;
    for (const st of s.sites) {
      if (st.owner === 0) {
        minUnowned = Math.min(minUnowned, Math.hypot(s.px - st.x, s.py - st.y));
      }
    }
    const progress = clamp(0.55 * (s.ownedCount / s.sites.length) + 0.45 * (1 - minUnowned / diag), 0, 1);
    return {
      score: s.score,
      alive: s.alive,
      progress,
      metrics: [
        s.px / s.w,
        s.py / s.h,
        s.ownedCount / s.sites.length,
        minUnowned / diag,
        s.activeIdx / s.sites.length,
        Math.hypot(s.vx, s.vy) / 260,
      ],
    };
  },

  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    const cw = 20;
    const ch = 16;
    for (let y = 32; y < h; y += ch) {
      for (let x = 0; x < w; x += cw) {
        const idx = nearestSite(x + cw * 0.5, y + ch * 0.5, s.sites);
        const owned = s.sites[idx].owner === 1;
        const active = idx === s.activeIdx;
        if (owned) {
          ctx.fillStyle = active ? "#115e59" : "#0f3d47";
        } else {
          ctx.fillStyle = active ? "#3b1d36" : "#16182c";
        }
        ctx.fillRect(x, y, cw - 1, ch - 1);
      }
    }

    if (s.tethered) {
      const a = s.sites[s.activeIdx];
      ctx.strokeStyle = "#5eead4";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(s.px, s.py);
      ctx.stroke();
    }

    for (let i = 0; i < s.sites.length; i++) {
      const st = s.sites[i];
      ctx.fillStyle = st.owner === 1 ? "#2dd4bf" : "#f472b6";
      ctx.beginPath();
      ctx.arc(st.x, st.y, i === s.activeIdx ? 11 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = i === s.activeIdx ? 2 : 1;
      ctx.stroke();
    }

    ctx.fillStyle = s.claimFlash > 0 ? "#fde047" : "#f8fafc";
    ctx.beginPath();
    ctx.arc(s.px, s.py, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#090d16";
    ctx.fillRect(0, 0, w, 32);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`VORONOI ${s.score}  CELLS ${s.ownedCount}/${s.sites.length}  T ${s.ticks}`, 14, 21);
  },
};

export default genome;
