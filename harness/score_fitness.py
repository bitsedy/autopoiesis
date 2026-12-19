# harness/score_fitness.py
# IMMUTABLE EVALUATOR — DO NOT MODIFY DURING EVOLUTION

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
import statistics
import sys
from typing import Any

import polars as pl

REQUIRED_IMMUTABLE_FILES = (
    "harness/genome-contract.ts",
    "harness/bots.ts",
    "harness/watchdog-runner.ts",
    "harness/score_fitness.py",
)

MECHANIC_FAMILIES = ("physics", "spatial", "rhythm", "puzzle", "ecosystem", "hybrid")
TEMPO_CLASSES = ("contemplative", "tactical", "reflex")
NUM_MACRO_ACTIONS = 14
HIST_BINS = 16

ARCHIVE_SCHEMA: dict[str, pl.DataType] = {
    "genome_id": pl.String,
    "parent_id": pl.String,
    "generation": pl.Int64,
    "title": pl.String,
    "mechanic_family": pl.String,
    "tempo_class": pl.String,
    "cell_key": pl.String,
    "viable": pl.Boolean,
    "rejection_reasons": pl.String,
    "fitness": pl.Float64,
    "viability": pl.Float64,
    "delta_skill": pl.Float64,
    "h_emergent": pl.Float64,
    "d_novelty": pl.Float64,
    "action_sensitivity": pl.Float64,
    "action_entropy": pl.Float64,
    "metric_entropy": pl.Float64,
    "rhea_mean_score": pl.Float64,
    "random_mean_score": pl.Float64,
    "constant_best_score": pl.Float64,
    "rhea_mean_survival": pl.Float64,
    "avg_frame_ms": pl.Float64,
    "spatial_variance": pl.Float64,
    "temporal_variance": pl.Float64,
    "dhash": pl.String,
    "telemetry_path": pl.String,
    "screenshot_path": pl.String,
    "timestamp_utc": pl.String,
}


def verify_manifest(repo_root: Path, manifest_path: Path) -> tuple[bool, str | None]:
    if not manifest_path.exists():
        return False, f"MANIFEST_MISSING: {manifest_path}"

    entries: dict[str, str] = {}
    for raw_line in manifest_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        match = re.match(r"^([a-f0-9]{64})\s+\*?(.+)$", line, flags=re.IGNORECASE)
        if not match:
            return False, f"MANIFEST_MALFORMED_LINE: {line}"
        rel_path = match.group(2).replace("\\", "/")
        entries[rel_path] = match.group(1).lower()

    for req in REQUIRED_IMMUTABLE_FILES:
        if req not in entries:
            return False, f"MANIFEST_MISSING_ENTRY: {req}"

    for rel_path, expected in entries.items():
        target = repo_root / rel_path
        if not target.exists():
            return False, f"MANIFEST_TARGET_MISSING: {rel_path}"
        actual = hashlib.sha256(target.read_bytes()).hexdigest().lower()
        if actual != expected:
            return False, f"MANIFEST_HASH_MISMATCH: {rel_path} (expected {expected}, got {actual})"

    return True, None


def shannon_entropy_normalized(counts: list[int], num_categories: int) -> float:
    total = sum(counts)
    if total <= 0 or num_categories <= 1:
        return 0.0
    entropy = 0.0
    for c in counts:
        if c > 0:
            p = c / total
            entropy -= p * math.log2(p)
    return max(0.0, min(1.0, entropy / math.log2(num_categories)))


def compute_metric_entropy(episodes: list[dict[str, Any]]) -> float:
    traces: list[list[float]] = []
    for ep in episodes:
        for row in ep.get("metricTrace") or []:
            if isinstance(row, list) and row:
                traces.append([float(v) for v in row])

    if not traces:
        return 0.0

    num_channels = min(len(row) for row in traces)
    if num_channels <= 0:
        return 0.0

    channel_entropies: list[float] = []
    for k in range(num_channels):
        vals = [row[k] for row in traces if math.isfinite(row[k])]
        if not vals:
            channel_entropies.append(0.0)
            continue
        lo = min(vals)
        hi = max(vals)
        if hi - lo <= 1e-12:
            channel_entropies.append(0.0)
            continue
        bins = [0] * HIST_BINS
        span = hi - lo
        for v in vals:
            idx = int(((v - lo) / span) * HIST_BINS)
            if idx >= HIST_BINS:
                idx = HIST_BINS - 1
            elif idx < 0:
                idx = 0
            bins[idx] += 1
        channel_entropies.append(shannon_entropy_normalized(bins, HIST_BINS))

    return sum(channel_entropies) / len(channel_entropies)


