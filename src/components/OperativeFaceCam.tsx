import React, { useEffect, useRef, useState } from 'react';
import { DEFAULT_CHARACTER_APPEARANCE } from '../game/data';
import { deriveSkinPalette, getFaceConditionTier, normalizeCharacterAppearance } from '../game/rules';
import type { CharacterAppearance, HeadShapeId } from '../types/game';

interface OperativeFaceCamProps {
  healthPct: number;
  ammo: number;
  downed?: boolean;
  appearance?: CharacterAppearance;
  size?: 'hud' | 'preview';
}

const HEAD_PATHS: Record<HeadShapeId, { head: string; jawL: string; jawR: string; earLx: number; earRx: number }> = {
  chiseled: {
    head: 'M17 20 Q17 10 32 10 Q47 10 47 20 L46 39 L40 50 L32 54 L24 50 L18 39 Z',
    jawL: 'M18 36 L24 49 L32 53 L25 46 L21 36 Z',
    jawR: 'M46 36 L40 49 L32 53 L39 46 L43 36 Z',
    earLx: 15,
    earRx: 47,
  },
  broad: {
    head: 'M14 20 Q15 10 32 10 Q49 10 50 20 L50 42 Q49 52 32 54 Q15 52 14 42 Z',
    jawL: 'M14 37 Q17 50 32 53 Q22 48 18 37 Z',
    jawR: 'M50 37 Q47 50 32 53 Q42 48 46 37 Z',
    earLx: 12,
    earRx: 50,
  },
  gaunt: {
    head: 'M19 20 Q19 9 32 9 Q45 9 45 20 L43 39 L37 51 L32 55 L27 51 L21 39 Z',
    jawL: 'M20 35 L26 49 L32 54 L26 45 L22 35 Z',
    jawR: 'M44 35 L38 49 L32 54 L38 45 L42 35 Z',
    earLx: 17,
    earRx: 45,
  },
  oval: {
    head: 'M16 20 Q16 10 32 10 Q48 10 48 20 L47 40 Q46 52 32 54 Q18 52 17 40 Z',
    jawL: 'M17 36 Q20 49 32 53 Q24 47 21 36 Z',
    jawR: 'M47 36 Q44 49 32 53 Q40 47 43 36 Z',
    earLx: 14,
    earRx: 48,
  },
  heavy: {
    head: 'M14 19 Q15 9 32 9 Q49 9 50 19 L51 43 L44 53 L32 55 L20 53 L13 43 Z',
    jawL: 'M14 38 L20 51 L32 54 L22 48 L17 38 Z',
    jawR: 'M50 38 L44 51 L32 54 L42 48 L47 38 Z',
    earLx: 12,
    earRx: 50,
  },
};

