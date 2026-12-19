"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  Code2,
  Cpu,
  Dna,
  GitBranch,
  Grid3X3,
  Image as ImageIcon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import type { GenomeRecord, LineagePayload } from "@/lib/autopoiesis";
import { PhylogeneticTree } from "./PhylogeneticTree";
import { MapElitesGrid } from "./MapElitesGrid";
import { LiveArena } from "./LiveArena";

interface Props {
  initialData: LineagePayload;
}

export function MissionControl({ initialData }: Props) {
  const [data, setData] = useState<LineagePayload>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [explorerTab, setExplorerTab] = useState<"tree" | "grid">("tree");
  const [dossierTab, setDossierTab] = useState<"telemetry" | "code" | "snapshot">("telemetry");
  const [showOverview, setShowOverview] = useState(true);
  const [selectedId, setSelectedId] = useState<string>(
    initialData.topGenomeId ?? initialData.genomes[0]?.id ?? ""
  );

  const selected: GenomeRecord | null = useMemo(() => {
    return data.genomes.find((g) => g.id === selectedId) ?? data.genomes[0] ?? null;
  }, [data.genomes, selectedId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/lineage", { cache: "no-store" });
      if (res.ok) {
        const fresh: LineagePayload = await res.json();
        setData(fresh);
      }
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#04060a] text-slate-100 selection:bg-cyan-500/30">
      {/* Subtle Technical Background Grid */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:28px_28px] opacity-25" />

      <div className="relative mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        {/* Top Command Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 shadow-[0_0_24px_rgba(16,185,129,0.2)]">
              <Dna className="h-6 w-6 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-mono text-xl font-bold tracking-tight text-white">
                  AUTOPOIESIS
                </h1>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-emerald-300">
                  Autonomous Software Foundry
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Self-inspired, self-playtested, Darwinian HTML5 micro-worlds evolved inside Google Antigravity.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs ${
                data.seal.verified
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-300"
              }`}
            >
              {data.seal.verified ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <ShieldAlert className="h-4 w-4" />
              )}
              {data.seal.verified
                ? `HARNESS SEAL OK (${data.seal.checkedFiles} SHA-256)`
                : `SEAL WARNING: ${data.seal.error}`}
            </div>

            <button
              type="button"
              onClick={() => setShowOverview((v) => !v)}
              className="rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 font-mono text-xs text-slate-300 hover:border-slate-600"
            >
              {showOverview ? "Hide Overview" : "What Is This?"}
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono text-xs text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Sync Lineage
            </button>
          </div>
        </header>

        {/* System Overview & 4-Stage Closed Loop Strip */}
        {showOverview && (
          <section className="mt-5 grid gap-4 rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#080d17] via-[#060910] to-[#071112] p-5 lg:grid-cols-12">
            <div className="flex flex-col justify-between lg:col-span-5">
              <div>
                <div className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-widest text-cyan-400">
                  <Sparkles className="h-3.5 w-3.5" />
                  Zero Human Prompts · Closed Evolutionary Loop
                </div>
                <h2 className="mt-2 text-lg font-semibold leading-snug text-white">
                  Software that invents, playtests, and breeds itself overnight.
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Starting from a single 40-line primordial seed, Antigravity collides unrelated
                  mathematical and physical primitives inside isolated Git worktrees, duels every
                  candidate in a sandboxed browser using a lookahead RHEA planner against chaotic
                  baselines, and promotes only genuinely playable, high-agency organisms into the
                  MAP-Elites archive.
                </p>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-slate-800/80 bg-[#05070b] p-2.5">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Species</span>
                  <div className="mt-0.5 font-mono text-lg font-bold text-white">
                    {data.genomes.length}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800/80 bg-[#05070b] p-2.5">
                  <span className="font-mono text-[10px] uppercase text-slate-500">MAP-Elites</span>
                  <div className="mt-0.5 font-mono text-lg font-bold text-emerald-400">
                    {data.elitesCount}/{data.totalNiches}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800/80 bg-[#05070b] p-2.5">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Peak Fit</span>
                  <div className="mt-0.5 font-mono text-lg font-bold text-cyan-300">
                    {data.peakFitness.toFixed(3)}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:col-span-7">
              {[
                {
                  step: "01",
                  title: "Cross-Domain Primitive Collider",
                  body: "Randomly fuses two unrelated mechanisms (e.g. Fibonacci spirals + mitosis, Voronoi cells + slingshot gravity) under a strict 300-LOC pure TypeScript contract.",
                },
                {
                  step: "02",
                  title: "Sandboxed Browser & Bot Duel",
                  body: "Executes inside a zero-network CSP iframe + Web Worker watchdog. A Rolling-Horizon Evolutionary planner duels Random and Constant-Action bots to prove real agency.",
                },
                {
                  step: "03",
                  title: "Polars Intrinsic Fitness",
                  body: "Computes Viability × (Skill-Gap Delta + Emergent Entropy + Visual/Behavioral Novelty) in Python/Polars with SHA-256 tamper protection.",
                },
                {
                  step: "04",
                  title: "Quality-Diversity Selection",
                  body: "Populates an 18-cell MAP-Elites grid (6 mechanic families × 3 tempos) so subtle puzzles and reflexes evolve in parallel without collapsing into clones.",
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="rounded-xl border border-slate-800/80 bg-[#05070b]/90 p-3.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-emerald-400">
                      {card.step}
                    </span>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-100">
                      {card.title}
                    </h3>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{card.body}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Explorer Toggle Bar */}
        <section className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#060910] p-1">
              <button
                type="button"
                onClick={() => setExplorerTab("tree")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-xs transition ${
                  explorerTab === "tree"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
                Phylogenetic Tree
              </button>
              <button
                type="button"
                onClick={() => setExplorerTab("grid")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-xs transition ${
                  explorerTab === "grid"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Grid3X3 className="h-3.5 w-3.5 text-cyan-400" />
                MAP-Elites Matrix
              </button>
            </div>

            <span className="hidden font-mono text-xs text-slate-500 sm:inline">
              Click any organism node to hot-load it into the live sandbox below
            </span>
          </div>

          {explorerTab === "tree" ? (
            <PhylogeneticTree
              genomes={data.genomes}
              selectedId={selected?.id ?? ""}
              onSelect={setSelectedId}
            />
          ) : (
            <MapElitesGrid
              genomes={data.genomes}
              selectedId={selected?.id ?? ""}
              onSelect={setSelectedId}
            />
          )}
        </section>

        {/* Main Stage: Live Playable Arena + Specimen Dossier */}
        {selected && (
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <LiveArena genome={selected} />
            </div>

            <div className="flex flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-[#060910] lg:col-span-5">
              {/* Dossier Header */}
              <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#090d16] px-4 py-3">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-cyan-400" />
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                    Specimen Dossier
                  </span>
                </div>
                <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#05070b] p-0.5 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDossierTab("telemetry")}
                    className={`flex items-center gap-1 rounded px-2 py-1 ${
                      dossierTab === "telemetry"
                        ? "bg-slate-800 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Activity className="h-3 w-3" />
                    Metrics
                  </button>
                  <button
                    type="button"
                    onClick={() => setDossierTab("code")}
                    className={`flex items-center gap-1 rounded px-2 py-1 ${
                      dossierTab === "code"
                        ? "bg-slate-800 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Code2 className="h-3 w-3" />
                    Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setDossierTab("snapshot")}
                    className={`flex items-center gap-1 rounded px-2 py-1 ${
                      dossierTab === "snapshot"
                        ? "bg-slate-800 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <ImageIcon className="h-3 w-3" />
                    PNG
                  </button>
                </div>
              </div>

              {/* Dossier Body */}
              <div className="flex-1 overflow-y-auto p-4">
                {dossierTab === "telemetry" && (
                  <div className="space-y-4">
                    {/* Primitives & Ancestry */}
                    <div className="rounded-lg border border-slate-800/80 bg-[#05070b] p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                          Collided Primitives
                        </span>
                        {selected.promoted && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                            <Trophy className="h-3 w-3" />
                            NICHE CHAMPION
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(selected.primitives.length > 0
                          ? selected.primitives
                          : ["primordial_seed"]
                        ).map((p) => (
                          <span
                            key={p}
                            className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-mono text-xs text-cyan-200"
                          >
                            {p}
                          </span>
                        ))}
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-slate-800/70 pt-2.5 font-mono text-[11px] text-slate-400">
                        <span>
                          Parent:{" "}
                          {selected.parentId ? (
                            <button
                              type="button"
                              onClick={() => setSelectedId(selected.parentId!)}
                              className="text-cyan-400 underline decoration-cyan-500/40 hover:text-cyan-300"
                            >
                              {selected.parentId}
                            </button>
                          ) : (
                            <span className="text-slate-500">None (Gen 0 Root)</span>
                          )}
                        </span>
                        <span>{selected.loc} LOC</span>
                      </div>
                    </div>

                    {/* Core Fitness Breakdown */}
                    <div className="space-y-2.5">
                      {[
                        {
                          label: "Composite Fitness",
                          value: selected.fitness,
                          max: 1,
                          bar: "bg-emerald-400",
                          fmt: selected.fitness.toFixed(4),
                        },
                        {
                          label: "Skill-Gap Delta (Δ_skill)",
                          value: Math.max(0, selected.deltaSkill),
                          max: Math.max(1, data.peakDeltaSkill),
                          bar: "bg-cyan-400",
                          fmt: selected.deltaSkill.toFixed(4),
                        },
                        {
                          label: "Emergent Entropy (H_emergent)",
                          value: selected.hEmergent,
                          max: 1,
                          bar: "bg-indigo-400",
                          fmt: selected.hEmergent.toFixed(4),
                        },
                        {
                          label: "Novelty Distance (D_novelty)",
                          value: selected.dNovelty,
                          max: 1,
                          bar: "bg-amber-400",
                          fmt: selected.dNovelty.toFixed(4),
                        },
                      ].map((m) => (
                        <div key={m.label}>
                          <div className="flex justify-between font-mono text-xs">
                            <span className="text-slate-400">{m.label}</span>
                            <span className="font-semibold text-slate-100">{m.fmt}</span>
                          </div>
                          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-900">
                            <div
                              className={`h-full rounded-full ${m.bar}`}
                              style={{
                                width: `${Math.min(100, Math.max(2, (m.value / m.max) * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Bot Duel Scoreboard */}
                    <div className="rounded-lg border border-slate-800/80 bg-[#05070b] p-3">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                        Automated Playtest Duel Scores
                      </span>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 text-center font-mono">
                        <div className="rounded border border-slate-800 bg-slate-950 p-2">
                          <span className="block text-[10px] text-slate-500">Random</span>
                          <span className="mt-0.5 block text-sm font-semibold text-amber-300">
                            {selected.meanRandom.toFixed(1)}
                          </span>
                        </div>
                        <div className="rounded border border-slate-800 bg-slate-950 p-2">
                          <span className="block text-[10px] text-slate-500">Best Const</span>
                          <span className="mt-0.5 block text-sm font-semibold text-slate-300">
                            {selected.bestConst.toFixed(1)}
                          </span>
                        </div>
                        <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2">
                          <span className="block text-[10px] text-emerald-300">RHEA AI</span>
                          <span className="mt-0.5 block text-sm font-bold text-emerald-200">
                            {selected.meanRhea.toFixed(1)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {dossierTab === "code" && (
                  <pre className="max-h-[430px] overflow-auto rounded-lg border border-slate-800 bg-[#04060a] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                    <code>{selected.sourceCode || "// Source file not found."}</code>
                  </pre>
                )}

                {dossierTab === "snapshot" && (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-slate-800 bg-[#04060a] p-4">
                    {selected.hasSnapshot ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/artifact/${encodeURIComponent(selected.id)}`}
                          alt={`Playwright render snapshot of ${selected.title}`}
                          className="w-full rounded border border-slate-800"
                        />
                        <span className="mt-2 font-mono text-[11px] text-slate-500">
                          dHash: {selected.dhash || "n/a"}
                        </span>
                      </>
                    ) : (
                      <span className="py-12 font-mono text-xs text-slate-500">
                        No Playwright PNG snapshot recorded for {selected.id}.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
