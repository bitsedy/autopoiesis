"use client";

import React from "react";
import type { GenomeRecord } from "@/lib/autopoiesis";

const MECHANIC_FAMILIES = [
  "physics",
  "spatial",
  "rhythm",
  "puzzle",
  "ecosystem",
  "hybrid",
] as const;

const TEMPO_CLASSES = ["contemplative", "tactical", "reflex"] as const;

interface Props {
  genomes: GenomeRecord[];
  selectedId: string;
  onSelect: (id: string) => void;
}

export function MapElitesGrid({ genomes, selectedId, onSelect }: Props) {
  const byNiche = new Map<string, GenomeRecord>();
  for (const g of genomes) {
    const key = `${g.mechanicFamily}:${g.tempoClass}`;
    const existing = byNiche.get(key);
    if (!existing || g.fitness > existing.fitness) {
      byNiche.set(key, g);
    }
  }

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#060910] p-4">
      <div className="mb-3 flex items-center justify-between text-xs">
        <span className="font-mono uppercase tracking-wider text-slate-300">
          MAP-Elites Behavioral Archive (6 Mechanic Families × 3 Tempo Classes)
        </span>
        <span className="font-mono text-emerald-400">
          {byNiche.size} / 18 Niches Colonized
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-2 text-left">
          <thead>
            <tr>
              <th className="w-28 font-mono text-[11px] uppercase tracking-wider text-slate-500">
                Tempo \ Family
              </th>
              {MECHANIC_FAMILIES.map((fam) => (
                <th
                  key={fam}
                  className="font-mono text-[11px] uppercase tracking-wider text-slate-400"
                >
                  {fam}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {TEMPO_CLASSES.map((tempo) => (
              <tr key={tempo}>
                <td className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                  {tempo}
                </td>
                {MECHANIC_FAMILIES.map((fam) => {
                  const niche = `${fam}:${tempo}`;
                  const cell = byNiche.get(niche);
                  const isSelected = cell?.id === selectedId;

                  if (!cell) {
                    return (
                      <td key={niche}>
                        <div className="flex h-20 flex-col items-center justify-center rounded-lg border border-dashed border-slate-800/90 bg-slate-950/50 text-center">
                          <span className="font-mono text-[10px] text-slate-600">
                            UNEXPLORED
                          </span>
                        </div>
                      </td>
                    );
                  }

                  const heat = Math.min(1, Math.max(0.15, cell.fitness));
                  return (
                    <td key={niche}>
                      <button
                        type="button"
                        onClick={() => onSelect(cell.id)}
                        style={{
                          backgroundColor: `rgba(16, 185, 129, ${(heat * 0.22).toFixed(2)})`,
                        }}
                        className={`flex h-20 w-full flex-col justify-between rounded-lg border p-2.5 text-left transition ${
                          isSelected
                            ? "border-cyan-400 ring-1 ring-cyan-400/60"
                            : "border-emerald-500/35 hover:border-emerald-400"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] text-emerald-300">
                            G{cell.generation}
                          </span>
                          <span className="font-mono text-xs font-bold text-white">
                            {cell.fitness.toFixed(3)}
                          </span>
                        </div>
                        <div className="truncate text-xs font-medium text-slate-100">
                          {cell.title}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          Δskill {cell.deltaSkill.toFixed(2)}
                        </div>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