export const OperativeFaceCam: React.FC<OperativeFaceCamProps> = ({
  healthPct,
  ammo,
  downed = false,
  appearance = DEFAULT_CHARACTER_APPEARANCE,
  size = 'hud',
}) => {
  const [gaze, setGaze] = useState<-1 | 0 | 1>(0);
  const [hurting, setHurting] = useState(false);
  const [firing, setFiring] = useState(false);

  const prevHealthRef = useRef(healthPct);
  const prevAmmoRef = useRef(ammo);

  // Classic tense periodic left / center / right eye scan
  useEffect(() => {
    const id = window.setInterval(() => {
      setGaze((prev) => (prev === 0 ? (Math.random() < 0.5 ? -1 : 1) : 0));
    }, 1500);
    return () => window.clearInterval(id);
  }, []);

  // Flinch immediately whenever health drops
  useEffect(() => {
    if (healthPct < prevHealthRef.current) {
      setHurting(true);
      const t = window.setTimeout(() => setHurting(false), 650);
      prevHealthRef.current = healthPct;
      return () => window.clearTimeout(t);
    }
    prevHealthRef.current = healthPct;
  }, [healthPct]);

  // Clench teeth briefly when firing
  useEffect(() => {
    if (ammo < prevAmmoRef.current) {
      setFiring(true);
      const t = window.setTimeout(() => setFiring(false), 260);
      prevAmmoRef.current = ammo;
      return () => window.clearTimeout(t);
    }
    prevAmmoRef.current = ammo;
  }, [ammo]);

  const app = normalizeCharacterAppearance(appearance);
  const skin = deriveSkinPalette(app.skinColor);
  const shape = HEAD_PATHS[app.headShape];

  const pct = Math.max(0, Math.min(100, healthPct));
  const tier = getFaceConditionTier(pct, downed);

  const eyeShift = gaze * 1.9;
  const bgTone = hurting || tier >= 4 ? '#220608' : '#09080b';
  const borderTone = hurting
    ? 'border-red-600'
    : tier >= 4
      ? 'border-red-700/90'
      : tier >= 2
        ? 'border-amber-700/80'
        : 'border-stone-700';

  const sizeClass =
    size === 'preview'
      ? 'w-24 h-28'
      : 'w-14 h-16 sm:w-16 sm:h-[72px]';

  const eyeHeight = app.eyeStyle === 'narrow' ? 2.6 : app.eyeStyle === 'haunted' ? 5.2 : 3.9;
  const eyeY = app.eyeStyle === 'narrow' ? 28.8 : app.eyeStyle === 'haunted' ? 27.3 : 28.1;

  return (
    <div
      className={`relative ${sizeClass} bg-[#070709] border-2 ${borderTone} overflow-hidden shrink-0 select-none shadow-md`}
      aria-label={`Operative condition ${pct}%`}
      data-testid="operative-face-cam"
      data-head-shape={app.headShape}
      data-face-style={app.faceStyle}
      data-eye-style={app.eyeStyle}
      data-hair-style={app.hairStyle}
      data-skin-color={app.skinColor}
    >
      <svg viewBox="0 0 64 72" className="w-full h-full block">
        <defs>
          <linearGradient id={`topShadow-${size}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.62" />
            <stop offset="55%" stopColor="#000000" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`camVignette-${size}`} cx="50%" cy="46%" r="60%">
            <stop offset="55%" stopColor="#000000" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.68" />
          </radialGradient>
        </defs>

        {/* Dark Gritty CRT Backdrop */}
        <rect width="64" height="72" fill={bgTone} />
        <path d="M0 12 H64 M0 24 H64 M0 36 H64 M0 48 H64 M0 60 H64" stroke="#27272a" strokeWidth="0.6" opacity="0.4" />

        {/* Back Hair Layer for Ragged Long Style */}
        {app.hairStyle === 'long_shag' && (
          <path
            d="M11 24 Q10 42 13 59 L51 59 Q54 42 53 24 Q52 6 32 5 Q12 6 11 24 Z"
            fill={app.hairColor}
          />
        )}

        {/* Weathered Armored Collar & Tactical Harness */}
        <path d="M4 72 L12 56 L52 56 L60 72 Z" fill="#1c1c1f" />
        <path d="M18 56 L32 64 L46 56 L46 72 L18 72 Z" fill="#101012" />
        <path d="M12 56 L19 72 M52 56 L45 72" stroke="#2e2d2b" strokeWidth="1.4" />
        <rect x="44" y="61" width="5" height="2" fill="#991b1b" />

        {/* Neck */}
        <rect x="24" y="48" width="16" height="12" fill={skin.neck} />
        <path d="M24 50 Q32 55 40 50 L40 48 L24 48 Z" fill="#000000" opacity="0.35" />

        {/* Ears + Dark Comms Earpiece */}
        <rect x={shape.earLx} y="27" width="3.4" height="9" rx="1.2" fill={skin.shade} />
        <rect x={shape.earRx} y="27" width="3.4" height="9" rx="1.2" fill={skin.shade} />
        <rect x={shape.earLx - 1.2} y="29" width="2.6" height="7" fill="#18181b" />
        <path d={`M${shape.earLx} 35 Q19 42 25 43`} stroke="#27272a" strokeWidth="1.2" fill="none" />

        {/* Head Base Shape */}
        <path d={shape.head} fill={skin.base} />
        {/* Harsh Jaw & Cheekbone Shading */}
        <path d={shape.jawL} fill={skin.shade} />
        <path d={shape.jawR} fill={skin.shade} />
        {/* Top-down Chiaroscuro Brow Shadow */}
        <path d={shape.head} fill={`url(#topShadow-${size})`} />

        {/* Face Style Details */}
        {app.faceStyle === 'sunken' && (
          <g opacity="0.6">
            <ellipse cx="21" cy="39" rx="3.8" ry="6.2" fill={skin.deepShade} />
            <ellipse cx="43" cy="39" rx="3.8" ry="6.2" fill={skin.deepShade} />
            <ellipse cx="23.5" cy="33" rx="5" ry="2.6" fill="#1c1215" />
            <ellipse cx="40.5" cy="33" rx="5" ry="2.6" fill="#1c1215" />
          </g>
        )}

        {app.faceStyle === 'stubble' && (
          <g>
            <path d="M18 39 Q20 52 32 54 Q44 52 46 39 L44 41 Q41 49 32 50 Q23 49 20 41 Z" fill="#141314" opacity="0.45" />
            <path
              d="M21 43 h1 M25 47 h1 M29 49 h1 M35 49 h1 M39 47 h1 M42 43 h1 M23 45 h1 M40 45 h1"
              stroke="#09090b"
              strokeWidth="1.1"
              opacity="0.65"
            />
          </g>
        )}

        {app.faceStyle === 'bearded' && (
          <g>
            <path
              d="M17 36 L19 49 Q25 56 32 56 Q39 56 45 49 L47 36 L43 41 Q38 43 32 42 Q26 43 21 41 Z"
              fill={app.hairColor}
            />
            <path d="M24 41 Q32 39.5 40 41 L39 43.5 Q32 42.5 25 43.5 Z" fill={app.hairColor} />
          </g>
        )}

        {app.faceStyle === 'warpaint' && (
          <g>
            <rect x="15" y="26.5" width="34" height="7.5" fill="#111114" opacity="0.86" />
            <path d="M18 36 L26 37.5 M38 37.5 L46 36" stroke="#7f1d1d" strokeWidth="2.4" strokeLinecap="square" />
          </g>
        )}

        {/* Tired Dark Eye Sockets */}
        <ellipse cx="23.5" cy="30.5" rx="5.4" ry={app.eyeStyle === 'haunted' ? 4.2 : 3.2} fill="#140c0f" opacity="0.52" />
        <ellipse cx="40.5" cy="30.5" rx="5.4" ry={app.eyeStyle === 'haunted' ? 4.2 : 3.2} fill="#140c0f" opacity="0.52" />

        {/* Hair Styles (Foreground Crown & Framing) */}
        {app.hairStyle === 'buzz' && (
          <path d="M16 22 Q16 9 32 9 Q48 9 48 22 L45 18 Q32 14 19 18 Z" fill={app.hairColor} />
        )}
        {app.hairStyle === 'swept' && (
          <path
            d="M14 25 Q13 7 32 6 Q51 7 50 25 L46 21 L44 16 Q32 13 20 16 L18 21 Z"
            fill={app.hairColor}
          />
        )}
        {app.hairStyle === 'mohawk' && (
          <path d="M27 17 L28 3 L32 2 L36 3 L37 17 Q32 15 27 17 Z" fill={app.hairColor} />
        )}
        {app.hairStyle === 'long_shag' && (
          <path
            d="M13 28 Q13 7 32 6 Q51 7 51 28 L47 22 L44 17 L39 21 L34 15 L28 21 L22 17 L17 24 Z"
            fill={app.hairColor}
          />
        )}
        {app.hairStyle === 'undercut' && (
          <path
            d="M18 19 Q18 7 33 6 Q48 7 47 18 L43 17 Q33 13 22 20 Z"
            fill={app.hairColor}
          />
        )}
        {app.hairStyle === 'shaved' && (
          <ellipse cx="30" cy="14" rx="6" ry="1.8" fill={skin.highlight} opacity="0.28" />
        )}

        {/* Battle Scar (Face Style or Cyber-Scar Eye) */}
        {(app.faceStyle === 'scarred' || app.eyeStyle === 'cyber_scar') && (
          <g>
            <path d="M37 19 L43 32 L40 42" stroke="#7f1d1d" strokeWidth="1.9" fill="none" strokeLinecap="round" />
            <path d="M37.5 19.5 L43.4 32" stroke="#fca5a5" strokeWidth="0.5" fill="none" opacity="0.65" />
          </g>
        )}

        {/* Damage Tiers 1–4 (Blood, Bruising, Soaked Bandages) */}
        {tier >= 1 && (
          <>
            <ellipse cx="41" cy="36.5" rx="4.2" ry="2.4" fill="#581c38" opacity="0.58" />
            <path d="M19 28 L23 31" stroke="#7f1d1d" strokeWidth="1.2" />
          </>
        )}
        {tier >= 2 && (
          <>
            <ellipse cx="23.5" cy="32.8" rx="5.2" ry="3.1" fill="#451033" opacity="0.7" />
            <path d="M21 22 L24 27 L22 30" stroke="#991b1b" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          </>
        )}
        {tier >= 3 && (
          <>
            <rect x="35" y="34" width="10" height="4.2" rx="0.6" transform="rotate(-12 40 36)" fill="#d6d3d1" />
            <rect x="38" y="34.5" width="4" height="3.2" transform="rotate(-12 40 36)" fill="#991b1b" opacity="0.85" />
            <path d="M32 38 L31 45 L33 49" stroke="#7f1d1d" strokeWidth="1.5" fill="none" />
          </>
        )}
        {tier >= 4 && (
          <>
            <path d="M17 19 Q32 16 47 19 L46 24 Q32 21 18 24 Z" fill="#d6d3d1" />
            <ellipse cx="27" cy="21" rx="4.2" ry="1.9" fill="#991b1b" />
            <path d="M20 40 L25 46 M42 29 L45 34" stroke="#7f1d1d" strokeWidth="1.7" strokeLinecap="round" />
            <path d="M26 57 L31 64" stroke="#7f1d1d" strokeWidth="2.2" />
          </>
        )}

        {/* Eyes & Stern Brows */}
        {tier === 5 ? (
          <g stroke="#18181b" strokeWidth="1.8" strokeLinecap="round">
            <path d="M20 27 L26 32 M26 27 L20 32" />
            <path d="M38 27 L44 32 M44 27 L38 32" />
          </g>
        ) : hurting ? (
          <g stroke="#18181b" strokeWidth="2.1" fill="none" strokeLinecap="round">
            <path d="M20 26 L26 29.5 L20 32.5" />
            <path d="M44 26 L38 29.5 L44 32.5" />
          </g>
        ) : (
          <g>
            {/* Knitted Gritty Eyebrows */}
            <path
              d={app.eyeStyle === 'narrow' || tier >= 2 ? 'M18 26 L27.5 28.4' : 'M18 25.8 L27.5 27.6'}
              stroke={app.hairColor}
              strokeWidth="2.2"
              fill="none"
              strokeLinecap="square"
            />
            <path
              d={app.eyeStyle === 'narrow' || tier >= 2 ? 'M46 26 L36.5 28.4' : 'M46 25.8 L36.5 27.6'}
              stroke={app.hairColor}
              strokeWidth="2.2"
              fill="none"
              strokeLinecap="square"
            />

            {/* Left Eye */}
            {tier >= 3 ? (
              <path d="M19.5 30 Q23.5 31.5 27 29.5" stroke="#18181b" strokeWidth="2.1" fill="none" strokeLinecap="round" />
            ) : (
              <>
                <rect
                  x="19.5"
                  y={eyeY}
                  width="7.4"
                  height={eyeHeight}
                  rx="0.8"
                  fill={app.eyeStyle === 'haunted' || tier >= 2 ? '#e7c6c6' : '#d6d3d1'}
                />
                <circle
                  cx={23.2 + eyeShift}
                  cy={eyeY + eyeHeight / 2}
                  r={Math.min(1.8, eyeHeight * 0.44)}
                  fill={app.eyeColor}
                />
                <circle cx={23.2 + eyeShift} cy={eyeY + eyeHeight / 2} r="0.85" fill="#09090b" />
              </>
            )}

            {/* Right Eye (or Scarred Synthetic Optic if cyber_scar) */}
            {app.eyeStyle === 'cyber_scar' ? (
              <g>
                <rect x="37.2" y="27.4" width="7.8" height="4.8" rx="0.6" fill="#18181b" stroke="#44403c" strokeWidth="0.7" />
                <circle cx={41.1 + eyeShift * 0.6} cy="29.8" r="1.7" fill="#dc2626" />
                <circle cx={41.1 + eyeShift * 0.6} cy="29.8" r="0.7" fill="#fca5a5" />
              </g>
            ) : (
              <>
                <rect
                  x="37.2"
                  y={tier >= 4 ? 27.2 : eyeY}
                  width="7.4"
                  height={tier >= 4 ? 4.9 : eyeHeight}
                  rx="0.8"
                  fill={app.eyeStyle === 'haunted' || tier >= 3 ? '#e7c6c6' : '#d6d3d1'}
                />
                <circle
                  cx={40.9 + eyeShift}
                  cy={(tier >= 4 ? 27.2 : eyeY) + (tier >= 4 ? 4.9 : eyeHeight) / 2}
                  r={Math.min(1.8, eyeHeight * 0.44)}
                  fill={app.eyeColor}
                />
                <circle
                  cx={40.9 + eyeShift}
                  cy={(tier >= 4 ? 27.2 : eyeY) + (tier >= 4 ? 4.9 : eyeHeight) / 2}
                  r="0.85"
                  fill="#09090b"
                />
              </>
            )}
          </g>
        )}

        {/* Nose Shadow */}
        <path d="M32 30 L30 38.2 L34.2 38.2" stroke={skin.deepShade} strokeWidth="1.5" fill="none" strokeLinecap="round" />

        {/* Grim Hardened Mouth */}
        {hurting ? (
          <g>
            <ellipse cx="32" cy="45.5" rx="6.2" ry="3.5" fill="#3b0709" />
            <rect x="27.8" y="42.6" width="8.4" height="1.7" fill="#d6d3d1" />
          </g>
        ) : firing || tier >= 3 ? (
          <g>
            <rect x="25.8" y="43.6" width="12.4" height="3.8" rx="0.6" fill="#d6d3d1" stroke="#3b0709" strokeWidth="1" />
            <path d="M29 43.6 V47.4 M32 43.6 V47.4 M35 43.6 V47.4 M25.8 45.5 H38.2" stroke="#57534e" strokeWidth="0.7" />
          </g>
        ) : (
          <>
            <path
              d="M26 45.5 Q32 43.6 38 46"
              stroke="#3b1512"
              strokeWidth="1.9"
              fill="none"
              strokeLinecap="round"
            />
            {tier >= 2 && <circle cx="35.5" cy="46.2" r="1.2" fill="#991b1b" />}
          </>
        )}

        {/* Harsh CRT Vignette & Hit Flash */}
        <rect width="64" height="72" fill={`url(#camVignette-${size})`} />
        {hurting && <rect width="64" height="72" fill="#dc2626" opacity="0.26" />}
      </svg>
    </div>
  );
};
