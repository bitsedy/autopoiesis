import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const REPO_ROOT = path.resolve(process.cwd(), "..");
export const HARNESS_DIR = path.join(REPO_ROOT, "harness");
export const GENOMES_DIR = path.join(REPO_ROOT, "genomes");
export const LINEAGE_DIR = path.join(REPO_ROOT, "lineage");
export const ARTIFACTS_DIR = path.join(LINEAGE_DIR, "artifacts");

export const MECHANIC_FAMILIES = [
  "physics",
  "spatial",
  "rhythm",
  "puzzle",
  "ecosystem",
  "hybrid",
] as const;

export const TEMPO_CLASSES = ["contemplative", "tactical", "reflex"] as const;

export interface GenomeRecord {
  id: string;
  parentId: string | null;
  generation: number;
  title: string;
  primitives: string[];
  mechanicFamily: string;
  tempoClass: string;
  niche: string;
  loc: number;
  viable: boolean;
  promoted: boolean;
  fitness: number;
  deltaSkill: number;
  hEmergent: number;
  dNovelty: number;
  meanRandom: number;
  bestConst: number;
  meanRhea: number;
  dhash: string;
  hasSource: boolean;
  hasSnapshot: boolean;
  sourceCode: string;
}

export interface HarnessSealStatus {
  verified: boolean;
  checkedFiles: number;
  error?: string;
}

export interface LineagePayload {
  seal: HarnessSealStatus;
  genomes: GenomeRecord[];
  elitesCount: number;
  totalNiches: number;
  topGenomeId: string | null;
  peakFitness: number;
  peakDeltaSkill: number;
}

export function sanitizeId(raw: string): string {
  const clean = raw.replace(/\.ts$/i, "").trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(clean)) {
    throw new Error(`INVALID_GENOME_ID: ${raw}`);
  }
  return clean;
}

export function resolveGenomeFile(id: string): string | null {
  const safeId = sanitizeId(id);
  const direct = path.join(GENOMES_DIR, `${safeId}.ts`);
  if (fs.existsSync(direct)) return direct;

  if (fs.existsSync(GENOMES_DIR)) {
    const files = fs.readdirSync(GENOMES_DIR).filter((f) => f.endsWith(".ts"));
    const match = files.find((f) => f.replace(/\.ts$/i, "") === safeId);
    if (match) return path.join(GENOMES_DIR, match);
  }
  return null;
}

export function verifyHarnessSeal(): HarnessSealStatus {
  const manifestPath = path.join(HARNESS_DIR, "MANIFEST.sha256");
  if (!fs.existsSync(manifestPath)) {
    return { verified: false, checkedFiles: 0, error: "MANIFEST.sha256 missing" };
  }
  try {
    const lines = fs
      .readFileSync(manifestPath, "utf8")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);

    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 2) continue;
      const expected = parts[0];
      const relFile = parts[1].replace(/^\*/, "");
      const fullPath = path.resolve(REPO_ROOT, relFile);
      if (!fs.existsSync(fullPath)) {
        return { verified: false, checkedFiles: 0, error: `Missing ${relFile}` };
      }
      const actual = crypto
        .createHash("sha256")
        .update(fs.readFileSync(fullPath))
        .digest("hex");
      if (actual !== expected) {
        return { verified: false, checkedFiles: 0, error: `Hash mismatch: ${relFile}` };
      }
    }
    return { verified: true, checkedFiles: lines.length };
  } catch (err) {
    return { verified: false, checkedFiles: 0, error: String(err) };
  }
}

