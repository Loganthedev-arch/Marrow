import React, { useState } from 'react';
import {
  BOSSES,
  BURJ_KHALIFA_HEIGHT_M,
  UPGRADE_LABELS,
  VEHICLES,
  getVehicleById,
} from '../game/data';
import { formatRoomCode, type SignalingStatus } from '../game/multiplayer';
import { computeScalingProfile, getUpgradeCost } from '../game/rules';
import type {
  BossId,
  ProgressionData,
  RoomState,
  UpgradeKey,
  VehicleId,
} from '../types/game';

export type HqStationId = 'garage' | 'missions' | 'upgrades' | 'cosmetics' | 'trophies' | 'lobby' | null;

interface HeadquartersOverlayProps {
  activeStation: HqStationId;
  nearbyStation: string | null;
  onSelectStation: (station: HqStationId) => void;
  selectedVehicleId: VehicleId;
  onSelectVehicle: (id: VehicleId) => void;
  selectedBossId: BossId;
  onSelectBoss: (id: BossId) => void;
  progression: ProgressionData;
  onPurchaseUpgrade: (key: UpgradeKey) => void;
  onSelectCosmetic: (slot: 'vehicleSkin' | 'playerSkin' | 'weaponSkin', value: string) => void;
  squadCount: number;
  onChangeSquadCount: (n: number) => void;
  room: RoomState | null;
  localPlayerId: string;
  signalingStatus: SignalingStatus;
  joiningRoomCode?: string | null;
  playerName: string;
  onChangePlayerName: (name: string) => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleRoomLock: (locked: boolean) => void;
  onKickPeer: (peerId: string) => void;
  onClaimSeat: (vehicleEntityId: string, seatIndex: number) => void;
  onSpawnOwnVehicle: () => void;
  roomError: string | null;
  seatNotice?: string | null;
  onDeploy: () => void;
  onOpenCustomize: () => void;
  onReturnTitle: () => void;
}

