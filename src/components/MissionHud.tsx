import React from 'react';
import { getBossById, getVehicleById } from '../game/data';
import { getSeatIndicatorSlots } from '../game/rules';
import type { BossId, CharacterAppearance, MissionHudSnapshot, RadioMessage, VehicleId } from '../types/game';
import { OperativeFaceCam } from './OperativeFaceCam';

interface MissionHudProps {
  hud: MissionHudSnapshot;
  bossId: BossId;
  vehicleId: VehicleId;
  appearance: CharacterAppearance;
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onSwitchRole: (idx: number) => void;
  onReload: () => void;
  onRepair: () => void;
  onToggleVehicle: () => void;
  radioFeed: RadioMessage[];
  onSendRadio: (text: string) => void;
  migratingReason?: string | null;
  seatNotice?: string | null;
}

export const MissionHud: React.FC<MissionHudProps> = ({
  hud,
  bossId,
  vehicleId,
  appearance,
  muted,
  onToggleMute,
  onPause,
  onSwitchRole,
  radioFeed,
  migratingReason,
  seatNotice,
}) => {
  const boss = getBossById(bossId);
  const vehicle = getVehicleById(vehicleId);
  const seatSlots = getSeatIndicatorSlots(vehicle.crewRoles.length);

  const hpPct = Math.max(0, Math.min(100, (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100));
  const armorPct = Math.max(0, Math.min(100, (hud.bossArmor / Math.max(1, hud.bossMaxArmor)) * 100));
  const skullPct = Math.max(0, Math.min(100, (hud.skullArmor / Math.max(1, hud.skullMaxArmor)) * 100));

  const playerPct = Math.round((hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100);
  const hullPct = Math.round((hud.vehicleHp / Math.max(1, hud.vehicleMaxHp)) * 100);
  const faceHealthPct = hud.inVehicle ? Math.min(playerPct, hullPct) : playerPct;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Subtle dark horror vignette around viewport perimeter */}
      <div
        className="fixed inset-0 pointer-events-none -z-10"
        style={{
          background:
            faceHealthPct < 35
              ? 'radial-gradient(circle at center, rgba(0,0,0,0) 48%, rgba(69,10,10,0.58) 100%)'
              : 'radial-gradient(circle at center, rgba(0,0,0,0) 58%, rgba(4,4,6,0.52) 100%)',
        }}
      />

      {/* Minimal Top Row: Face Cam + Hairlines (Top-Left), Borderless Boss Bar (Top-Center), Seat Square Icon + Tiny Controls (Top-Right) */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left: Operative Face Cam + Ultra-Slim Borderless Condition Hairlines */}
        <div className="flex items-center gap-2.5">
          <OperativeFaceCam
            healthPct={faceHealthPct}
            ammo={hud.ammo}
            downed={hud.downed}
            appearance={appearance}
          />
          <div className="w-20 sm:w-24 space-y-1.5 font-mono-num text-[9px] leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            <div>
              <div className="flex justify-between text-stone-400/90 mb-0.5">
                <span>HP</span>
                <span className={playerPct < 35 ? 'text-red-500 font-bold' : 'text-stone-200'}>
                  {hud.playerHp}
                </span>
              </div>
              <div className="h-[3px] bg-stone-950/85 overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${playerPct < 35 ? 'bg-red-600' : 'bg-stone-300'}`}
                  style={{ width: `${playerPct}%` }}
                />
              </div>
            </div>

            {hud.inVehicle ? (
              <div>
                <div className="flex justify-between text-stone-400/90 mb-0.5">
                  <span>HULL</span>
                  <span className="text-amber-500">{hud.vehicleHp}</span>
                </div>
                <div className="h-[3px] bg-stone-950/85 overflow-hidden">
                  <div className="h-full bg-amber-600 transition-all duration-150" style={{ width: `${hullPct}%` }} />
                </div>
              </div>
            ) : (
              <div>
                <div className="flex justify-between text-stone-400/90 mb-0.5">
                  <span>GRIP</span>
                  <span className={hud.grip < 35 ? 'text-red-500 font-bold' : 'text-amber-400'}>
                    {hud.grip}%
                  </span>
                </div>
                <div className="h-[3px] bg-stone-950/85 overflow-hidden">
                  <div className="h-full bg-amber-600 transition-all duration-150" style={{ width: `${hud.grip}%` }} />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Top-Center: Borderless Minimalist Boss Hairline Strip */}
        <div className="hidden sm:block flex-1 max-w-xs pt-0.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
          <div className="flex items-baseline justify-between gap-2 mb-1">
            <span className="font-display font-bold text-[11px] text-stone-200/95 uppercase tracking-[0.16em] truncate">
              {boss.name}
            </span>
            <span className="text-[10px] font-mono-num text-stone-400 whitespace-nowrap">
              {hud.climbAltitude}m / {hud.titanHeight}m
            </span>
          </div>
          <div className="h-[3px] bg-stone-950/85 overflow-hidden mb-1">
            <div className="h-full bg-red-700 transition-all duration-150" style={{ width: `${hpPct}%` }} />
          </div>
          {hud.bossArmor > 0 && (
            <div className="h-[2px] bg-stone-950/80 overflow-hidden">
              <div className="h-full bg-amber-600/90 transition-all duration-150" style={{ width: `${armorPct}%` }} />
            </div>
          )}
          {hud.phase === 'skull_breach' && (
            <div className="h-[2px] bg-stone-950/80 overflow-hidden">
              <div className="h-full bg-red-500 transition-all duration-150" style={{ width: `${skullPct}%` }} />
            </div>
          )}
        </div>

        {/* Top-Right: Minimalist Square Seat Icon (Circles Inside Square) + Tiny Utility Controls */}
        <div className="pointer-events-auto flex items-start gap-2 shrink-0">
          {hud.playerCount > 1 && (
            <div className="px-1.5 py-1 bg-[#070709]/70 border border-stone-800/80 font-mono-num text-[10px] text-stone-300 whitespace-nowrap">
              {hud.playerCount}/10
            </div>
          )}

          {hud.inVehicle && (
            <div className="flex flex-col items-center gap-1" data-testid="seat-indicator">
              <div
                className="relative w-12 h-12 bg-[#070709]/82 border border-stone-600/90 shadow-[0_2px_10px_rgba(0,0,0,0.65)]"
                aria-label="Vehicle seat indicator"
              >
                {/* Faint internal crosshair dividers hinting at the crew cabin layout */}
                {seatSlots.length === 4 && (
                  <>
                    <div className="pointer-events-none absolute left-1/2 top-1.5 bottom-1.5 w-px bg-stone-800/80 -translate-x-1/2" />
                    <div className="pointer-events-none absolute top-1/2 left-1.5 right-1.5 h-px bg-stone-800/80 -translate-y-1/2" />
                  </>
                )}

                {seatSlots.map((slot) => {
                  const roleName = vehicle.crewRoles[slot.roleIndex] || `Seat ${slot.roleIndex + 1}`;
                  const isActive = slot.roleIndex === hud.activeRoleIndex;
                  const occupantName = hud.seatOccupants?.[slot.roleIndex] ?? null;
                  const occupiedByTeammate = Boolean(occupantName && !isActive);
                  return (
                    <button
                      key={slot.roleIndex}
                      type="button"
                      tabIndex={-1}
                      title={
                        occupiedByTeammate
                          ? `[${slot.roleIndex + 1}] ${roleName} — ${occupantName}`
                          : `[${slot.roleIndex + 1}] ${roleName}`
                      }
                      aria-label={`Seat ${slot.roleIndex + 1}: ${roleName}`}
                      aria-pressed={isActive}
                      data-seat-index={slot.roleIndex}
                      data-active={isActive ? 'true' : 'false'}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSwitchRole(slot.roleIndex);
                      }}
                      style={{
                        left: `${(slot.cx / 40) * 100}%`,
                        top: `${(slot.cy / 40) * 100}%`,
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 cursor-pointer ${
                        isActive
                          ? 'w-3.5 h-3.5 bg-red-500 border-2 border-amber-200 shadow-[0_0_8px_rgba(239,68,68,0.95)] scale-105'
                          : occupiedByTeammate
                            ? 'w-3 h-3 bg-sky-500 border border-sky-200 shadow-[0_0_6px_rgba(56,189,248,0.85)]'
                            : 'w-3 h-3 bg-stone-900/95 border border-stone-500/85 hover:border-stone-200 hover:bg-stone-700'
                      }`}
                    />
                  );
                })}
              </div>
              <span
                className="font-mono-num text-[9px] uppercase tracking-wider text-stone-300/90 leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] max-w-[68px] truncate"
                data-testid="seat-indicator-label"
              >
                {hud.activeRole}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-6 h-6 bg-[#070709]/68 hover:bg-stone-900 border border-stone-800/80 flex items-center justify-center text-stone-400 hover:text-stone-100 cursor-pointer"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                {muted ? <line x1="23" y1="9" x2="17" y2="15" /> : <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />}
              </svg>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause Mission [P]"
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              className="w-6 h-6 bg-[#070709]/68 hover:bg-stone-900 border border-stone-800/80 flex items-center justify-center text-stone-400 hover:text-stone-100 cursor-pointer"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="6" y="4" width="4" height="16" />
                <rect x="14" y="4" width="4" height="16" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Slim Boss Strip */}
      <div className="sm:hidden mt-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
        <div className="flex justify-between text-[10px] font-display font-bold text-stone-200 uppercase mb-0.5">
          <span>{boss.name}</span>
          <span className="font-mono-num text-stone-400">{hud.climbAltitude}m</span>
        </div>
        <div className="h-[3px] bg-stone-950/85 overflow-hidden">
          <div className="h-full bg-red-700" style={{ width: `${hpPct}%` }} />
        </div>
      </div>

      {/* Center Reticle + Transient Prompts Only */}
      <div className="fixed inset-0 pointer-events-none flex flex-col items-center justify-center">
        <svg width="20" height="20" viewBox="0 0 26 26" className="opacity-70">
          <circle cx="13" cy="13" r="7" fill="none" stroke="#d6d3d1" strokeWidth="1" />
          <circle cx="13" cy="13" r="1.4" fill="#dc2626" />
        </svg>

        {migratingReason && (
          <div className="mt-5 px-3.5 py-1 bg-sky-950/90 border border-sky-500/80 text-sky-200 font-mono-num text-[11px] uppercase tracking-wider text-center mx-4">
            Transferring Squad Host... ({migratingReason})
          </div>
        )}

        {seatNotice && (
          <div className="mt-3 px-3 py-1 bg-amber-950/90 border border-amber-500/80 text-amber-200 font-mono-num text-[11px] text-center mx-4">
            {seatNotice}
          </div>
        )}

        {hud.titanAttackWarning && (
          <div className="mt-7 px-3.5 py-1 bg-red-950/88 border border-red-600/85 text-red-200 font-display font-bold text-xs uppercase tracking-wider text-center mx-4">
            {hud.titanAttackWarning}
          </div>
        )}

        {hud.interactPrompt && (
          <div className="mt-4 px-3 py-1 bg-[#070709]/85 border border-amber-600/80 text-amber-400 font-mono-num text-[11px] font-bold text-center mx-4">
            {hud.interactPrompt}
          </div>
        )}

        {hud.puzzle && (hud.phase === 'cranial_interior' || hud.phase === 'core_defense') && (
          <div className="mt-5 bg-[#120608]/90 border border-red-700/80 px-3.5 py-2.5 max-w-sm w-[88vw]">
            <div className="flex justify-between items-center text-[11px] font-display font-bold text-red-200 uppercase mb-1.5">
              <span>{hud.puzzle.title}</span>
              <span className="font-mono-num">
                {hud.puzzle.nodes.filter((n) => n.activated).length}/{hud.puzzle.nodes.length}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1 mb-1.5">
              {hud.puzzle.nodes.map((n) => (
                <div
                  key={n.id}
                  className={`px-2 py-0.5 text-[10px] font-mono-num border ${
                    n.activated
                      ? 'bg-emerald-950/80 border-emerald-600 text-emerald-300'
                      : 'bg-stone-950/80 border-stone-800 text-stone-300'
                  }`}
                >
                  {n.label} {n.activated ? '· OK' : ''}
                </div>
              ))}
            </div>
            {hud.phase === 'core_defense' && (
              <div className="h-1.5 bg-stone-950 border border-amber-700/70">
                <div
                  className="h-full bg-amber-600 transition-all duration-100"
                  style={{ width: `${Math.round(hud.puzzle.chargeProgress * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Whisper-Quiet Borderless Bottom Line (No Heavy Toolbar Boxes) */}
      <div className="mt-auto flex flex-col items-center gap-1">
        {radioFeed.length > 0 && (
          <div className="text-[10px] font-mono-num text-stone-300/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] max-w-md truncate">
            <span className="text-red-400">{radioFeed[radioFeed.length - 1].sender}:</span>{' '}
            {radioFeed[radioFeed.length - 1].text}
          </div>
        )}
        <div className="text-[10px] font-mono-num text-stone-400/75 tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
          {hud.inVehicle
            ? hud.activeRole.toLowerCase().includes('loader') || hud.activeRole.toLowerCase().includes('ammo')
              ? '[1-4] Seat · [A/D] Left/Back/Right Gun · [R] MG Reload · [T] Cannon Breech · [F] Exit'
              : '[1-4] Seat · [E] Grapple · [R] Reload · [V] Repair · [F] Exit'
            : '[F] Board · [E] Interact · [R] Reload'}
        </div>
      </div>
    </div>
  );
};
