// harness/genome-contract.ts
// IMMUTABLE CONTRACT — DO NOT MODIFY DURING EVOLUTION

export type MechanicFamily =
  | "physics"
  | "spatial"
  | "rhythm"
  | "puzzle"
  | "ecosystem"
  | "hybrid";

export type TempoClass = "contemplative" | "tactical" | "reflex";

export interface GenomeMeta {
  readonly id: string;
  readonly parentId: string | null;
  readonly generation: number;
  readonly title: string;
  readonly primitives: readonly [string, string];
  readonly mechanicFamily: MechanicFamily;
  readonly tempoClass: TempoClass;
}

export interface InputState {
  readonly moveX: -1 | 0 | 1;
  readonly moveY: -1 | 0 | 1;
  readonly primary: boolean;
  readonly secondary: boolean;
}

export interface Observation {
  /** Monotonic or unbounded scalar performance signal read by bots & humans. */
  readonly score: number;
  /** False ends the episode immediately. */
  readonly alive: boolean;
  /** Bounded [0, 1] dense shaping signal (e.g., survival/objective progress). */
  readonly progress: number;
  /** Up to 12 finite numeric state telemetry channels for entropy & novelty scoring. */
  readonly metrics: readonly number[];
}

export interface GenomeModule<S extends Record<string, unknown> = Record<string, unknown>> {
  readonly meta: GenomeMeta;
  init(seed: number, width: number, height: number, rand: () => number): S;
  step(
    state: Readonly<S>,
    input: Readonly<InputState>,
    dt: number,
    rand: () => number
  ): S;
  observe(state: Readonly<S>): Observation;
  render(
    ctx: CanvasRenderingContext2D,
    state: Readonly<S>,
    width: number,
    height: number
  ): void;
}

/** Snapshot-capable Mulberry32 PRNG so planning bots can branch deterministically. */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  public next = (): number => {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  public getState(): number {
    return this.state;
  }

  public clone(): SeededRng {
    const copy = new SeededRng(0);
    copy.state = this.state;
    return copy;
  }
}

export const MAX_GENOME_LOC = 300;
export const MAX_STATE_BYTES = 262_144; // 256 KB cap to prevent clone thrashing

const BANNED_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "Math.random", regex: /\bMath\s*\.\s*random\b/ },
  { label: "Date/Time", regex: /\b(Date\s*\.\s*now|new\s+Date|performance\s*\.\s*now)\b/ },
  { label: "Network", regex: /\b(fetch|XMLHttpRequest|WebSocket|EventSource|navigator\.sendBeacon)\b/ },
  { label: "DOM/Global Escape", regex: /\b(window|document|globalThis|self|top|parent|frames)\b/ },
  { label: "Dynamic Eval", regex: /\b(eval|new\s+Function|importScripts)\b/ },
  { label: "Timers", regex: /\b(setTimeout|setInterval|requestAnimationFrame)\b/ },
  { label: "Storage", regex: /\b(localStorage|sessionStorage|indexedDB|caches)\b/ },
  { label: "Runtime Imports", regex: /^\s*import\s+(?!type\b)/m },
];

export interface StaticAuditResult {
  readonly passed: boolean;
  readonly loc: number;
  readonly violations: string[];
}

export function auditGenomeSource(source: string): StaticAuditResult {
  const violations: string[] = [];
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("//"));

  if (lines.length > MAX_GENOME_LOC) {
    violations.push(`LOC_EXCEEDED: ${lines.length} > ${MAX_GENOME_LOC}`);
  }

  for (const rule of BANNED_PATTERNS) {
    if (rule.regex.test(source)) {
      violations.push(`BANNED_API: ${rule.label}`);
    }
  }

  return { passed: violations.length === 0, loc: lines.length, violations };
}

export function validateObservation(obs: Observation): string | null {
  if (!obs || typeof obs !== "object") return "OBSERVATION_NOT_OBJECT";
  if (!Number.isFinite(obs.score)) return "SCORE_NON_FINITE";
  if (typeof obs.alive !== "boolean") return "ALIVE_NOT_BOOLEAN";
  if (!Number.isFinite(obs.progress) || obs.progress < 0 || obs.progress > 1) {
    return "PROGRESS_OUT_OF_RANGE";
  }
  if (!Array.isArray(obs.metrics) || obs.metrics.length === 0 || obs.metrics.length > 12) {
    return "METRICS_LENGTH_INVALID";
  }
  for (let i = 0; i < obs.metrics.length; i++) {
    if (!Number.isFinite(obs.metrics[i])) return `METRIC_${i}_NON_FINITE`;
  }
  return null;
}

/**
 * Interleaved determinism & purity smoke test.
 * Catches hidden module-scope mutable variables and non-cloneable state.
 */
export function verifyDeterminism(
  genome: GenomeModule,
  width = 480,
  height = 360
): { ok: boolean; reason?: string } {
  const probeInputs: InputState[] = [
    { moveX: 1, moveY: 0, primary: false, secondary: false },
    { moveX: 0, moveY: -1, primary: true, secondary: false },
    { moveX: -1, moveY: 1, primary: false, secondary: true },
  ];

  const rngA = new SeededRng(1337);
  const rngB = new SeededRng(1337);

  let stateA = genome.init(1337, width, height, rngA.next);
  let stateB = genome.init(1337, width, height, rngB.next);

  try {
    const serialized = JSON.stringify(stateA);
    if (serialized.length > MAX_STATE_BYTES) {
      return { ok: false, reason: `STATE_TOO_LARGE:${serialized.length}` };
    }
    stateA = structuredClone(stateA);
  } catch (err) {
    return { ok: false, reason: `STATE_NOT_CLONEABLE:${String(err)}` };
  }

  // Interleave ticks between A and B so any module-level mutable leak diverges immediately.
  for (let t = 0; t < 24; t++) {
    const input = probeInputs[t % probeInputs.length];
    stateA = genome.step(structuredClone(stateA), input, 1 / 60, rngA.next);
    stateB = genome.step(structuredClone(stateB), input, 1 / 60, rngB.next);

    const obsA = genome.observe(stateA);
    const obsB = genome.observe(stateB);
    const errA = validateObservation(obsA);
    if (errA) return { ok: false, reason: errA };

    if (JSON.stringify(obsA) !== JSON.stringify(obsB)) {
      return { ok: false, reason: `NON_DETERMINISTIC_AT_TICK_${t}` };
    }
  }

  return { ok: true };
}