export const HeadquartersOverlay: React.FC<HeadquartersOverlayProps> = ({
  activeStation,
  nearbyStation,
  onSelectStation,
  selectedVehicleId,
  onSelectVehicle,
  selectedBossId,
  onSelectBoss,
  progression,
  onPurchaseUpgrade,
  onSelectCosmetic,
  squadCount,
  onChangeSquadCount,
  room,
  localPlayerId,
  signalingStatus,
  joiningRoomCode,
  playerName,
  onChangePlayerName,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleRoomLock,
  onKickPeer,
  onClaimSeat,
  onSpawnOwnVehicle,
  roomError,
  seatNotice,
  onDeploy,
  onOpenCustomize,
  onReturnTitle,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const selectedBoss = BOSSES.find((b) => b.id === selectedBossId) || BOSSES[0];
  const selectedVehicle = VEHICLES.find((v) => v.id === selectedVehicleId) || VEHICLES[0];
  const effectivePlayers = room ? room.players.length : squadCount;
  const scaling = computeScalingProfile(effectivePlayers);
  const isHost = Boolean(room && room.hostId === localPlayerId);

  const handleCopyInvite = () => {
    if (!room) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    }).catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-5">
      {/* Top HQ Status Bar */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto bg-[#09090c]/94 border border-stone-800 px-4 py-3 flex items-center gap-6">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-red-500">Command Deck</div>
            <div className="font-display font-bold text-lg text-stone-100">Vanguard Headquarters</div>
          </div>
          <div className="h-8 w-px bg-stone-800" />
          <div className="font-mono-num text-xs text-stone-300 space-y-0.5">
            <div>Target: <span className="text-red-400 font-semibold">{selectedBoss.name}</span> ({selectedBoss.heightMeters}m)</div>
            <div>Vehicle: <span className="text-amber-400 font-semibold">{selectedVehicle.name}</span></div>
          </div>
          <div className="h-8 w-px bg-stone-800" />
          <div className="font-mono-num text-xs text-stone-300 space-y-0.5">
            <div>Credits: <span className="text-amber-400 font-semibold">{progression.credits}</span></div>
            <div>Rank {progression.level} · {progression.xp} XP</div>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenCustomize}
            className="px-4 py-2.5 bg-[#0b0a0d]/94 hover:bg-stone-900 border border-amber-700/80 text-xs font-display font-semibold uppercase tracking-wider text-amber-400 cursor-pointer whitespace-nowrap shrink-0"
          >
            Customize Operative
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="px-4 py-2.5 bg-[#09090c]/94 hover:bg-stone-900 border border-stone-800 text-xs font-medium text-stone-300 cursor-pointer whitespace-nowrap shrink-0"
          >
            Title Screen
          </button>
          <button
            type="button"
            data-start="true"
            onClick={onDeploy}
            className="px-6 py-2.5 bg-red-800 hover:bg-red-700 border border-red-600 text-stone-100 font-display font-bold text-sm uppercase tracking-wider cursor-pointer whitespace-nowrap shrink-0"
          >
            Deploy Mission
          </button>
        </div>
      </div>

      {/* Nearby walkable station prompt */}
      {!activeStation && nearbyStation && (
        <div className="self-center pointer-events-auto">
          <button
            type="button"
            onClick={() => onSelectStation(nearbyStation as HqStationId)}
            className="px-5 py-2.5 bg-[#0f172a]/95 border border-sky-400/70 text-sky-300 text-sm font-medium cursor-pointer"
          >
            Press [E] or Click to Open {nearbyStation.toUpperCase()} Station
          </button>
        </div>
      )}

      {/* Active Station Drawer */}
      {activeStation && (
        <div className="pointer-events-auto self-center w-full max-w-5xl max-h-[68vh] overflow-y-auto bg-[#0c111a]/96 border border-slate-600/80 p-6">
          <div className="flex items-center justify-between border-b border-slate-700/80 pb-3 mb-5">
            <h2 className="font-display font-bold text-xl text-slate-100 uppercase tracking-wide">
              {activeStation === 'garage' && 'Vehicle Selection Garage (10 Vehicles)'}
              {activeStation === 'missions' && 'Colossal Titan Command Screen (10 Bosses)'}
              {activeStation === 'upgrades' && 'Ordnance & Vehicle Upgrade Bay'}
              {activeStation === 'cosmetics' && 'Armory & Skin Customization'}
              {activeStation === 'trophies' && 'Titan Trophy Hall'}
              {activeStation === 'lobby' && '1–10 Player Cooperative Squad Lobby'}
            </h2>
            <button
              type="button"
              onClick={() => onSelectStation(null)}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
            >
              Close
            </button>
          </div>

          {activeStation === 'garage' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {VEHICLES.map((v) => {
                const selected = v.id === selectedVehicleId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onSelectVehicle(v.id)}
                    className={`text-left p-4 border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-slate-800/95 border-amber-400'
                        : 'bg-slate-900/80 border-slate-700/80 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 mb-1">
                      <span className="font-display font-bold text-base text-slate-100">{v.name}</span>
                      <span className="text-xs text-amber-400 font-mono-num">{v.classification}</span>
                    </div>
                    <p className="text-xs text-slate-300 mb-2">{v.purpose}</p>
                    <div className="text-[11px] text-slate-400 font-mono-num space-y-1">
                      <div>Special: <span className="text-slate-200">{v.specialName}</span> — {v.specialDesc}</div>
                      <div>Crew ({v.crewRoles.length}): {v.crewRoles.join(' · ')}</div>
                      <div>HP {v.maxHp} · DMG {v.damage} · Armor Break {v.armorBreak}x · Speed {v.speed}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {activeStation === 'missions' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {BOSSES.map((b) => {
                const selected = b.id === selectedBossId;
                const defeated = progression.defeatedBosses.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectBoss(b.id)}
                    className={`text-left p-4 border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-slate-800/95 border-amber-400'
                        : 'bg-slate-900/80 border-slate-700/80 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 mb-1">
                      <span className="font-display font-bold text-base text-slate-100">
                        {b.index}. {b.name}
                      </span>
                      <span className="text-xs font-mono-num text-amber-400">
                        {b.heightMeters}m ({Math.round((b.heightMeters / BURJ_KHALIFA_HEIGHT_M) * 100)}% Burj Khalifa)
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mb-1.5">
                      {b.environmentName} · {b.title} {defeated ? '· Defeated' : ''}
                    </div>
                    <p className="text-xs text-slate-300 mb-2">{b.appearance}</p>
                    <div className="text-[11px] text-slate-400 font-mono-num space-y-0.5">
                      <div>Weak Point: {b.weakPointDesc}</div>
                      <div>Skull Entry: {b.headEntryMethod}</div>
                      <div>Cranial Puzzle: {b.puzzleName}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {activeStation === 'upgrades' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(Object.keys(UPGRADE_LABELS) as UpgradeKey[]).map((key) => {
                const info = UPGRADE_LABELS[key];
                const lvl = progression.upgrades[key] || 0;
                const cost = getUpgradeCost(lvl);
                const maxed = lvl >= info.maxLevel;
                const canBuy = !maxed && progression.credits >= cost;
                return (
                  <div key={key} className="p-4 bg-slate-900/85 border border-slate-700/80 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-display font-bold text-sm text-slate-100">
                        {info.name} <span className="text-amber-400 font-mono-num">Tier {lvl}/{info.maxLevel}</span>
                      </div>
                      <div className="text-xs text-slate-400 mt-1">{info.desc}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!canBuy}
                      onClick={() => onPurchaseUpgrade(key)}
                      className={`px-4 py-2 text-xs font-mono-num font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                        maxed
                          ? 'bg-emerald-900/60 text-emerald-300 border border-emerald-700'
                          : canBuy
                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {maxed ? 'MAXED' : `Upgrade (${cost})`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activeStation === 'cosmetics' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Vehicle Skins</h3>
                <div className="space-y-2">
                  {progression.unlockedVehicleSkins.map((skin) => (
                    <button
                      key={skin}
                      type="button"
                      onClick={() => onSelectCosmetic('vehicleSkin', skin)}
                      className={`w-full text-left px-3 py-2 text-xs border cursor-pointer ${
                        progression.selectedCosmetics.vehicleSkin === skin
                          ? 'bg-slate-800 border-amber-400 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-200'
                      }`}
                    >
                      {skin}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Operative Armor</h3>
                <div className="space-y-2">
                  {progression.unlockedPlayerSkins.map((skin) => (
                    <button
                      key={skin}
                      type="button"
                      onClick={() => onSelectCosmetic('playerSkin', skin)}
                      className={`w-full text-left px-3 py-2 text-xs border cursor-pointer ${
                        progression.selectedCosmetics.playerSkin === skin
                          ? 'bg-slate-800 border-amber-400 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-200'
                      }`}
                    >
                      {skin}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Weapon Finishes</h3>
                <div className="space-y-2">
                  {progression.unlockedWeaponSkins.map((skin) => (
                    <button
                      key={skin}
                      type="button"
                      onClick={() => onSelectCosmetic('weaponSkin', skin)}
                      className={`w-full text-left px-3 py-2 text-xs border cursor-pointer ${
                        progression.selectedCosmetics.weaponSkin === skin
                          ? 'bg-slate-800 border-amber-400 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-200'
                      }`}
                    >
                      {skin}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeStation === 'trophies' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {BOSSES.map((b) => {
                const earned = progression.unlockedTrophies.includes(b.trophyName);
                return (
                  <div
                    key={b.id}
                    className={`p-4 border ${
                      earned ? 'bg-slate-800/90 border-amber-500/70' : 'bg-slate-900/60 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm text-slate-100">{b.trophyName}</span>
                      <span className="text-xs font-mono-num text-slate-400">{earned ? 'Unlocked' : 'Locked'}</span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">Defeat {b.name} ({b.heightMeters}m)</div>
                  </div>
                );
              })}
            </div>
          )}

          {activeStation === 'lobby' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-slate-900/90 border border-slate-700 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Operative Callsign &amp; Direct P2P Room
                    </div>
                    <span
                      className={`text-[10px] font-mono-num uppercase px-2 py-0.5 bg-slate-950 border ${
                        signalingStatus === 'connected'
                          ? 'border-emerald-700 text-emerald-400'
                          : signalingStatus === 'connecting'
                            ? 'border-amber-700 text-amber-300'
                            : 'border-rose-700 text-rose-400'
                      }`}
                    >
                      {signalingStatus === 'connected'
                        ? 'Signaling Online · WebRTC STUN'
                        : signalingStatus === 'connecting'
                          ? 'Signaling Connecting...'
                          : 'Signaling Offline'}
                    </span>
                  </div>
                  {signalingStatus === 'offline' && (
                    <div className="text-[11px] font-mono-num text-rose-300 bg-rose-950/60 border border-rose-800 px-2.5 py-1.5">
                      Cannot reach room signaling server (<code className="text-rose-200">/ws</code>). Start the game via <code className="text-amber-300">npm run dev</code> (Express server) rather than a static server.
                    </div>
                  )}
                  {!room && joiningRoomCode && (
                    <div className="text-xs font-mono-num text-sky-300 bg-sky-950/60 border border-sky-700 px-2.5 py-1.5">
                      Joining Squad Room {formatRoomCode(joiningRoomCode)}...
                    </div>
                  )}
                  <input
                    type="text"
                    value={playerName}
                    onChange={(e) => onChangePlayerName(e.target.value)}
                    placeholder="Callsign"
                    aria-label="Operative Callsign"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 text-sm text-slate-100"
                  />
                  {!room ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={onCreateRoom}
                        className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold uppercase cursor-pointer"
                      >
                        Create Squad Room
                      </button>
                      <input
                        type="text"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="K7M-4XP"
                        aria-label="Squad Room Code"
                        className="w-32 px-3 py-2 bg-slate-950 border border-slate-700 text-xs font-mono-num text-slate-100 uppercase tracking-widest"
                      />
                      <button
                        type="button"
                        onClick={() => onJoinRoom(joinCode)}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 text-xs font-bold uppercase cursor-pointer"
                      >
                        Join Room
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-950 border border-emerald-700/70">
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">
                            Squad Room Code {isHost ? '· You Are Host' : '· Connected to Host'}
                          </div>
                          <div className="font-mono-num text-lg font-bold tracking-[0.18em] text-emerald-400">
                            {formatRoomCode(room.code)}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={handleCopyInvite}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-slate-950 text-[11px] font-bold uppercase cursor-pointer"
                          >
                            {copiedInvite ? 'Copied Link!' : 'Copy Invite Link'}
                          </button>
                          {isHost && (
                            <button
                              type="button"
                              onClick={() => onToggleRoomLock(!room.locked)}
                              className={`px-3 py-1.5 text-[11px] font-bold uppercase border cursor-pointer ${
                                room.locked
                                  ? 'bg-amber-900/60 border-amber-500 text-amber-300'
                                  : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                              }`}
                            >
                              {room.locked ? 'Locked' : 'Lock Room'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={onLeaveRoom}
                            className="px-3 py-1.5 bg-rose-950 hover:bg-rose-900 border border-rose-700 text-rose-200 text-[11px] font-bold uppercase cursor-pointer"
                          >
                            Leave
                          </button>
                        </div>
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-400">
                        {room.players.length}/10 Operatives · Epoch #{room.hostEpoch ?? 1}
                      </div>
                    </div>
                  )}
                  {roomError && <div className="text-xs text-rose-400">{roomError}</div>}
                  {seatNotice && <div className="text-xs text-amber-400">{seatNotice}</div>}
                </div>

                <div className="p-4 bg-slate-900/90 border border-slate-700 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Dynamic Player Scaling (1–10 Players)</div>
                  <div className="flex items-center justify-between text-xs text-slate-200 font-mono-num">
                    <span>Simulated / Active Squad Size:</span>
                    <span className="text-amber-400 font-bold">{effectivePlayers} / 10</span>
                  </div>
                  {!room && (
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={squadCount}
                      onChange={(e) => onChangeSquadCount(Number(e.target.value))}
                      aria-label="Squad Size Scaling Preview"
                      className="w-full accent-amber-500"
                    />
                  )}
                  <div className="text-xs text-slate-300 space-y-1 font-mono-num">
                    <div>Mode: <span className="text-sky-300">{scaling.label}</span></div>
                    <div>AI Crew Support: {scaling.aiCrewCount} automated crew slots</div>
                    <div>Cranial Puzzle: {scaling.sequentialMode ? 'Sequential (1-Player Safe)' : `${scaling.simultaneousNodesRequired} Simultaneous Nodes`}</div>
                    <div>Titan HP Scale: {Math.round(scaling.bossHpMultiplier * 100)}%</div>
                  </div>
                </div>
              </div>

              {room && (
                <>
                  {/* Shared Multi-Crew Vehicle Seating Motor Pool */}
                  <div className="border-t border-slate-700 pt-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-200">
                          Shared Multi-Crew Squad Vehicles
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Click any open seat to crew a squadmate&apos;s vehicle together, or bring your own vehicle ({selectedVehicle.name}).
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onSpawnOwnVehicle}
                        className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold uppercase cursor-pointer"
                      >
                        Bring Own {selectedVehicle.name}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(room.vehicles ?? []).map((veh, vIdx) => {
                        const spec = getVehicleById(veh.vehicleId);
                        return (
                          <div key={veh.entityId} className="p-3 bg-slate-900/95 border border-slate-700 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="font-display font-bold text-sm text-slate-100">
                                  Unit {vIdx + 1}: {spec.name}
                                </div>
                                <div className="text-[11px] font-mono-num text-amber-400">
                                  {spec.classification}
                                </div>
                              </div>
                              <span className="text-[11px] font-mono-num text-slate-400">
                                {veh.seats.filter(Boolean).length}/{veh.seats.length} Crew
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              {veh.seats.map((occupantId, seatIdx) => {
                                const roleName = spec.crewRoles[seatIdx] || `Seat ${seatIdx + 1}`;
                                const occupant = occupantId
                                  ? room.players.find((p) => p.id === occupantId)
                                  : null;
                                const isMine = occupantId === localPlayerId;
                                const occupiedByOther = Boolean(occupantId && !isMine);
                                return (
                                  <button
                                    key={seatIdx}
                                    type="button"
                                    disabled={occupiedByOther}
                                    onClick={() => onClaimSeat(veh.entityId, seatIdx)}
                                    className={`text-left px-2.5 py-1.5 border text-[11px] font-mono-num transition-colors ${
                                      isMine
                                        ? 'bg-red-900/70 border-red-500 text-stone-100 cursor-default'
                                        : occupiedByOther
                                          ? 'bg-slate-950/90 border-sky-700/70 text-sky-300 cursor-not-allowed'
                                          : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-emerald-500 hover:text-emerald-300 cursor-pointer'
                                    }`}
                                  >
                                    <div className="font-bold truncate">
                                      [{seatIdx + 1}] {roleName}
                                    </div>
                                    <div className="text-[10px] truncate opacity-85">
                                      {isMine
                                        ? 'YOU'
                                        : occupant
                                          ? occupant.name
                                          : 'OPEN · Click to Board'}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Squad Roster & P2P Connection Status */}
                  <div className="border-t border-slate-700 pt-3">
                    <div className="text-xs text-slate-400 mb-2">Active Squad Roster &amp; P2P Links</div>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                      {room.players.map((p) => {
                        const isPlayerHost = p.id === room.hostId;
                        const status = p.connectionStatus || 'connected';
                        return (
                          <div key={p.id} className="p-2 bg-slate-900 border border-slate-700 text-xs font-mono-num space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-slate-100 truncate">
                                {p.name}
                              </span>
                              {isPlayerHost && (
                                <span className="text-[9px] px-1 bg-amber-500/20 border border-amber-500/60 text-amber-300">
                                  HOST
                                </span>
                              )}
                            </div>
                            <div className="text-amber-400 text-[11px] truncate">{p.crewRole}</div>
                            <div className="flex items-center justify-between text-[10px]">
                              <span
                                className={
                                  status === 'connected'
                                    ? 'text-emerald-400'
                                    : status === 'failed'
                                      ? 'text-rose-400'
                                      : 'text-amber-300'
                                }
                              >
                                {status === 'connected'
                                  ? p.rttMs
                                    ? `P2P ${p.rttMs}ms`
                                    : 'P2P Direct'
                                  : status === 'failed'
                                    ? 'NAT Blocked'
                                    : 'Connecting...'}
                              </span>
                              {isHost && p.id !== localPlayerId && (
                                <button
                                  type="button"
                                  onClick={() => onKickPeer(p.id)}
                                  className="text-rose-400 hover:text-rose-300 underline cursor-pointer"
                                >
                                  Kick
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bottom HQ Navigation Dock (Collapsible Console Tabs + Walk Hint) */}
      <div className="pointer-events-auto self-center flex flex-col items-center gap-2">
        <div className="bg-[#09090c]/95 border border-stone-800 p-1.5 flex flex-wrap items-center justify-center gap-1.5">
          {(
            [
              ['missions', 'Titan Select (10)'],
              ['garage', 'Vehicle Garage (10)'],
              ['upgrades', 'Upgrades'],
              ['cosmetics', 'Skins'],
              ['trophies', 'Trophy Hall'],
              ['lobby', `Squad (${effectivePlayers}/10)`],
            ] as Array<[HqStationId, string]>
          ).map(([id, label]) => (
            <button
              key={String(id)}
              type="button"
              onClick={() => onSelectStation(activeStation === id ? null : id)}
              className={`px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeStation === id
                  ? 'bg-red-800 text-stone-100 font-bold'
                  : 'bg-stone-950/90 text-stone-300 hover:bg-stone-900'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={onOpenCustomize}
            className="px-3.5 py-2 text-xs font-medium bg-stone-950 border border-amber-700/70 text-amber-400 hover:bg-stone-900 cursor-pointer whitespace-nowrap shrink-0"
          >
            Operative Face &amp; Body
          </button>
        </div>
        <div className="text-[11px] text-stone-400 font-mono-num hud-stroke">
          Walk HQ with WASD · Press E near any console or use dock buttons
        </div>
      </div>
    </div>
  );
};