def compute_action_entropy(rhea_episodes: list[dict[str, Any]]) -> float:
    counts = [0] * NUM_MACRO_ACTIONS
    for ep in rhea_episodes:
        for a in ep.get("actions") or []:
            if isinstance(a, int) and 0 <= a < NUM_MACRO_ACTIONS:
                counts[a] += 1
    return shannon_entropy_normalized(counts, NUM_MACRO_ACTIONS)


def dhash_hamming(hex_a: str, hex_b: str) -> int:
    try:
        a = int(hex_a, 16)
        b = int(hex_b, 16)
    except ValueError:
        return 64
    return (a ^ b).bit_count()


def compute_novelty(
    archive_df: pl.DataFrame | None,
    genome_id: str,
    dhash: str,
    behavior_vec: tuple[float, float, float, float],
) -> float:
    if archive_df is None or archive_df.height == 0:
        return 1.0

    peers = archive_df.filter(pl.col("genome_id") != genome_id)
    if peers.height == 0:
        return 1.0

    distances: list[float] = []
    for row in peers.iter_rows(named=True):
        row_dhash = str(row.get("dhash") or "0" * 16)
        visual_dist = dhash_hamming(dhash, row_dhash) / 64.0

        r_surv = float(row.get("rhea_mean_survival") or 0.0) / 360.0
        r_aent = float(row.get("action_entropy") or 0.0)
        r_ment = float(row.get("metric_entropy") or 0.0)
        r_sens = math.log1p(max(0.0, float(row.get("action_sensitivity") or 0.0))) / 5.0
        row_vec = (r_surv, r_aent, r_ment, r_sens)

        euclid = math.sqrt(sum((a - b) ** 2 for a, b in zip(behavior_vec, row_vec)))
        behav_dist = min(1.0, euclid / 2.0)
        distances.append(0.5 * visual_dist + 0.5 * behav_dist)

    distances.sort()
    k = min(5, len(distances))
    return sum(distances[:k]) / k


def atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def atomic_write_parquet(path: Path, df: pl.DataFrame) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    df.write_parquet(tmp)
    os.replace(tmp, path)


def load_or_init_elites(elites_path: Path) -> dict[str, Any]:
    if elites_path.exists():
        try:
            loaded = json.loads(elites_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("cells"), dict):
                return loaded
        except Exception:
            pass
    return {
        "axes": {
            "mechanicFamily": list(MECHANIC_FAMILIES),
            "tempoClass": list(TEMPO_CLASSES),
        },
        "cells": {},
        "updatedAt": None,
    }


