import React, { useEffect, useRef } from 'react';
import { ArenaSpec } from '../shared/types.ts';
import { generateArenaTerrain } from '../game/terrainGenerator.ts';

interface ArenaPreviewTileProps {
  arena: ArenaSpec;
  selected: boolean;
  onSelect: () => void;
}

const previewCache = new Map<string, string>();

export const ArenaPreviewTile: React.FC<ArenaPreviewTileProps> = ({ arena, selected, onSelect }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cached = previewCache.get(arena.id);
    if (cached) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = cached;
      return;
    }

    // Generate genuine normal-mapped aerial preview asynchronously so UI stays instant
    const timer = window.setTimeout(() => {
      const bundle = generateArenaTerrain(arena.id, 'LOW', 4219);
      if (bundle.terrainCanvas) {
        ctx.drawImage(bundle.terrainCanvas, 0, 0, canvas.width, canvas.height);
        try {
          previewCache.set(arena.id, canvas.toDataURL('image/jpeg', 0.84));
        } catch {
          // Ignore canvas export failures
        }
      }
    }, 10);

    return () => window.clearTimeout(timer);
  }, [arena.id]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
        selected
          ? 'border-cyan-400 bg-slate-900/95 shadow-[0_0_24px_rgba(34,211,238,0.2)]'
          : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'
      }`}
    >
      <div className="relative h-28 w-full overflow-hidden bg-slate-950">
        <canvas ref={canvasRef} width={220} height={124} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />
        <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between">
          <span className="font-display text-sm font-semibold tracking-wide text-slate-100 truncate">
            {arena.title}
          </span>
          {selected && (
            <span className="text-[11px] font-semibold text-cyan-300 whitespace-nowrap shrink-0">
              Selected
            </span>
          )}
        </div>
      </div>
      <div className="px-3 py-2.5">
        <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">{arena.subtitle}</p>
        <p className="mt-1.5 text-[11px] text-slate-500">
          {arena.weatherLabel} · Procedural Relief
        </p>
      </div>
    </button>
  );
};
