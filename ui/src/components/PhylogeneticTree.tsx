"use client";

import React, { useMemo } from "react";
import type { GenomeRecord } from "@/lib/autopoiesis";

interface Props {
  genomes: GenomeRecord[];
  selectedId: string;
  onSelect: (id: string) => void;
}

interface PositionedNode {
  genome: GenomeRecord;
  x: number;
  y: number;
  parentX: number | null;
  parentY: number | null;
  dashedParent: boolean;
}

export function PhylogeneticTree({ genomes, selectedId, onSelect }: Props) {
  const layout = useMemo(() => {
    if (genomes.length === 0) return { nodes: [] as PositionedNode[], width: 800, height: 280 };

    const byGen = new Map<number, GenomeRecord[]>();
    for (const g of genomes) {
      const list = byGen.get(g.generation) ?? [];
      list.push(g);
      byGen.set(g.generation, list);
    }

    const gens = Array.from(byGen.keys()).sort((a, b) => a - b);
    const colGap = 132;
    const padX = 76;
    const maxRows = Math.max(...gens.map((gen) => (byGen.get(gen) ?? []).length), 1);
    const height = Math.max(250, maxRows * 96 + 80);
    const width = Math.max(820, gens.length * colGap + padX * 2);

    const coords = new Map<string, { x: number; y: number }>();
    gens.forEach((gen, colIdx) => {
      const bucket = byGen.get(gen) ?? [];
      const x = padX + colIdx * colGap;
      bucket.forEach((g, rowIdx) => {
        const y = ((rowIdx + 1) / (bucket.length + 1)) * (height - 40) + 20;
        coords.set(g.id, { x, y });
      });
    });

    const rootId = genomes[0]?.id;
    const nodes: PositionedNode[] = genomes.map((g) => {
      const pos = coords.get(g.id) ?? { x: padX, y: height / 2 };
      const exactParent = g.parentId ? coords.get(g.parentId) : null;
      const fallbackParent =
        !exactParent && g.generation > 0 && rootId && rootId !== g.id
          ? coords.get(rootId) ?? null
          : null;

      const parentPos = exactParent ?? fallbackParent;
      return {
        genome: g,
        x: pos.x,
        y: pos.y,
        parentX: parentPos?.x ?? null,
        parentY: parentPos?.y ?? null,
        dashedParent: Boolean(!exactParent && fallbackParent),
      };
    });

    return { nodes, width, height };
  }, [genomes]);

  return (
    <div className="relative w-full overflow-x-auto rounded-xl border border-slate-800/90 bg-[#060910] p-3">
      <div className="mb-2 flex items-center justify-between px-2 text-xs text-slate-400">
        <span className="font-mono uppercase tracking-wider text-slate-300">
          Phylogenetic Lineage Graph (Gen 0 → Gen {genomes[genomes.length - 1]?.generation ?? 0})
        </span>
        <div className="flex items-center gap-4 font-mono text-[11px]">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            MAP-Elite
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-500" />
            Extinct / Fossil
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-cyan-300 bg-transparent" />
            Selected
          </span>
        </div>
      </div>

      <svg
        width={layout.width}
        height={layout.height}
        className="block select-none"
        role="img"
        aria-label="Evolutionary lineage tree"
      >
        <defs>
          <filter id="glow-emerald" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Subtle Generation Grid Lines */}
        {Array.from(new Set(layout.nodes.map((n) => n.x))).map((x, idx) => (
          <g key={x}>
            <line
              x1={x}
              y1={12}
              x2={x}
              y2={layout.height - 16}
              stroke="#111827"
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            <text
              x={x}
              y={14}
              textAnchor="middle"
              className="fill-slate-600 font-mono text-[10px]"
            >
              G{idx}
            </text>
          </g>
        ))}

        {/* Bezier Lineage Edges */}
        {layout.nodes.map((n) => {
          if (n.parentX === null || n.parentY === null) return null;
          const midX = (n.parentX + n.x) / 2;
          const isActive = n.genome.id === selectedId || n.genome.parentId === selectedId;
          return (
            <path
              key={`edge-${n.genome.id}`}
              d={`M ${n.parentX} ${n.parentY} C ${midX} ${n.parentY}, ${midX} ${n.y}, ${n.x} ${n.y}`}
              fill="none"
              stroke={isActive ? "#22d3ee" : n.genome.promoted ? "#10b98166" : "#33415566"}
              strokeWidth={isActive ? 2.2 : 1.4}
              strokeDasharray={n.dashedParent ? "4 4" : undefined}
            />
          );
        })}

        {/* Organism Nodes */}
        {layout.nodes.map((n) => {
          const isSelected = n.genome.id === selectedId;
          const radius = 11 + Math.min(9, n.genome.fitness * 12);
          const fill = n.genome.promoted ? "#10b981" : "#475569";

          return (
            <g
              key={n.genome.id}
              transform={`translate(${n.x}, ${n.y})`}
              onClick={() => onSelect(n.genome.id)}
              className="cursor-pointer transition-opacity hover:opacity-100"
            >
              {isSelected && (
                <circle
                  r={radius + 6}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
              )}
              <circle
                r={radius}
                fill={fill}
                fillOpacity={n.genome.promoted ? 0.22 : 0.15}
                stroke={isSelected ? "#38bdf8" : fill}
                strokeWidth={isSelected ? 2.5 : 1.8}
                filter={n.genome.promoted ? "url(#glow-emerald)" : undefined}
              />
              <text
                y={4}
                textAnchor="middle"
                className="fill-slate-100 font-mono text-[10px] font-semibold"
              >
                {n.genome.fitness.toFixed(2)}
              </text>
              <text
                y={radius + 15}
                textAnchor="middle"
                className={`font-sans text-[11px] font-medium ${
                  isSelected ? "fill-cyan-300" : "fill-slate-300"
                }`}
              >
                {n.genome.title.length > 16
                  ? `${n.genome.title.slice(0, 15)}…`
                  : n.genome.title}
              </text>
              <text
                y={radius + 27}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {n.genome.niche}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