function readArchiveParquetRows(): Record<string, unknown>[] {
  const parquetPath = path.join(LINEAGE_DIR, "archive.parquet");
  if (!fs.existsSync(parquetPath)) return [];

  const pyScript = [
    "import polars as pl, sys",
    "df = pl.read_parquet(sys.argv[1])",
    "print(df.write_json())",
  ].join("; ");

  const candidates = [
    path.join(REPO_ROOT, ".venv", "Scripts", "python.exe"),
    path.join(REPO_ROOT, ".venv", "bin", "python"),
    "python",
    "python3",
    "py",
  ];
  for (const bin of candidates) {
    try {
      const raw = execFileSync(bin, ["-c", pyScript, parquetPath], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        timeout: 8000,
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      continue;
    }
  }
  return [];
}

function parseMetaFromSource(source: string): {
  title?: string;
  primitives?: string[];
  parentId?: string | null;
} {
  const titleMatch = source.match(/title\s*:\s*["'`]([^"'`]+)["'`]/);
  const primMatch = source.match(/primitives\s*:\s*\[([^\]]+)\]/);
  const parentMatch = source.match(/parentId\s*:\s*(null|["'`]([^"'`]+)["'`])/);

  const primitives = primMatch
    ? primMatch[1]
        .split(",")
        .map((s) => s.replace(/["'`\s]/g, " ").trim())
        .filter(Boolean)
    : undefined;

  const parentId =
    parentMatch && parentMatch[1] !== "null" ? parentMatch[2] || null : null;

  return {
    title: titleMatch?.[1],
    primitives,
    parentId,
  };
}

function splitNiche(rawNiche: string): { family: string; tempo: string } {
  const parts = rawNiche.split(/:+/);
  return {
    family: (parts[0] || "hybrid").toLowerCase(),
    tempo: (parts[1] || "tactical").toLowerCase(),
  };
}

export function loadLineagePayload(): LineagePayload {
  const seal = verifyHarnessSeal();
  const elitesPath = path.join(LINEAGE_DIR, "elites.json");
  const elitesParsed: Record<string, unknown> = fs.existsSync(elitesPath)
    ? (JSON.parse(fs.readFileSync(elitesPath, "utf8")) as Record<string, unknown>)
    : {};

  // Support both nested { axes, cells: { "niche": { genomeId } } } and flat { "niche": { id } }
  const elitesCells: Record<string, Record<string, unknown>> =
    elitesParsed &&
    typeof elitesParsed.cells === "object" &&
    elitesParsed.cells !== null &&
    !Array.isArray(elitesParsed.cells)
      ? (elitesParsed.cells as Record<string, Record<string, unknown>>)
      : (elitesParsed as Record<string, Record<string, unknown>>);

  const eliteIds = new Set<string>();
  for (const val of Object.values(elitesCells)) {
    if (!val || typeof val !== "object") continue;
    const rawId = val.genomeId ?? val.id;
    if (typeof rawId === "string" && rawId.trim()) {
      eliteIds.add(rawId.replace(/\.ts$/i, ""));
    }
  }

  const parquetRows = readArchiveParquetRows();
  const byId = new Map<string, GenomeRecord>();

  // 1. Load records from archive.parquet
  for (const row of parquetRows) {
    const id = String(row.genome_id ?? row.id ?? "").replace(/\.ts$/i, "");
    if (!id) continue;

    const telemetryPath = path.join(ARTIFACTS_DIR, `${id}.telemetry.json`);
    const telemetry = fs.existsSync(telemetryPath)
      ? JSON.parse(fs.readFileSync(telemetryPath, "utf8"))
      : null;

    const sourceFile = resolveGenomeFile(id);
    const sourceCode = sourceFile ? fs.readFileSync(sourceFile, "utf8") : "";
    const parsed = sourceCode ? parseMetaFromSource(sourceCode) : {};

    const rawFamily = String(row.mechanic_family ?? telemetry?.meta?.mechanicFamily ?? "");
    const rawTempo = String(row.tempo_class ?? telemetry?.meta?.tempoClass ?? "");
    const parsedNiche =
      rawFamily && rawTempo
        ? { family: rawFamily.toLowerCase(), tempo: rawTempo.toLowerCase() }
        : splitNiche(String(row.cell_key ?? row.niche ?? "hybrid:tactical"));

    const parentRaw = String(
      row.parent_id ?? telemetry?.meta?.parentId ?? parsed.parentId ?? ""
    ).replace(/\.ts$/i, "");

    const primitives: string[] = Array.isArray(telemetry?.meta?.primitives)
      ? telemetry.meta.primitives.map(String)
      : parsed.primitives ?? [];

    const title =
      telemetry?.meta?.title ??
      parsed.title ??
      id
        .replace(/^gen_\d+_/, "")
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());

    const snapshotPath = path.join(ARTIFACTS_DIR, `${id}.png`);

    byId.set(id, {
      id,
      parentId: parentRaw && parentRaw !== "null" ? parentRaw : null,
      generation: Number(row.generation ?? telemetry?.meta?.generation ?? 0),
      title,
      primitives,
      mechanicFamily: parsedNiche.family,
      tempoClass: parsedNiche.tempo,
      niche: `${parsedNiche.family}:${parsedNiche.tempo}`,
      loc: Number(
        row.loc ?? telemetry?.audit?.loc ?? telemetry?.loc ?? sourceCode.split(/\r?\n/).length
      ),
      viable: row.viable === undefined ? true : Boolean(row.viable),
      promoted: eliteIds.has(id),
      fitness: Number(row.fitness ?? 0),
      deltaSkill: Number(row.delta_skill ?? 0),
      hEmergent: Number(row.h_emergent ?? 0),
      dNovelty: Number(row.d_novelty ?? 0),
      meanRandom: Number(row.random_mean_score ?? row.mean_random ?? 0),
      bestConst: Number(row.constant_best_score ?? row.best_const ?? 0),
      meanRhea: Number(row.rhea_mean_score ?? row.mean_rhea ?? 0),
      dhash: String(row.dhash ?? telemetry?.render?.dHash ?? telemetry?.dhashHex ?? ""),
      hasSource: Boolean(sourceFile),
      hasSnapshot: fs.existsSync(snapshotPath),
      sourceCode,
    });
  }

  // 2. Fallback: merge any genome files not yet in parquet (or if Python wasn't reachable)
  if (fs.existsSync(GENOMES_DIR)) {
    const files = fs.readdirSync(GENOMES_DIR).filter((f) => f.endsWith(".ts"));
    for (const file of files) {
      const id = file.replace(/\.ts$/i, "");
      if (byId.has(id)) continue;

      const sourceCode = fs.readFileSync(path.join(GENOMES_DIR, file), "utf8");
      const parsed = parseMetaFromSource(sourceCode);
      const telemetryPath = path.join(ARTIFACTS_DIR, `${id}.telemetry.json`);
      const telemetry = fs.existsSync(telemetryPath)
        ? JSON.parse(fs.readFileSync(telemetryPath, "utf8"))
        : null;

      const genMatch = id.match(/gen_(\d+)/i);
      const fam = String(telemetry?.meta?.mechanicFamily ?? "hybrid").toLowerCase();
      const tempo = String(telemetry?.meta?.tempoClass ?? "tactical").toLowerCase();
      const eliteEntry = Object.entries(elitesCells).find(([, v]) => {
        const rawId = v?.genomeId ?? v?.id;
        return String(rawId ?? "").replace(/\.ts$/i, "") === id;
      });

      byId.set(id, {
        id,
        parentId: parsed.parentId ?? null,
        generation: Number(telemetry?.meta?.generation ?? (genMatch ? Number(genMatch[1]) : 0)),
        title: telemetry?.meta?.title ?? parsed.title ?? id,
        primitives: Array.isArray(telemetry?.meta?.primitives)
          ? telemetry.meta.primitives.map(String)
          : parsed.primitives ?? [],
        mechanicFamily: fam,
        tempoClass: tempo,
        niche: `${fam}:${tempo}`,
        loc: Number(telemetry?.audit?.loc ?? telemetry?.loc ?? sourceCode.split(/\r?\n/).length),
        viable: telemetry ? Boolean(telemetry.ok) : true,
        promoted: eliteIds.has(id),
        fitness: Number(eliteEntry?.[1]?.fitness ?? 0),
        deltaSkill: Number(eliteEntry?.[1]?.deltaSkill ?? 0),
        hEmergent: Number(eliteEntry?.[1]?.hEmergent ?? 0),
        dNovelty: Number(eliteEntry?.[1]?.dNovelty ?? 0),
        meanRandom: 0,
        bestConst: 0,
        meanRhea: 0,
        dhash: String(telemetry?.render?.dHash ?? telemetry?.dhashHex ?? ""),
        hasSource: true,
        hasSnapshot: fs.existsSync(path.join(ARTIFACTS_DIR, `${id}.png`)),
        sourceCode,
      });
    }
  }

  const genomes = Array.from(byId.values()).sort(
    (a, b) => a.generation - b.generation || b.fitness - a.fitness
  );

  const sortedByFitness = [...genomes].sort((a, b) => b.fitness - a.fitness);
  const top = sortedByFitness[0] ?? null;
  const peakDeltaSkill = genomes.reduce((m, g) => Math.max(m, g.deltaSkill), 0);

  return {
    seal,
    genomes,
    elitesCount: Object.keys(elitesCells).length,
    totalNiches: MECHANIC_FAMILIES.length * TEMPO_CLASSES.length,
    topGenomeId: top?.id ?? null,
    peakFitness: top?.fitness ?? 0,
    peakDeltaSkill,
  };
}
