"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Gamepad2, Pause, Play, RotateCcw, Shuffle, AlertTriangle } from "lucide-react";
import type { GenomeRecord } from "@/lib/autopoiesis";

interface Props {
  genome: GenomeRecord;
}

type ControlMode = "human" | "rhea" | "random";

interface HudState {
  score: number;
  progress: number;
  alive: boolean;
  tick: number;
  fps: number;
  seed: number;
}

export function LiveArena({ genome }: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const keysRef = useRef<Set<string>>(new Set());

  const [mode, setMode] = useState<ControlMode>("human");
  const [paused, setPaused] = useState(false);
  const [seed, setSeed] = useState(101);
  const [ready, setReady] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudState>({
    score: 0,
    progress: 0,
    alive: true,
    tick: 0,
    fps: 60,
    seed: 101,
  });

  const postToIframe = useCallback((payload: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(payload, "*");
  }, []);

  const syncKeys = useCallback(() => {
    const k = keysRef.current;
    const left = k.has("ArrowLeft") || k.has("KeyA");
    const right = k.has("ArrowRight") || k.has("KeyD");
    const up = k.has("ArrowUp") || k.has("KeyW");
    const down = k.has("ArrowDown") || k.has("KeyS");
    const primary = k.has("Space") || k.has("KeyJ");
    const secondary = k.has("ShiftLeft") || k.has("ShiftRight") || k.has("KeyK");

    postToIframe({
      type: "INPUT",
      input: {
        moveX: (right ? 1 : 0) - (left ? 1 : 0),
        moveY: (down ? 1 : 0) - (up ? 1 : 0),
        primary,
        secondary,
      },
    });
  }, [postToIframe]);

  // Reset state whenever specimen changes
  useEffect(() => {
    setReady(false);
    setRuntimeError(null);
    setPaused(false);
    setMode("human");
    setHud({ score: 0, progress: 0, alive: true, tick: 0, fps: 60, seed: 101 });
  }, [genome.id]);

  // Receive HUD telemetry & watchdog errors from sandboxed iframe
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "READY") {
        setReady(true);
        setRuntimeError(null);
      } else if (msg.type === "HUD") {
        setHud({
          score: Number(msg.score ?? 0),
          progress: Number(msg.progress ?? 0),
          alive: Boolean(msg.alive ?? true),
          tick: Number(msg.tick ?? 0),
          fps: Number(msg.fps ?? 60),
          seed: Number(msg.seed ?? 101),
        });
      } else if (msg.type === "ERROR") {
        setRuntimeError(String(msg.message ?? "Runtime error"));
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // Global keyboard bridge so arrow keys steer the canvas immediately
  useEffect(() => {
    const gameKeys = new Set([
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Space",
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "KeyJ",
      "KeyK",
      "ShiftLeft",
      "ShiftRight",
    ]);

    const onKeyDown = (e: KeyboardEvent) => {
      if (mode !== "human") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!gameKeys.has(e.code)) return;
      if (e.code.startsWith("Arrow") || e.code === "Space") {
        e.preventDefault();
      }
      keysRef.current.add(e.code);
      syncKeys();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!keysRef.current.has(e.code)) return;
      keysRef.current.delete(e.code);
      syncKeys();
    };

    const onBlur = () => {
      keysRef.current.clear();
      syncKeys();
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [mode, syncKeys]);

  const handleModeChange = (next: ControlMode) => {
    setMode(next);
    setPaused(false);
    setRuntimeError(null);
    postToIframe({ type: "MODE", mode: next });
  };

  const handleReset = (nextSeed = seed) => {
    setSeed(nextSeed);
    setPaused(false);
    setRuntimeError(null);
    postToIframe({ type: "RESET", seed: nextSeed });
  };

  const handleTogglePause = () => {
    const next = !paused;
    setPaused(next);
    postToIframe({ type: "PAUSE", paused: next });
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-[#060910]">
      {/* Arena Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#090d16] px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
              GEN {String(genome.generation).padStart(2, "0")}
            </span>
            <h2 className="text-sm font-semibold text-white">{genome.title}</h2>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-slate-400">
            {genome.id}.ts · {genome.niche}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#05070b] p-1">
          <button
            type="button"
            onClick={() => handleModeChange("human")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] transition ${
              mode === "human"
                ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            Human Play
          </button>
          <button
            type="button"
            onClick={() => handleModeChange("rhea")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] transition ${
              mode === "rhea"
                ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            RHEA Bot
          </button>
          <button
            type="button"
            onClick={() => handleModeChange("random")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] transition ${
              mode === "random"
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Shuffle className="h-3.5 w-3.5" />
            Random Bot
          </button>
        </div>
      </div>

      {/* Live Sandboxed Viewport */}
      <div className="relative aspect-[4/3] w-full bg-[#05070b]">
        {genome.hasSource ? (
          <iframe
            key={genome.id}
            ref={iframeRef}
            src={`/api/genome/${encodeURIComponent(genome.id)}/bundle`}
            sandbox="allow-scripts"
            title={`Live sandbox for ${genome.title}`}
            className="h-full w-full border-0"
          />
        ) : (
          <div className="flex h-full items-center justify-center font-mono text-xs text-slate-500">
            Source file missing in genomes/ (extinct fossil specimen)
          </div>
        )}

        {!ready && genome.hasSource && !runtimeError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#05070b]/80 font-mono text-xs text-cyan-300">
            Compiling {genome.id}.ts in sandbox…
          </div>
        )}

        {!hud.alive && mode === "human" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 backdrop-blur-[2px]">
            <span className="font-mono text-sm font-bold tracking-widest text-rose-400">
              ORGANISM TERMINATED · SCORE {hud.score.toFixed(1)}
            </span>
            <button
              type="button"
              onClick={() => handleReset(seed)}
              className="rounded-lg bg-cyan-500 px-4 py-1.5 font-mono text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Respawn Seed #{seed}
            </button>
          </div>
        )}

        {runtimeError && (
          <div className="absolute inset-x-4 bottom-4 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/90 px-3 py-2 font-mono text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="truncate">{runtimeError}</span>
          </div>
        )}
      </div>

      {/* Live Telemetry HUD & Transport Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 bg-[#090d16] px-4 py-3">
        <div className="flex items-center gap-5 font-mono text-xs">
          <div>
            <span className="block text-[10px] uppercase text-slate-500">Score</span>
            <span className="text-sm font-bold text-white">{hud.score.toFixed(1)}</span>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-slate-500">Progress</span>
            <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-all"
                style={{ width: `${Math.round(Math.min(1, Math.max(0, hud.progress)) * 100)}%` }}
              />
            </div>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-slate-500">FPS</span>
            <span className="text-slate-200">{hud.fps}</span>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-slate-500">Seed</span>
            <span className="text-slate-200">#{hud.seed}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePause}
            className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-200 hover:border-slate-500"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {paused ? "Resume" : "Pause"}
          </button>
          <button
            type="button"
            onClick={() => handleReset(seed)}
            className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-200 hover:border-slate-500"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => handleReset(Math.floor(Math.random() * 900) + 100)}
            className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-300 hover:border-cyan-500/60 hover:text-cyan-300"
          >
            New Seed
          </button>
        </div>
      </div>

      {/* Controls Legend */}
      <div className="border-t border-slate-800/60 bg-[#05070b] px-4 py-2 font-mono text-[11px] text-slate-500">
        Controls:{" "}
        <span className="text-slate-300">WASD / Arrows</span> Move ·{" "}
        <span className="text-slate-300">Space / J</span> Primary ·{" "}
        <span className="text-slate-300">Shift / K</span> Secondary · Switch to{" "}
        <span className="text-emerald-400">RHEA Bot</span> to watch the lookahead AI play live.
      </div>
    </div>
  );
}
