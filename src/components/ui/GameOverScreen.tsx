import React from 'react';

interface GameOverScreenProps {
  wave: number;
  shardsEarned?: number;
  totalShards?: number;
  onOpenResearchLab?: () => void;
  onReset: () => void;
}

export const GameOverScreen: React.FC<GameOverScreenProps> = ({
  wave,
  shardsEarned,
  totalShards,
  onOpenResearchLab,
  onReset,
}) => {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-red-950/80 backdrop-blur-md z-10 animate-fade-in">
      <div className="text-center p-12 relative border border-red-500/50 bg-black/60">
        <h1 className="text-6xl font-black mb-4 text-red-500 tracking-widest drop-shadow-[0_0_20px_rgba(239,68,68,0.6)]">
          CRITICAL FAILURE
        </h1>
        <p className="text-xl mb-4 font-mono text-red-200">
          WAVES CLEARED: <span className="text-3xl font-bold">{Math.max(0, wave - 1)}</span>
        </p>
        {shardsEarned !== undefined ? (
          <p className="text-sm mb-8 font-mono text-purple-300">
            +{shardsEarned} Neon Shards Earned
            {totalShards !== undefined ? (
              <span className="text-gray-400"> (Total: {totalShards})</span>
            ) : null}
          </p>
        ) : (
          <div className="mb-8" />
        )}
        <div className="flex flex-wrap justify-center gap-4">
          {onOpenResearchLab ? (
            <button
              type="button"
              onClick={onOpenResearchLab}
              className="px-8 py-3 border border-cyan-500/60 bg-cyan-950/30 hover:bg-cyan-500/20 text-cyan-200 font-bold tracking-wider transition-all"
            >
              RESEARCH LAB
            </button>
          ) : null}
          <button
            onClick={onReset}
            className="group relative px-10 py-3 bg-transparent hover:bg-red-500/10 transition-all duration-300"
          >
            <div className="absolute inset-0 border border-red-500 skew-x-[-20deg]"></div>
            <span className="relative font-bold text-red-100 tracking-wider">REBOOT SYSTEM</span>
          </button>
        </div>
      </div>
    </div>
  );
};
