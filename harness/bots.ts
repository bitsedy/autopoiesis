// harness/bots.ts
// IMMUTABLE EVALUATOR — DO NOT MODIFY DURING EVOLUTION

import { GenomeModule, InputState, Observation, SeededRng } from "./genome-contract";

export const MACRO_ACTIONS: readonly InputState[] = [
  { moveX: 0, moveY: 0, primary: false, secondary: false },   // 0: Idle
  { moveX: 0, moveY: -1, primary: false, secondary: false },  // 1: Up
  { moveX: 0, moveY: 1, primary: false, secondary: false },   // 2: Down
  { moveX: -1, moveY: 0, primary: false, secondary: false },  // 3: Left
  { moveX: 1, moveY: 0, primary: false, secondary: false },   // 4: Right
  { moveX: -1, moveY: -1, primary: false, secondary: false }, // 5: Up-Left
  { moveX: 1, moveY: -1, primary: false, secondary: false },  // 6: Up-Right
  { moveX: -1, moveY: 1, primary: false, secondary: false },  // 7: Down-Left
  { moveX: 1, moveY: 1, primary: false, secondary: false },   // 8: Down-Right
  { moveX: 0, moveY: 0, primary: true, secondary: false },    // 9: Primary
  { moveX: 0, moveY: 0, primary: false, secondary: true },    // 10: Secondary
  { moveX: -1, moveY: 0, primary: true, secondary: false },   // 11: Left+Primary
  { moveX: 1, moveY: 0, primary: true, secondary: false },    // 12: Right+Primary
  { moveX: 0, moveY: -1, primary: true, secondary: false },   // 13: Up+Primary
];

export interface EpisodeConfig {
  readonly width: number;
  readonly height: number;
  readonly dt: number;
  readonly frameSkip: number;   // Hold each decision for N ticks (6 ticks = 100ms)
  readonly maxDecisions: number; // 60 decisions * 6 ticks = 360 ticks (6s simulated)
}

export const DEFAULT_EPISODE_CONFIG: EpisodeConfig = {
  width: 480,
  height: 360,
  dt: 1 / 60,
  frameSkip: 6,
  maxDecisions: 60,
};

export interface EpisodeTrace {
  readonly finalScore: number;
  readonly survivalTicks: number;
  readonly actions: number[];
  readonly metricTrace: number[][];
  readonly replaySnapshots: Record<string, unknown>[];
}

export interface Policy {
  chooseAction(
    genome: GenomeModule,
    state: Readonly<Record<string, unknown>>,
    worldRng: SeededRng,
    cfg: EpisodeConfig
  ): number;
}

export class RandomMacroBot implements Policy {
  private readonly rng: SeededRng;
  constructor(seed: number) {
    this.rng = new SeededRng(seed);
  }
  chooseAction(): number {
    return Math.floor(this.rng.next() * MACRO_ACTIONS.length);
  }
}

export class ConstantActionBot implements Policy {
  constructor(private readonly actionIndex: number) {}
  chooseAction(): number {
    return this.actionIndex;
  }
}

/**
 * Rolling-Horizon Evolutionary Algorithm (RHEA).
 * Domain-agnostic lookahead planner operating strictly on Observation(score, progress, alive).
 */
export class RheaPlanningBot implements Policy {
  private readonly botRng: SeededRng;
  private bestPlan: number[] = [];
  private readonly horizon: number;
  private readonly populationSize: number;
  private readonly maxMsPerDecision: number;

  constructor(seed: number, horizon = 14, populationSize = 8, maxMsPerDecision = 20) {
    this.botRng = new SeededRng(seed);
    this.horizon = horizon;
    this.populationSize = populationSize;
    this.maxMsPerDecision = maxMsPerDecision;
  }

  private randomAction(): number {
    return Math.floor(this.botRng.next() * MACRO_ACTIONS.length);
  }

