import type { GenomeModule, InputState, Observation } from "../harness/genome-contract";
interface S extends Record<string, unknown> { px: number; py: number; tx: number; ty: number; score: number; ticks: number; w: number; h: number; }
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const genome: GenomeModule<S> = {
  meta: { id: "gen_000_seed", parentId: null, generation: 0, title: "Primordial Seeker", primitives: ["momentum_drift", "target_attraction"], mechanicFamily: "spatial", tempoClass: "tactical" },
  init: (_seed, w, h, rand) => ({ px: w * 0.5, py: h * 0.5, tx: 40 + rand() * (w - 80), ty: 40 + rand() * (h - 80), score: 0, ticks: 0, w, h }),
  step(s: Readonly<S>, input: Readonly<InputState>, dt: number, rand: () => number): S {
    const spd = input.primary ? 260 : 170;
    const px = clamp(s.px + input.moveX * spd * dt, 14, s.w - 14);
    const py = clamp(s.py + input.moveY * spd * dt, 14, s.h - 14);
    let tx = input.secondary ? s.tx + (px - s.tx) * 0.04 : s.tx;
    let ty = input.secondary ? s.ty + (py - s.ty) * 0.04 : s.ty;
    let score = s.score;
    if (Math.hypot(px - tx, py - ty) <= 24) { score += 1; tx = 36 + rand() * (s.w - 72); ty = 36 + rand() * (s.h - 72); }
    return { px, py, tx, ty, score, ticks: s.ticks + 1, w: s.w, h: s.h };
  },
  observe(s: Readonly<S>): Observation {
    const diag = Math.hypot(s.w, s.h);
    const d = Math.hypot(s.px - s.tx, s.py - s.ty);
    return { score: s.score, alive: true, progress: clamp(1 - d / diag, 0, 1), metrics: [s.px / s.w, s.py / s.h, s.tx / s.w, s.ty / s.h, d / diag] };
  },
  render(ctx: CanvasRenderingContext2D, s: Readonly<S>, w: number, h: number): void {
    ctx.fillStyle = "#0b1020"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#38bdf8"; ctx.beginPath(); ctx.arc(s.tx, s.ty, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#34d399"; ctx.beginPath(); ctx.arc(s.px, s.py, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f8fafc"; ctx.font = "bold 16px monospace"; ctx.fillText(`SCORE ${s.score}  T ${s.ticks}`, 12, 24);
  },
}; export default genome;
