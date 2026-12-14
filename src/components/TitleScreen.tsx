import React, { useEffect } from 'react';

interface TitleScreenProps {
  onEnterHq: () => void;
  onQuickDeploy: () => void;
  onCustomize: () => void;
  level: number;
  defeatedCount: number;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onEnterHq,
  onQuickDeploy,
  onCustomize,
  level,
  defeatedCount,
}) => {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onQuickDeploy();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onQuickDeploy]);

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-8 md:p-14"
      style={{
        background:
          'linear-gradient(90deg, rgba(6,5,7,0.82) 0%, rgba(8,6,8,0.45) 42%, rgba(6,5,7,0.18) 100%)',
      }}
    >
      {/* Left-third stark survival-horror editorial title lockup */}
      <div className="max-w-xl pointer-events-auto">
        <div className="mb-5 flex items-center gap-3 text-xs tracking-widest text-red-500 uppercase font-mono-num">
          <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
            <polygon
              points="14,2 26,8 22,24 14,27 6,24 2,8"
              fill="rgba(153,27,27,0.22)"
              stroke="#b91c1c"
              strokeWidth="1.6"
            />
            <path d="M14 6 L19 16 L14 21 L9 16 Z" fill="#b91c1c" />
          </svg>
          <span>1–10 Player Extinction Protocol</span>
          <span aria-hidden="true">·</span>
          <span>Rank {level}</span>
          <span aria-hidden="true">·</span>
          <span>{defeatedCount}/10 Slain</span>
        </div>

        <svg
          viewBox="0 0 640 132"
          className="w-full max-w-lg mb-4 drop-shadow-[0_8px_28px_rgba(0,0,0,0.95)]"
          role="img"
          aria-label="COLOSSAL: TITANFALL"
        >
          <text
            x="2"
            y="62"
            fill="#e7e5e4"
            fontFamily="Oxanium, sans-serif"
            fontWeight="800"
            fontSize="64"
            letterSpacing="4"
          >
            COLOSSAL
          </text>
          <rect x="4" y="76" width="84" height="4" fill="#b91c1c" />
          <text
            x="100"
            y="112"
            fill="#dc2626"
            fontFamily="Oxanium, sans-serif"
            fontWeight="700"
            fontSize="40"
            letterSpacing="8"
          >
            TITANFALL
          </text>
        </svg>

        <p className="text-stone-300 text-base leading-relaxed max-w-md mb-8 hud-stroke">
          Seal yourself inside heavy armor against horrors taller than the Burj Khalifa. Grapple onto their hides, survive the swarms crawling down the hull, and detonate them from inside their skulls.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onQuickDeploy}
            className="px-7 py-3.5 bg-red-800 hover:bg-red-700 border border-red-600 text-stone-100 font-display font-bold text-base tracking-wide uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-white"
          >
            Deploy Mission
          </button>
          <button
            type="button"
            onClick={onCustomize}
            className="px-6 py-3.5 bg-[#0e0c0f]/95 hover:bg-stone-900 text-amber-400 border border-amber-700/80 font-display font-semibold text-base tracking-wide uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-500"
          >
            Customize Operative
          </button>
          <button
            type="button"
            onClick={onEnterHq}
            className="px-6 py-3.5 bg-[#0b0b0e]/92 hover:bg-stone-900 text-stone-200 border border-stone-700 font-display font-semibold text-base tracking-wide uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-red-500"
          >
            Headquarters
          </button>
        </div>
      </div>

      {/* Flat borderless bottom control hint */}
      <div className="text-xs text-stone-400 font-mono-num tracking-wide hud-stroke">
        [1-4] Switch Seats · WASD Drive/Climb (Driver) · Mouse/Space Fire (Gunner/Loader) · E Grapple/Breach · F Disembark · R Reload · Esc Pause
      </div>
    </div>
  );
};