  private rollout(
    genome: GenomeModule,
    rootState: Readonly<Record<string, unknown>>,
    rootRng: SeededRng,
    plan: number[],
    cfg: EpisodeConfig
  ): number {
    let s = structuredClone(rootState);
    const rng = rootRng.clone();
    let lastObs: Observation = genome.observe(s);
    let aliveTicks = 0;

    for (let stepIdx = 0; stepIdx < plan.length; stepIdx++) {
      const action = MACRO_ACTIONS[plan[stepIdx]];
      for (let f = 0; f < cfg.frameSkip; f++) {
        s = genome.step(s, action, cfg.dt, rng.next);
        lastObs = genome.observe(s);
        if (!lastObs.alive) {
          return lastObs.score + 0.25 * lastObs.progress + 0.001 * aliveTicks - 1.0;
        }
        aliveTicks++;
      }
    }
    return lastObs.score + 0.25 * lastObs.progress + 0.001 * aliveTicks;
  }

  chooseAction(
    genome: GenomeModule,
    state: Readonly<Record<string, unknown>>,
    worldRng: SeededRng,
    cfg: EpisodeConfig
  ): number {
    const startMs = Date.now();

    // Warm-start by shifting the previous winning plan forward by 1 step.
    const seedPlan =
      this.bestPlan.length === this.horizon
        ? [...this.bestPlan.slice(1), this.randomAction()]
        : Array.from({ length: this.horizon }, () => this.randomAction());

    const candidates: number[][] = [seedPlan];
    for (let i = 1; i < this.populationSize; i++) {
      const mutated = seedPlan.map((a) => (this.botRng.next() < 0.28 ? this.randomAction() : a));
      candidates.push(mutated);
    }

    let bestValue = -Infinity;
    let winner = seedPlan;

    for (const plan of candidates) {
      if (Date.now() - startMs > this.maxMsPerDecision && bestValue > -Infinity) break;
      const val = this.rollout(genome, state, worldRng, plan, cfg);
      if (val > bestValue) {
        bestValue = val;
        winner = plan;
      }
    }

    this.bestPlan = winner;
    return winner[0];
  }
}

export function runEpisode(
  genome: GenomeModule,
  seed: number,
  policy: Policy,
  cfg: EpisodeConfig = DEFAULT_EPISODE_CONFIG,
  captureReplay = false
): EpisodeTrace {
  const worldRng = new SeededRng(seed);
  let state = genome.init(seed, cfg.width, cfg.height, worldRng.next);
  const actions: number[] = [];
  const metricTrace: number[][] = [];
  const replaySnapshots: Record<string, unknown>[] = [];
  let survivalTicks = 0;
  let lastObs = genome.observe(state);

  for (let d = 0; d < cfg.maxDecisions; d++) {
    if (!lastObs.alive) break;
    const actionIdx = policy.chooseAction(genome, state, worldRng, cfg);
    actions.push(actionIdx);
    const input = MACRO_ACTIONS[actionIdx];

    for (let f = 0; f < cfg.frameSkip; f++) {
      state = genome.step(state, input, cfg.dt, worldRng.next);
      lastObs = genome.observe(state);
      survivalTicks++;
      if (!lastObs.alive) break;
    }

    metricTrace.push([...lastObs.metrics]);
    if (captureReplay && d % 5 === 0) {
      replaySnapshots.push(structuredClone(state));
    }
  }

  return {
    finalScore: lastObs.score,
    survivalTicks,
    actions,
    metricTrace,
    replaySnapshots,
  };
}

/**
 * Action-Sensitivity Probe:
 * Runs two contrasting action streams on the EXACT same seed to expose fake PRNG-noise entropy.
 */
export function measureActionSensitivity(
  genome: GenomeModule,
  seed: number,
  cfg: EpisodeConfig = DEFAULT_EPISODE_CONFIG
): number {
  const traceA = runEpisode(genome, seed, new ConstantActionBot(3), { ...cfg, maxDecisions: 20 });
  const traceB = runEpisode(genome, seed, new ConstantActionBot(12), { ...cfg, maxDecisions: 20 });

  const len = Math.min(traceA.metricTrace.length, traceB.metricTrace.length);
  if (len === 0) return 0;

  let diffSum = Math.abs(traceA.finalScore - traceB.finalScore);
  for (let t = 0; t < len; t++) {
    const a = traceA.metricTrace[t];
    const b = traceB.metricTrace[t];
    for (let k = 0; k < Math.min(a.length, b.length); k++) {
      diffSum += Math.abs(a[k] - b[k]);
    }
  }
  return diffSum / len;
}