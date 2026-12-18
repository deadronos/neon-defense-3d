import React from 'react';

import { ProceduralMapPreview } from './ProceduralMapPreview';

interface IdleScreenProps {
  onStart: () => void;
  onOpenTechTree?: () => void;
  onOpenMapEditor?: () => void;
  onOpenResearchLab?: () => void;
  onOpenSectorSelect?: () => void;
  onStartDailyChallenge?: () => void;
  shards?: number;
  onStartRoguelite?: (seed: string) => void;
}

export const IdleScreen: React.FC<IdleScreenProps> = ({
  onStart,
  onOpenTechTree,
  onOpenMapEditor,
  onOpenResearchLab,
  onOpenSectorSelect,
  onStartDailyChallenge,
  shards,
  onStartRoguelite,
}) => {
  const openResearch = onOpenResearchLab ?? onOpenTechTree;
  const [seed, setSeed] = React.useState('');

  const handleRogueStart = () => {
    // Generate a default seed if empty
    const actualSeed = seed.trim() || Math.random().toString(36).substring(7);
    onStartRoguelite?.(actualSeed);
  };
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/80 backdrop-blur-sm z-10 motion-safe:animate-in motion-safe:fade-in">
      <div className="text-center p-12 bg-black/40 border-y-2 border-cyan-500/50 relative transform transition-all motion-safe:hover:scale-105 duration-500">
        {/* Decorative lines */}
        <div className="absolute top-0 left-0 w-4 h-full border-l-2 border-cyan-500/30"></div>
        <div className="absolute top-0 right-0 w-4 h-full border-r-2 border-cyan-500/30"></div>

        <h1 className="text-6xl font-black mb-4 text-transparent bg-clip-text bg-gradient-to-br from-cyan-400 via-white to-purple-500 motion-safe:animate-pulse tracking-widest drop-shadow-[0_0_10px_rgba(6,182,212,0.8)]">
          NEON DEFENSE
        </h1>
        <p className="text-cyan-200/70 mb-12 tracking-widest text-sm uppercase">
          Protocol: Survive // Execute
        </p>
        <div className="flex flex-col gap-6 items-center">
          <button
            onClick={onStart}
            className="group relative px-12 py-4 bg-transparent overflow-hidden transition-all duration-300 hover:shadow-[0_0_30px_rgba(168,85,247,0.5)]"
          >
            <div className="absolute inset-0 border border-purple-500 skew-x-[-20deg] bg-purple-900/10 group-hover:bg-purple-500/20 transition-all"></div>
            <span className="relative font-bold text-xl tracking-widest text-purple-100 group-hover:text-white">
              INITIATE
            </span>
          </button>

          {openResearch || onOpenMapEditor || onOpenSectorSelect || onStartDailyChallenge ? (
            <div className="flex flex-wrap items-center justify-center gap-4">
              {openResearch ? (
                <button
                  onClick={openResearch}
                  className="px-8 py-2 bg-transparent border-b border-cyan-500/30 text-cyan-400 hover:text-cyan-200 hover:border-cyan-400 transition-colors tracking-widest text-sm font-bold uppercase flex items-center gap-3"
                >
                  <span>Research Lab</span>
                  {shards !== undefined ? (
                    <span className="px-2 py-0.5 rounded bg-purple-950/70 border border-purple-500/40 text-purple-300 text-xs font-mono">
                      {shards} Shards
                    </span>
                  ) : null}
                </button>
              ) : null}
              {onOpenMapEditor ? (
                <button
                  onClick={onOpenMapEditor}
                  className="px-8 py-2 bg-transparent border-b border-purple-500/30 text-purple-300 hover:text-purple-100 hover:border-purple-400 transition-colors tracking-widest text-sm font-bold uppercase"
                >
                  Map Editor
                </button>
              ) : null}
              {onOpenSectorSelect ? (
                <button
                  onClick={onOpenSectorSelect}
                  className="px-8 py-2 bg-transparent border-b border-cyan-500/30 text-cyan-300 hover:text-cyan-100 hover:border-cyan-400 transition-colors tracking-widest text-sm font-bold uppercase"
                >
                  Select Sector
                </button>
              ) : null}
              {onStartDailyChallenge ? (
                <button
                  onClick={onStartDailyChallenge}
                  className="px-8 py-2 bg-transparent border-b border-amber-500/40 text-amber-300 hover:text-amber-100 hover:border-amber-400 transition-colors tracking-widest text-sm font-bold uppercase"
                >
                  Daily Challenge
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="w-full h-px bg-cyan-900/30 my-2" />

          {/* Roguelite Section */}
          <div className="flex flex-col gap-2 items-center w-full">
            <div className="flex gap-2 w-full justify-center">
              <input
                type="text"
                placeholder="SEED (OPTIONAL)"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                className="bg-black/40 border border-cyan-800 text-cyan-100 px-3 py-2 w-48 text-center tracking-widest text-xs focus:border-cyan-500 outline-none placeholder:text-cyan-900"
              />
              <button
                onClick={() => setSeed(Math.random().toString(36).substring(7).toUpperCase())}
                className="text-cyan-600 hover:text-cyan-400 text-xs px-2 border border-cyan-900 hover:border-cyan-600"
              >
                RND
              </button>
            </div>

            {seed.trim().length > 0 ? (
              <ProceduralMapPreview
                seed={seed}
                onReroll={() => setSeed(Math.random().toString(36).substring(7).toUpperCase())}
              />
            ) : null}

            <button
              onClick={handleRogueStart}
              className="group relative px-10 py-3 bg-transparent overflow-hidden transition-all duration-300 hover:shadow-[0_0_30px_rgba(255,50,50,0.4)]"
            >
              <div className="absolute inset-0 border border-red-500/50 skew-x-[-20deg] bg-red-900/10 group-hover:bg-red-500/20 transition-all"></div>
              <span className="relative font-bold text-lg tracking-widest text-red-100 group-hover:text-white">
                ROGUE PROTOCOL
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
