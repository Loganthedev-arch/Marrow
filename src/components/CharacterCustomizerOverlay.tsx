import React, { useState } from 'react';
import {
  EYE_COLOR_OPTIONS,
  EYE_STYLE_OPTIONS,
  FACE_STYLE_OPTIONS,
  HAIR_COLOR_OPTIONS,
  HAIR_STYLE_OPTIONS,
  HEAD_SHAPE_OPTIONS,
  SKIN_COLOR_OPTIONS,
} from '../game/data';
import type { CharacterAppearance } from '../types/game';
import { OperativeFaceCam } from './OperativeFaceCam';

interface CharacterCustomizerOverlayProps {
  appearance: CharacterAppearance;
  onChangeAppearance: (next: CharacterAppearance) => void;
  onRotate: (deltaYaw: number) => void;
  onToggleZoom: (closeUp: boolean) => void;
  onDeploy: () => void;
  onBack: () => void;
  backLabel: string;
}

export const CharacterCustomizerOverlay: React.FC<CharacterCustomizerOverlayProps> = ({
  appearance,
  onChangeAppearance,
  onRotate,
  onToggleZoom,
  onDeploy,
  onBack,
  backLabel,
}) => {
  const [closeUp, setCloseUp] = useState(false);
  const [previewHealth, setPreviewHealth] = useState(100);

  const patch = (partial: Partial<CharacterAppearance>) => {
    onChangeAppearance({ ...appearance, ...partial });
  };

  const handleRandomize = () => {
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    onChangeAppearance({
      headShape: pick(HEAD_SHAPE_OPTIONS).id,
      faceStyle: pick(FACE_STYLE_OPTIONS).id,
      eyeStyle: pick(EYE_STYLE_OPTIONS).id,
      eyeColor: pick(EYE_COLOR_OPTIONS).hex,
      hairStyle: pick(HAIR_STYLE_OPTIONS).id,
      hairColor: pick(HAIR_COLOR_OPTIONS).hex,
      skinColor: pick(SKIN_COLOR_OPTIONS).hex,
    });
  };

  const handleZoomToggle = (nextCloseUp: boolean) => {
    setCloseUp(nextCloseUp);
    onToggleZoom(nextCloseUp);
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex items-stretch justify-between p-4 sm:p-6">
      {/* Left-Side Gritty Military Dossier Customization Panel */}
      <div className="pointer-events-auto w-full max-w-[465px] max-h-[calc(100vh-2rem)] sm:max-h-[calc(100vh-3rem)] overflow-y-auto bg-[#09090c]/95 border border-stone-800 p-4 sm:p-5 flex flex-col gap-4">
        {/* Header + Live Synced Top-Left HUD Feed Preview */}
        <div className="flex items-center justify-between gap-3 border-b border-stone-800 pb-3.5">
          <div className="flex items-center gap-3.5">
            <OperativeFaceCam
              healthPct={previewHealth}
              ammo={18}
              appearance={appearance}
              size="preview"
            />
            <div>
              <div className="text-[10px] font-mono-num uppercase tracking-widest text-red-500">
                Top-Left HUD Feed Sync
              </div>
              <h1 className="font-display font-bold text-xl text-stone-100 uppercase tracking-wide leading-tight">
                Operative Dossier
              </h1>
              <p className="text-[11px] text-stone-400 mt-0.5 leading-snug">
                Changes update both your physical 3D operative and your HUD screen.
              </p>
              <div className="flex items-center gap-1.5 mt-2">
                <button
                  type="button"
                  onClick={() => setPreviewHealth((h) => (h === 100 ? 45 : h === 45 ? 18 : 100))}
                  className="px-2 py-0.5 text-[10px] font-mono-num bg-stone-900 hover:bg-stone-800 border border-stone-700 text-stone-300 cursor-pointer"
                >
                  Wound Test: {previewHealth}%
                </button>
                <button
                  type="button"
                  onClick={handleRandomize}
                  className="px-2 py-0.5 text-[10px] font-mono-num bg-stone-900 hover:bg-stone-800 border border-stone-700 text-amber-400 cursor-pointer"
                >
                  Randomize
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 1. Head Shape */}
        <section>
          <div className="text-[11px] font-mono-num uppercase tracking-wider text-stone-400 mb-1.5">
            Head Shape
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
            {HEAD_SHAPE_OPTIONS.map((opt) => {
              const active = appearance.headShape === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch({ headShape: opt.id })}
                  className={`px-2 py-1.5 text-[11px] font-mono-num border transition-colors cursor-pointer ${
                    active
                      ? 'bg-red-900/90 border-red-500 text-stone-100 font-bold'
                      : 'bg-stone-950 border-stone-800 text-stone-300 hover:border-stone-600'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Face */}
        <section>
          <div className="text-[11px] font-mono-num uppercase tracking-wider text-stone-400 mb-1.5">
            Face &amp; Scars
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {FACE_STYLE_OPTIONS.map((opt) => {
              const active = appearance.faceStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch({ faceStyle: opt.id })}
                  className={`px-2.5 py-1.5 text-[11px] font-mono-num border transition-colors cursor-pointer text-left ${
                    active
                      ? 'bg-red-900/90 border-red-500 text-stone-100 font-bold'
                      : 'bg-stone-950 border-stone-800 text-stone-300 hover:border-stone-600'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Eyes (Style + Color) */}
        <section>
          <div className="text-[11px] font-mono-num uppercase tracking-wider text-stone-400 mb-1.5">
            Eyes
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-2">
            {EYE_STYLE_OPTIONS.map((opt) => {
              const active = appearance.eyeStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch({ eyeStyle: opt.id })}
                  className={`px-2 py-1.5 text-[11px] font-mono-num border transition-colors cursor-pointer ${
                    active
                      ? 'bg-red-900/90 border-red-500 text-stone-100 font-bold'
                      : 'bg-stone-950 border-stone-800 text-stone-300 hover:border-stone-600'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {EYE_COLOR_OPTIONS.map((opt) => {
              const active = appearance.eyeColor.toLowerCase() === opt.hex.toLowerCase();
              return (
                <button
                  key={opt.hex}
                  type="button"
                  title={opt.label}
                  aria-label={`Eye color: ${opt.label}`}
                  onClick={() => patch({ eyeColor: opt.hex })}
                  className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono-num cursor-pointer ${
                    active
                      ? 'bg-stone-800 border-red-500 text-stone-100'
                      : 'bg-stone-950 border-stone-800 text-stone-400 hover:border-stone-600'
                  }`}
                >
                  <span
                    className="w-3 h-3 border border-stone-600 shrink-0"
                    style={{ backgroundColor: opt.hex }}
                  />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Hair (Style + Color) */}
        <section>
          <div className="text-[11px] font-mono-num uppercase tracking-wider text-stone-400 mb-1.5">
            Hair
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 mb-2">
            {HAIR_STYLE_OPTIONS.map((opt) => {
              const active = appearance.hairStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch({ hairStyle: opt.id })}
                  className={`px-2.5 py-1.5 text-[11px] font-mono-num border transition-colors cursor-pointer text-left ${
                    active
                      ? 'bg-red-900/90 border-red-500 text-stone-100 font-bold'
                      : 'bg-stone-950 border-stone-800 text-stone-300 hover:border-stone-600'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {HAIR_COLOR_OPTIONS.map((opt) => {
              const active = appearance.hairColor.toLowerCase() === opt.hex.toLowerCase();
              return (
                <button
                  key={opt.hex}
                  type="button"
                  title={opt.label}
                  aria-label={`Hair color: ${opt.label}`}
                  onClick={() => patch({ hairColor: opt.hex })}
                  className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono-num cursor-pointer ${
                    active
                      ? 'bg-stone-800 border-red-500 text-stone-100'
                      : 'bg-stone-950 border-stone-800 text-stone-400 hover:border-stone-600'
                  }`}
                >
                  <span
                    className="w-3 h-3 border border-stone-600 shrink-0"
                    style={{ backgroundColor: opt.hex }}
                  />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 5. Skin Color */}
        <section>
          <div className="text-[11px] font-mono-num uppercase tracking-wider text-stone-400 mb-1.5">
            Skin Color
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {SKIN_COLOR_OPTIONS.map((opt) => {
              const active = appearance.skinColor.toLowerCase() === opt.hex.toLowerCase();
              return (
                <button
                  key={opt.hex}
                  type="button"
                  title={opt.label}
                  aria-label={`Skin color: ${opt.label}`}
                  onClick={() => patch({ skinColor: opt.hex })}
                  className={`h-8 border-2 transition-transform cursor-pointer ${
                    active ? 'border-red-500 scale-105' : 'border-stone-700 hover:border-stone-500'
                  }`}
                  style={{ backgroundColor: opt.hex }}
                />
              );
            })}
          </div>
        </section>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-stone-800 mt-auto">
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2.5 bg-stone-900 hover:bg-stone-800 border border-stone-700 text-stone-200 font-display font-semibold text-xs uppercase tracking-wider cursor-pointer"
          >
            {backLabel}
          </button>
          <button
            type="button"
            onClick={onDeploy}
            className="px-5 py-2.5 bg-red-800 hover:bg-red-700 border border-red-600 text-stone-100 font-display font-bold text-xs uppercase tracking-wider cursor-pointer"
          >
            Deploy Mission
          </button>
        </div>
      </div>

      {/* Bottom-Right Viewport Turntable & Zoom Controls (keeps right side clear for 3D Operative) */}
      <div className="pointer-events-auto self-end hidden md:flex flex-col items-end gap-2">
        <div className="text-[11px] font-mono-num text-stone-400 hud-stroke">
          Drag 3D operative to inspect · Saved automatically
        </div>
        <div className="flex items-center gap-1.5 bg-[#09090c]/90 border border-stone-800 p-1.5">
          <button
            type="button"
            onClick={() => onRotate(-0.55)}
            className="px-3 py-1.5 bg-stone-900 hover:bg-stone-800 border border-stone-700 text-stone-200 text-xs font-mono-num cursor-pointer"
          >
            Rotate Left
          </button>
          <button
            type="button"
            onClick={() => onRotate(0.55)}
            className="px-3 py-1.5 bg-stone-900 hover:bg-stone-800 border border-stone-700 text-stone-200 text-xs font-mono-num cursor-pointer"
          >
            Rotate Right
          </button>
          <button
            type="button"
            onClick={() => handleZoomToggle(!closeUp)}
            className={`px-3 py-1.5 border text-xs font-mono-num cursor-pointer ${
              closeUp
                ? 'bg-red-900 border-red-500 text-stone-100 font-bold'
                : 'bg-stone-900 hover:bg-stone-800 border-stone-700 text-stone-200'
            }`}
          >
            {closeUp ? 'Full Body' : 'Face Close-Up'}
          </button>
        </div>
      </div>
    </div>
  );
};
