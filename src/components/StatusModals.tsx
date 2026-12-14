import React from 'react';
import { getBossById } from '../game/data';
import type { BossId, MissionHudSnapshot } from '../types/game';

import type { GraphicsQuality } from '../game/engine';

interface PauseModalProps {
  graphicsQuality: GraphicsQuality;
  onChangeGraphicsQuality: (quality: GraphicsQuality) => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnHq: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  graphicsQuality,
  onChangeGraphicsQuality,
  onResume,
  onRestart,
  onReturnHq,
}) => (
  <div className="fixed inset-0 z-30 bg-black/75 flex items-center justify-center p-6">
    <div className="w-full max-w-md bg-[#0e131d] border border-slate-600 p-7 space-y-5">
      <div>
        <div className="text-xs font-mono-num uppercase tracking-wider text-amber-400">Mission Suspended</div>
        <h2 className="font-display font-bold text-2xl text-slate-100 mt-1">Tactical Pause</h2>
      </div>

      <div className="p-3 bg-slate-900/90 border border-slate-700 space-y-2">
        <div className="flex items-center justify-between text-xs font-mono-num">
          <span className="text-slate-300 uppercase">Graphics Preset</span>
          <span className="text-sky-400 font-semibold">
            {graphicsQuality === 'performance' ? 'High FPS' : 'Balanced'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangeGraphicsQuality('performance')}
            className={`py-2 text-xs font-mono-num uppercase border cursor-pointer ${
              graphicsQuality === 'performance'
                ? 'bg-amber-500 border-amber-400 text-slate-950 font-bold'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            High FPS
          </button>
          <button
            type="button"
            onClick={() => onChangeGraphicsQuality('balanced')}
            className={`py-2 text-xs font-mono-num uppercase border cursor-pointer ${
              graphicsQuality === 'balanced'
                ? 'bg-amber-500 border-amber-400 text-slate-950 font-bold'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Balanced Shadows
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        <button
          type="button"
          onClick={onResume}
          className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold uppercase tracking-wider cursor-pointer"
        >
          Resume Mission
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 font-display font-semibold uppercase tracking-wider cursor-pointer"
        >
          Restart Hunt
        </button>
        <button
          type="button"
          onClick={onReturnHq}
          className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 font-display font-semibold uppercase tracking-wider cursor-pointer"
        >
          Return to Headquarters
        </button>
      </div>
    </div>
  </div>
);

interface OutcomeModalProps {
  victory: boolean;
  bossId: BossId;
  snapshot: MissionHudSnapshot;
  xpEarned: number;
  creditsEarned: number;
  unlockedSkins: string[];
  unlockedTrophy: string | null;
  onRetry: () => void;
  onNextBoss: () => void;
  onReturnHq: () => void;
}

export const OutcomeModal: React.FC<OutcomeModalProps> = ({
  victory,
  bossId,
  snapshot,
  xpEarned,
  creditsEarned,
  unlockedSkins,
  unlockedTrophy,
  onRetry,
  onNextBoss,
  onReturnHq,
}) => {
  const boss = getBossById(bossId);
  return (
    <div className="fixed inset-0 z-30 bg-black/80 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-[#0e131d] border border-slate-600 p-7 space-y-5">
        <div>
          <div className={`text-xs font-mono-num uppercase tracking-wider ${victory ? 'text-emerald-400' : 'text-rose-400'}`}>
            {victory ? 'Cranial Core Detonated' : 'Squad Overwhelmed'}
          </div>
          <h2 className="font-display font-bold text-3xl text-slate-100 mt-1">
            {victory ? `${boss.name} Slain` : 'Mission Failed'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {victory
              ? `The ${boss.heightMeters}m titan collapsed from within.`
              : `Reached ${snapshot.climbAltitude}m / ${snapshot.titanHeight}m against ${boss.name}.`}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3 bg-slate-900 border border-slate-700">
            <div className="text-[11px] text-slate-400">Clear Time</div>
            <div className="font-mono-num font-bold text-lg text-slate-100">{snapshot.elapsedSeconds}s</div>
          </div>
          <div className="p-3 bg-slate-900 border border-slate-700">
            <div className="text-[11px] text-slate-400">XP Earned</div>
            <div className="font-mono-num font-bold text-lg text-amber-400">+{xpEarned}</div>
          </div>
          <div className="p-3 bg-slate-900 border border-slate-700">
            <div className="text-[11px] text-slate-400">Credits</div>
            <div className="font-mono-num font-bold text-lg text-emerald-400">+{creditsEarned}</div>
          </div>
        </div>

        {victory && (unlockedSkins.length > 0 || unlockedTrophy) && (
          <div className="p-3.5 bg-slate-900/90 border border-amber-500/50 text-xs space-y-1">
            <div className="font-bold text-amber-300 uppercase">Unlocked Rewards</div>
            {unlockedTrophy && <div className="text-slate-200">Trophy: {unlockedTrophy}</div>}
            {unlockedSkins.length > 0 && (
              <div className="text-slate-300">Cosmetics: {unlockedSkins.join(' · ')}</div>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          {victory ? (
            <button
              type="button"
              data-start="true"
              onClick={onNextBoss}
              className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold uppercase tracking-wider cursor-pointer"
            >
              Hunt Next Titan
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRetry}
              className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold uppercase tracking-wider cursor-pointer"
            >
              Try Again
            </button>
          )}
          <button
            type="button"
            onClick={onReturnHq}
            className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 font-display font-semibold uppercase tracking-wider cursor-pointer"
          >
            Return to HQ
          </button>
        </div>
      </div>
    </div>
  );
};