def score_telemetry(
    telemetry: dict[str, Any],
    telemetry_path: Path,
    elites_path: Path,
    archive_path: Path,
    repo_root: Path,
) -> dict[str, Any]:
    ok = bool(telemetry.get("ok"))
    meta = telemetry.get("meta") if isinstance(telemetry.get("meta"), dict) else {}
    genome_id = str(meta.get("id") or telemetry_path.stem.replace(".telemetry", ""))
    parent_id = str(meta.get("parentId")) if meta.get("parentId") is not None else None
    generation = int(meta.get("generation") or 0)
    title = str(meta.get("title") or genome_id)
    mechanic_family = str(meta.get("mechanicFamily") or "")
    tempo_class = str(meta.get("tempoClass") or "")
    cell_key = f"{mechanic_family}:{tempo_class}"

    determinism = telemetry.get("determinism") if isinstance(telemetry.get("determinism"), dict) else {}
    det_ok = bool(determinism.get("ok"))
    action_sensitivity = float(telemetry.get("actionSensitivity") or 0.0)
    blocked_urls = telemetry.get("blockedUrls") or []

    rhea = list(telemetry.get("rhea") or [])
    random_eps = list(telemetry.get("random") or [])
    constant_eps = list(telemetry.get("constantSweep") or [])
    render = telemetry.get("render") if isinstance(telemetry.get("render"), dict) else {}

    snapshot_count = int(render.get("snapshotCount") or 0)
    avg_frame_ms = float(render.get("avgFrameMs") or 999.0)
    spatial_variance = float(render.get("spatialVariance") or 0.0)
    temporal_variance = float(render.get("temporalVariance") or 0.0)
    dhash = str(render.get("dHash") or "0" * 16)

    rejection_reasons: list[str] = []
    if not ok:
        rejection_reasons.append(f"telemetry_not_ok:{telemetry.get('stage')}:{telemetry.get('error')}")
    if not det_ok:
        rejection_reasons.append(f"determinism_failed:{determinism.get('reason')}")
    if action_sensitivity <= 0.0:
        rejection_reasons.append("zero_action_sensitivity")
    if snapshot_count == 0:
        rejection_reasons.append("no_replay_snapshots")
    if avg_frame_ms >= 16.0:
        rejection_reasons.append(f"frame_budget_exceeded:{avg_frame_ms:.2f}ms")
    if spatial_variance <= 1.0:
        rejection_reasons.append(f"blank_render:{spatial_variance:.3f}")
    if snapshot_count >= 2 and temporal_variance <= 0.1:
        rejection_reasons.append(f"static_render:{temporal_variance:.3f}")
    if len(blocked_urls) > 0:
        rejection_reasons.append(f"network_attempt:{len(blocked_urls)}")
    if not rhea or not random_eps or not constant_eps:
        rejection_reasons.append("missing_bot_episodes")

    valid_cell = mechanic_family in MECHANIC_FAMILIES and tempo_class in TEMPO_CLASSES
    if not valid_cell:
        rejection_reasons.append(f"invalid_cell_axes:{cell_key}")

    rhea_scores = [float(ep.get("finalScore") or 0.0) for ep in rhea]
    random_scores = [float(ep.get("finalScore") or 0.0) for ep in random_eps]
    constant_scores = [float(ep.get("finalScore") or 0.0) for ep in constant_eps]
    rhea_survivals = [float(ep.get("survivalTicks") or 0.0) for ep in rhea]

    rhea_mean_score = sum(rhea_scores) / len(rhea_scores) if rhea_scores else 0.0
    random_mean_score = sum(random_scores) / len(random_scores) if random_scores else 0.0
    constant_best_score = max(constant_scores) if constant_scores else 0.0
    rhea_mean_survival = sum(rhea_survivals) / len(rhea_survivals) if rhea_survivals else 0.0

    if rejection_reasons:
        viability = 0.0
        viable = False
    else:
        viability = min(1.0, rhea_mean_survival / 18.0)
        viable = viability > 0.0
        if not viable:
            rejection_reasons.append("zero_survival")

    baseline = max(random_mean_score, constant_best_score)
    all_scores = rhea_scores + random_scores + constant_scores
    pstdev = statistics.pstdev(all_scores) if len(all_scores) > 1 else 0.0
    scale = max(1.0, abs(baseline), pstdev)
    delta_skill = (rhea_mean_score - baseline) / scale

    metric_entropy = compute_metric_entropy(rhea + random_eps)
    action_entropy = compute_action_entropy(rhea)
    sensitivity_gate = (
        action_sensitivity / (action_sensitivity + 0.5) if action_sensitivity > 0.0 else 0.0
    )
    h_emergent = sensitivity_gate * (0.6 * metric_entropy + 0.4 * action_entropy)

    existing_archive: pl.DataFrame | None = None
    if archive_path.exists():
        existing_archive = pl.read_parquet(archive_path)

    behavior_vec = (
        rhea_mean_survival / 360.0,
        action_entropy,
        metric_entropy,
        math.log1p(max(0.0, action_sensitivity)) / 5.0,
    )
    d_novelty = compute_novelty(existing_archive, genome_id, dhash, behavior_vec)

    if viability == 0.0:
        fitness = 0.0
    else:
        skill_norm = 0.5 * (1.0 + math.tanh(delta_skill))
        fitness = viability * (0.45 * skill_norm + 0.30 * h_emergent + 0.25 * d_novelty)

    now_utc = datetime.now(timezone.utc).isoformat()
    try:
        rel_telemetry = telemetry_path.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        rel_telemetry = str(telemetry.get("telemetryPath") or telemetry_path.as_posix())
    screenshot_rel = str(telemetry.get("screenshotPath") or "")

    elites = load_or_init_elites(elites_path)
    elite_updated = False
    if viable and valid_cell:
        prev = elites["cells"].get(cell_key)
        if prev is None or fitness > float(prev.get("fitness", -1.0)):
            elites["cells"][cell_key] = {
                "genomeId": genome_id,
                "title": title,
                "generation": generation,
                "parentId": parent_id,
                "fitness": round(fitness, 6),
                "viability": round(viability, 6),
                "deltaSkill": round(delta_skill, 6),
                "hEmergent": round(h_emergent, 6),
                "dNovelty": round(d_novelty, 6),
                "dHash": dhash,
                "screenshotPath": screenshot_rel,
                "telemetryPath": rel_telemetry,
                "updatedAt": now_utc,
            }
            elite_updated = True
    elites["updatedAt"] = now_utc
    atomic_write_json(elites_path, elites)

    row_df = pl.DataFrame(
        [
            {
                "genome_id": genome_id,
                "parent_id": parent_id,
                "generation": generation,
                "title": title,
                "mechanic_family": mechanic_family,
                "tempo_class": tempo_class,
                "cell_key": cell_key,
                "viable": viable,
                "rejection_reasons": json.dumps(rejection_reasons),
                "fitness": fitness,
                "viability": viability,
                "delta_skill": delta_skill,
                "h_emergent": h_emergent,
                "d_novelty": d_novelty,
                "action_sensitivity": action_sensitivity,
                "action_entropy": action_entropy,
                "metric_entropy": metric_entropy,
                "rhea_mean_score": rhea_mean_score,
                "random_mean_score": random_mean_score,
                "constant_best_score": constant_best_score,
                "rhea_mean_survival": rhea_mean_survival,
                "avg_frame_ms": avg_frame_ms,
                "spatial_variance": spatial_variance,
                "temporal_variance": temporal_variance,
                "dhash": dhash,
                "telemetry_path": rel_telemetry,
                "screenshot_path": screenshot_rel,
                "timestamp_utc": now_utc,
            }
        ],
        schema=ARCHIVE_SCHEMA,
    )

    if existing_archive is not None:
        combined = pl.concat([existing_archive, row_df], how="vertical_relaxed")
    else:
        combined = row_df
    atomic_write_parquet(archive_path, combined)

    return {
        "ok": True,
        "genomeId": genome_id,
        "cellKey": cell_key,
        "viable": viable,
        "eliteUpdated": elite_updated,
        "promoted_to_elite": elite_updated,
        "rejectionReasons": rejection_reasons,
        "failure_reason": "; ".join(rejection_reasons) if rejection_reasons else None,
        "consoleErrors": list(telemetry.get("consoleErrors") or []),
        "fitness": round(fitness, 6),
        "viability": round(viability, 6),
        "deltaSkill": round(delta_skill, 6),
        "hEmergent": round(h_emergent, 6),
        "dNovelty": round(d_novelty, 6),
        "archiveRows": combined.height,
        "elitesPath": str(elites_path.as_posix()),
        "archivePath": str(archive_path.as_posix()),
    }


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent

    parser = argparse.ArgumentParser(description="Score playtest telemetry and update MAP-Elites.")
    parser.add_argument("telemetry", help="Path to telemetry JSON produced by watchdog-runner.ts")
    parser.add_argument("--elites", default="lineage/elites.json", help="Path to elites.json")
    parser.add_argument("--archive", default="lineage/archive.parquet", help="Path to archive.parquet")
    parser.add_argument(
        "--manifest", default="harness/MANIFEST.sha256", help="Path to MANIFEST.sha256"
    )
    args = parser.parse_args()

    manifest_path = (repo_root / args.manifest).resolve() if not Path(args.manifest).is_absolute() else Path(args.manifest)
    ok_manifest, err_manifest = verify_manifest(repo_root, manifest_path)
    if not ok_manifest:
        print(json.dumps({"ok": False, "stage": "manifest", "error": err_manifest}), file=sys.stderr)
        return 2

    telemetry_path = Path(args.telemetry)
    if not telemetry_path.is_absolute():
        telemetry_path = (repo_root / telemetry_path).resolve()
    if not telemetry_path.exists():
        print(
            json.dumps({"ok": False, "stage": "input", "error": f"TELEMETRY_NOT_FOUND: {telemetry_path}"}),
            file=sys.stderr,
        )
        return 1

    telemetry = json.loads(telemetry_path.read_text(encoding="utf-8"))
    elites_path = (repo_root / args.elites).resolve() if not Path(args.elites).is_absolute() else Path(args.elites)
    archive_path = (repo_root / args.archive).resolve() if not Path(args.archive).is_absolute() else Path(args.archive)

    summary = score_telemetry(telemetry, telemetry_path, elites_path, archive_path, repo_root)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
