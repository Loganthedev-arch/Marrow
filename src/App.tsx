import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterCustomizerOverlay } from './components/CharacterCustomizerOverlay';
import { HeadquartersOverlay, type HqStationId } from './components/HeadquartersOverlay';
import { MissionHud } from './components/MissionHud';
import { OutcomeModal, PauseModal } from './components/StatusModals';
import { TitleScreen } from './components/TitleScreen';
import { soundEngine } from './game/audio';
import { BOSSES, DEFAULT_PROGRESSION, getBossById } from './game/data';
import { ColossalEngine, type GraphicsQuality } from './game/engine';
import { P2PMultiplayerSession, type SignalingStatus } from './game/multiplayer';
import {
  calculateMissionRewards,
  getUpgradeCost,
  normalizeCharacterAppearance,
} from './game/rules';
import type {
  BossId,
  CharacterAppearance,
  GameScreenState,
  MissionHudSnapshot,
  ProgressionData,
  RadioMessage,
  RoomState,
  UpgradeKey,
  VehicleId,
} from './types/game';

const STORAGE_KEY = 'colossal_titanfall_progression_v1';
const QUALITY_KEY = 'colossal_titanfall_quality_v1';

function loadGraphicsQuality(): GraphicsQuality {
  try {
    const val = localStorage.getItem(QUALITY_KEY);
    return val === 'balanced' ? 'balanced' : 'performance';
  } catch {
    return 'performance';
  }
}

function loadProgression(): ProgressionData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESSION;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PROGRESSION,
      ...parsed,
      characterAppearance: normalizeCharacterAppearance(parsed?.characterAppearance),
    };
  } catch {
    return DEFAULT_PROGRESSION;
  }
}

const INITIAL_HUD: MissionHudSnapshot = {
  phase: 'ground_assault',
  bossHp: 10000,
  bossMaxHp: 10000,
  bossArmor: 3600,
  bossMaxArmor: 3600,
  skullArmor: 1600,
  skullMaxArmor: 1600,
  playerHp: 100,
  playerMaxHp: 100,
  stamina: 100,
  grip: 100,
  downed: false,
  fallingWarning: false,
  inVehicle: true,
  vehicleHp: 520,
  vehicleMaxHp: 520,
  ammo: 18,
  maxAmmo: 18,
  reloading: false,
  reloadProgress: 1,
  specialCooldown: 0,
  specialMaxCooldown: 8,
  activeRoleIndex: 0,
  activeRole: 'Driver',
  climbAltitude: 0,
  titanHeight: 890,
  titanAttackWarning: null,
  titanShaking: false,
  nearbyEnemies: 0,
  enemiesKilled: 0,
  damageDealt: 0,
  elapsedSeconds: 0,
  score: 0,
  puzzle: null,
  interactPrompt: null,
  aiCrewActive: ['Main Gunner', 'Loader', 'Mechanic'],
  playerCount: 1,
  outcome: 'none',
};

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ColossalEngine | null>(null);
  const mpRef = useRef<P2PMultiplayerSession | null>(null);
  const seatNoticeTimerRef = useRef<number | null>(null);

  const [screen, setScreen] = useState<GameScreenState>('title');
  const [customizeReturnTo, setCustomizeReturnTo] = useState<'title' | 'hq'>('title');
  const [progression, setProgression] = useState<ProgressionData>(loadProgression);
  const [selectedBossId, setSelectedBossId] = useState<BossId>(() => {
    const requested = new URLSearchParams(window.location.search).get('boss');
    return requested && BOSSES.some((b) => b.id === requested) ? (requested as BossId) : 'devourer';
  });
  const [selectedVehicleId, setSelectedVehicleId] = useState<VehicleId>('titan_breaker');
  const [squadCount, setSquadCount] = useState(1);
  const [playerName, setPlayerName] = useState(() => `Operative-${Math.floor(10 + Math.random() * 90)}`);

  const [activeStation, setActiveStation] = useState<HqStationId>(null);
  const [nearbyStation, setNearbyStation] = useState<string | null>(null);

  const [hud, setHud] = useState<MissionHudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(loadGraphicsQuality);
  const [radioFeed, setRadioFeed] = useState<RadioMessage[]>([]);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [signalingStatus, setSignalingStatus] = useState<SignalingStatus>('connecting');
  const [joiningRoomCode, setJoiningRoomCode] = useState<string | null>(() => {
    const code = new URLSearchParams(window.location.search).get('room');
    return code ? code.trim().toUpperCase() : null;
  });
  const [roomError, setRoomError] = useState<string | null>(null);
  const [seatNotice, setSeatNotice] = useState<string | null>(null);
  const [migratingReason, setMigratingReason] = useState<string | null>(null);

  const [outcomeData, setOutcomeData] = useState<{
    victory: boolean;
    snapshot: MissionHudSnapshot;
    xpEarned: number;
    creditsEarned: number;
    unlockedSkins: string[];
    unlockedTrophy: string | null;
  } | null>(null);

  const flashSeatNotice = useCallback((msg: string) => {
    setSeatNotice(msg);
    if (seatNoticeTimerRef.current !== null) clearTimeout(seatNoticeTimerRef.current);
    seatNoticeTimerRef.current = window.setTimeout(() => {
      setSeatNotice(null);
      seatNoticeTimerRef.current = null;
    }, 3200);
  }, []);

  // Sync document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  // Persist progression locally & keep P2P profile synced
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progression));
    } catch {
      // Ignore storage quota errors
    }
    engineRef.current?.updateProgression(progression);
    mpRef.current?.updateLocalProfile({
      appearance: progression.characterAppearance,
      cosmetics: progression.selectedCosmetics,
      upgrades: progression.upgrades,
    });
  }, [progression]);

  useEffect(() => {
    mpRef.current?.updateLocalProfile({ name: playerName, vehicleId: selectedVehicleId });
  }, [playerName, selectedVehicleId]);

  const startMission = useCallback(
    (bossId: BossId, vehicleId: VehicleId, count: number) => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setOutcomeData(null);
      setActiveStation(null);
      setScreen('playing');
      engineRef.current?.startMission(bossId, vehicleId, count);
    },
    []
  );

  const enterHq = useCallback(() => {
    setOutcomeData(null);
    setScreen('hq');
    engineRef.current?.enterHeadquarters(selectedVehicleId, selectedBossId);
  }, [selectedBossId, selectedVehicleId]);

  const openCustomize = useCallback((returnTo: 'title' | 'hq') => {
    setOutcomeData(null);
    setActiveStation(null);
    setCustomizeReturnTo(returnTo);
    setScreen('customize');
    engineRef.current?.enterCustomize(refs.current.progression.characterAppearance);
  }, []);

  const handleUpdateAppearance = useCallback((next: CharacterAppearance) => {
    const normalized = normalizeCharacterAppearance(next);
    setProgression((prev) => ({
      ...prev,
      characterAppearance: normalized,
    }));
    engineRef.current?.updateCharacterAppearance(normalized);
  }, []);

  const refs = useRef({
    progression,
    selectedBossId,
    selectedVehicleId,
    squadCount,
    playerName,
    room,
    startMission,
    flashSeatNotice,
  });
  refs.current = {
    progression,
    selectedBossId,
    selectedVehicleId,
    squadCount,
    playerName,
    room,
    startMission,
    flashSeatNotice,
  };

  const buildLocalProfile = useCallback(
    () => ({
      name: refs.current.playerName || 'Operative-1',
      vehicleId: refs.current.selectedVehicleId,
      appearance: refs.current.progression.characterAppearance,
      cosmetics: refs.current.progression.selectedCosmetics,
      upgrades: refs.current.progression.upgrades,
    }),
    []
  );

  // Mount Three.js engine & P2P WebRTC MultiplayerSession once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const mp = new P2PMultiplayerSession(
      {
        name: refs.current.playerName,
        vehicleId: refs.current.selectedVehicleId,
        appearance: refs.current.progression.characterAppearance,
        cosmetics: refs.current.progression.selectedCosmetics,
        upgrades: refs.current.progression.upgrades,
      },
      {
        onSignalingStatus: (status) => setSignalingStatus(status),
        onRoomUpdated: (netRoom, legacyRoom, role) => {
          setRoom(legacyRoom);
          setRoomError(null);
          if (netRoom) {
            setJoiningRoomCode(null);
            setSelectedBossId(netRoom.bossId);
            const me = netRoom.players.find((p) => p.id === mp.playerId);
            if (me && me.vehicleId !== refs.current.selectedVehicleId) {
              setSelectedVehicleId(me.vehicleId);
            }
          }
          engineRef.current?.syncNetworkRoom(netRoom, mp.playerId, role);
        },
        onMissionLaunched: (netRoom, _enemies, role) => {
          setJoiningRoomCode(null);
          const me = netRoom.players.find((p) => p.id === mp.playerId);
          const effectiveVehicle = me?.vehicleId || refs.current.selectedVehicleId;
          setSelectedVehicleId(effectiveVehicle);
          setSelectedBossId(netRoom.bossId);
          refs.current.startMission(netRoom.bossId, effectiveVehicle, netRoom.players.length);
          engineRef.current?.syncNetworkRoom(netRoom, mp.playerId, role);
        },
        onReturnToHq: (netRoom) => {
          setOutcomeData(null);
          setScreen('hq');
          setActiveStation('lobby');
          const me = netRoom.players.find((p) => p.id === mp.playerId);
          engineRef.current?.enterHeadquarters(me?.vehicleId || refs.current.selectedVehicleId, netRoom.bossId);
        },
        onHostPeerStateSynced: (netRoom) => {
          engineRef.current?.applyHostPeerState(netRoom);
        },
        onWorldStateFrame: (packet, netRoom) => {
          engineRef.current?.applyHostWorldFrame(packet, netRoom);
        },
        onEnemiesStateFrame: (packet) => {
          engineRef.current?.applyHostEnemiesFrame(packet);
        },
        onRemoteWeaponFired: (msg) => {
          engineRef.current?.spawnRemoteWeaponFire(msg);
        },
        onVehicleHit: (vehicleEntityId, hp, hitImpulse) => {
          engineRef.current?.applyRemoteVehicleHit(vehicleEntityId, hp, hitImpulse);
        },
        onVehicleSpecial: (vehicleEntityId, vehicleId) => {
          engineRef.current?.applyRemoteVehicleSpecial(vehicleEntityId, vehicleId);
        },
        onBossSync: (msg) => {
          engineRef.current?.applyNetworkBossSyncFull(msg);
        },
        onPuzzleSync: (nodesActivated, charge, phase) => {
          engineRef.current?.applyNetworkPuzzleSync(nodesActivated, charge, phase);
        },
        onEnemyDamageFromPeer: (enemyId, damage) => {
          engineRef.current?.applyRemoteEnemyDamage(enemyId, damage);
        },
        onPlayerRescued: (targetId, rescuer) => {
          engineRef.current?.applyPlayerRescued(targetId);
          refs.current.flashSeatNotice(`${rescuer} revived an operative!`);
        },
        onRadioMessage: (msg) => {
          setRadioFeed((prev) => [...prev.slice(-5), msg]);
        },
        onMigratingChange: (migrating, reason) => {
          setMigratingReason(migrating ? reason || 'Electing new host' : null);
          engineRef.current?.setNetMigrating(migrating);
        },
        onSeatNotice: (notice) => {
          refs.current.flashSeatNotice(notice);
        },
        onError: (err) => {
          setJoiningRoomCode(null);
          setRoomError(err);
        },
      }
    );
    mpRef.current = mp;

    const engine = new ColossalEngine(
      host,
      refs.current.progression,
      {
        onHudUpdate: (snapshot) => setHud(snapshot),
        onHqStationNear: (st) => setNearbyStation(st),
        onMissionEnd: (victory, snapshot) => {
          const boss = getBossById(refs.current.selectedBossId);
          const res = calculateMissionRewards({
            progression: refs.current.progression,
            boss,
            victory,
            elapsedSeconds: snapshot.elapsedSeconds,
            damageDealt: snapshot.damageDealt,
            enemiesKilled: snapshot.enemiesKilled,
          });
          setProgression(res.updatedProgression);
          setOutcomeData({
            victory,
            snapshot,
            xpEarned: res.xpEarned,
            creditsEarned: res.creditsEarned,
            unlockedSkins: res.unlockedSkins,
            unlockedTrophy: res.unlockedTrophy,
          });
          setScreen('gameover');
        },
        onBossDamageNetwork: (armorDmg, hpDmg, skullDmg, phase) => {
          mpRef.current?.sendBossDamage(armorDmg, hpDmg, skullDmg, phase);
        },
        onPuzzleNetwork: (nodeId, activated, charge, phase) => {
          mpRef.current?.sendPuzzleInteract(nodeId, activated, charge, phase);
        },
        onPeerStateFrame: (state) => {
          mpRef.current?.sendPeerLocalState(state);
        },
        onHostWorldBroadcast: (simTimeSeconds, titanActionTimer, titanShaking) => {
          mpRef.current?.broadcastHostWorldFrame(simTimeSeconds, titanActionTimer, titanShaking);
        },
        onHostEnemiesBroadcast: (simTimeSeconds, enemies) => {
          mpRef.current?.broadcastHostEnemiesFrame(simTimeSeconds, enemies);
        },
        onHostBossSync: (params) => {
          mpRef.current?.syncBossStateFromHost(params);
        },
        onHostVehicleHit: (vehicleEntityId, newHp, hitImpulse) => {
          mpRef.current?.broadcastVehicleHitFromHost(vehicleEntityId, newHp, hitImpulse);
        },
        onWeaponFireNetwork: (payload) => {
          mpRef.current?.sendWeaponFire(payload);
        },
        onShellLoadedNetwork: (vehicleEntityId, delta) => {
          mpRef.current?.sendShellLoaded(vehicleEntityId, delta);
        },
        onMinigunReloadedNetwork: (vehicleEntityId, slot, ammo) => {
          mpRef.current?.sendMinigunReloaded(vehicleEntityId, slot, ammo);
        },
        onVehicleRepairNetwork: (vehicleEntityId, healAmount) => {
          mpRef.current?.sendVehicleRepair(vehicleEntityId, healAmount);
        },
        onVehicleGrappleNetwork: (vehicleEntityId, x, y, z, yaw, climbAlt, climbAng) => {
          mpRef.current?.sendVehicleGrapple(vehicleEntityId, x, y, z, yaw, climbAlt, climbAng);
        },
        onVehicleSpecialNetwork: (vehicleEntityId, vehicleId) => {
          mpRef.current?.sendVehicleSpecial(vehicleEntityId, vehicleId);
        },
        onEnemyDamageNetwork: (enemyId, damage) => {
          mpRef.current?.sendEnemyDamage(enemyId, damage);
        },
        onSeatClaimNetwork: (vehicleEntityId, seatIndex) => {
          mpRef.current?.claimSeat(vehicleEntityId, seatIndex);
        },
        onVehicleExitNetwork: () => {
          mpRef.current?.exitVehicle();
        },
        onVehicleBoardNetwork: (vehicleEntityId) => {
          mpRef.current?.boardVehicle(vehicleEntityId);
        },
        onRescuePlayerNetwork: (targetId) => {
          mpRef.current?.sendRescuePlayer(targetId, refs.current.playerName || 'Operative');
        },
      },
      refs.current.selectedBossId
    );
    engineRef.current = engine;
    engine.setGraphicsQuality(loadGraphicsQuality());

    const params = new URLSearchParams(window.location.search);
    const initialBoss = refs.current.selectedBossId;
    const inviteRoomCode = params.get('room');
    if (inviteRoomCode) {
      setScreen('hq');
      setActiveStation('lobby');
      engine.enterHeadquarters(refs.current.selectedVehicleId, initialBoss);
      mp.joinRoom(inviteRoomCode, {
        name: refs.current.playerName || 'Operative',
        vehicleId: refs.current.selectedVehicleId,
        appearance: refs.current.progression.characterAppearance,
        cosmetics: refs.current.progression.selectedCosmetics,
        upgrades: refs.current.progression.upgrades,
      });
    } else if (params.get('autostart') === '1') {
      refs.current.startMission(initialBoss, 'titan_breaker', 1);
    }

    const onOpenStation = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as HqStationId;
      setActiveStation(detail);
    };
    window.addEventListener('colossal:open_station', onOpenStation);

    return () => {
      window.removeEventListener('colossal:open_station', onOpenStation);
      if (seatNoticeTimerRef.current !== null) clearTimeout(seatNoticeTimerRef.current);
      engine.dispose();
      mp.dispose();
    };
  }, []);

  // Global Pause & Mute hotkeys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') {
        setMuted((prev) => {
          const next = !prev;
          soundEngine.setMuted(next);
          return next;
        });
      }
      if ((e.code === 'Escape' || e.code === 'KeyP') && (screen === 'playing' || screen === 'paused')) {
        e.preventDefault();
        if (screen === 'playing') {
          engineRef.current?.setPaused(true);
          setScreen('paused');
        } else {
          engineRef.current?.setPaused(false);
          setScreen('playing');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen]);

  const handleDeploy = () => {
    if (room) {
      if (room.hostId === mpRef.current?.playerId) {
        mpRef.current.startMission();
      } else {
        flashSeatNotice('Only the Squad Host can deploy the mission.');
      }
      return;
    }
    startMission(selectedBossId, selectedVehicleId, squadCount);
  };

  const handlePurchaseUpgrade = (key: UpgradeKey) => {
    const cur = progression.upgrades[key] || 0;
    const cost = getUpgradeCost(cur);
    if (cur >= 5 || progression.credits < cost) return;
    setProgression((prev) => ({
      ...prev,
      credits: prev.credits - cost,
      upgrades: {
        ...prev.upgrades,
        [key]: cur + 1,
      },
    }));
  };

  const handleSelectCosmetic = (slot: 'vehicleSkin' | 'playerSkin' | 'weaponSkin', value: string) => {
    setProgression((prev) => ({
      ...prev,
      selectedCosmetics: {
        ...prev.selectedCosmetics,
        [slot]: value,
      },
    }));
  };

  const handleNextBoss = () => {
    const idx = BOSSES.findIndex((b) => b.id === selectedBossId);
    const nextBoss = BOSSES[(idx + 1) % BOSSES.length];
    setSelectedBossId(nextBoss.id);
    if (room && room.hostId === mpRef.current?.playerId) {
      mpRef.current.selectBoss(nextBoss.id);
      mpRef.current.startMission();
    } else {
      startMission(nextBoss.id, selectedVehicleId, room ? room.players.length : squadCount);
    }
  };

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#090b0f]">
      {/* Dedicated isolated Three.js mount container */}
      <div
        ref={canvasHostRef}
        data-testid="game-canvas-host"
        className="absolute inset-0 w-full h-full"
      />

      {screen === 'title' && (
        <TitleScreen
          onEnterHq={enterHq}
          onQuickDeploy={() => startMission(selectedBossId, selectedVehicleId, squadCount)}
          onCustomize={() => openCustomize('title')}
          level={progression.level}
          defeatedCount={progression.defeatedBosses.length}
        />
      )}

      {screen === 'customize' && (
        <CharacterCustomizerOverlay
          appearance={progression.characterAppearance}
          onChangeAppearance={handleUpdateAppearance}
          onRotate={(deltaYaw) => engineRef.current?.rotateCustomizePreview(deltaYaw)}
          onToggleZoom={(closeUp) => engineRef.current?.setCustomizeZoom(closeUp)}
          onDeploy={handleDeploy}
          onBack={() => {
            if (customizeReturnTo === 'hq') {
              enterHq();
            } else {
              setScreen('title');
              engineRef.current?.startTitleVista(selectedBossId);
            }
          }}
          backLabel={customizeReturnTo === 'hq' ? 'Back to HQ' : 'Back to Title'}
        />
      )}

      {screen === 'hq' && (
        <HeadquartersOverlay
          activeStation={activeStation}
          nearbyStation={nearbyStation}
          onSelectStation={setActiveStation}
          selectedVehicleId={selectedVehicleId}
          onSelectVehicle={(id) => {
            setSelectedVehicleId(id);
            engineRef.current?.refreshHqShowcaseVehicle(id);
            if (room) {
              mpRef.current?.spawnOrChangeOwnVehicle(id, progression.selectedCosmetics.vehicleSkin);
            }
          }}
          selectedBossId={selectedBossId}
          onSelectBoss={(id) => {
            setSelectedBossId(id);
            if (room && room.hostId === mpRef.current?.playerId) {
              mpRef.current.selectBoss(id);
            }
          }}
          progression={progression}
          onPurchaseUpgrade={handlePurchaseUpgrade}
          onSelectCosmetic={handleSelectCosmetic}
          squadCount={squadCount}
          onChangeSquadCount={(n) => {
            setSquadCount(n);
            engineRef.current?.updateSquadCount(n);
          }}
          room={room}
          localPlayerId={mpRef.current?.playerId || ''}
          signalingStatus={signalingStatus}
          joiningRoomCode={joiningRoomCode}
          playerName={playerName}
          onChangePlayerName={setPlayerName}
          onCreateRoom={() => mpRef.current?.createRoom(buildLocalProfile(), selectedBossId)}
          onJoinRoom={(code) => {
            setJoiningRoomCode(code.trim().toUpperCase() || null);
            mpRef.current?.joinRoom(code, buildLocalProfile());
          }}
          onLeaveRoom={() => {
            setJoiningRoomCode(null);
            mpRef.current?.leaveRoom();
          }}
          onToggleRoomLock={(locked) => mpRef.current?.setRoomLocked(locked)}
          onKickPeer={(peerId) => mpRef.current?.kickPeer(peerId)}
          onClaimSeat={(vehicleEntityId, seatIndex) => mpRef.current?.claimSeat(vehicleEntityId, seatIndex)}
          onSpawnOwnVehicle={() =>
            mpRef.current?.spawnOrChangeOwnVehicle(selectedVehicleId, progression.selectedCosmetics.vehicleSkin)
          }
          roomError={roomError}
          seatNotice={seatNotice}
          onDeploy={handleDeploy}
          onOpenCustomize={() => openCustomize('hq')}
          onReturnTitle={() => {
            setScreen('title');
            engineRef.current?.startTitleVista(selectedBossId);
          }}
        />
      )}

      {(screen === 'playing' || screen === 'paused') && (
        <MissionHud
          hud={hud}
          bossId={selectedBossId}
          vehicleId={selectedVehicleId}
          appearance={progression.characterAppearance}
          muted={muted}
          onToggleMute={() => {
            const next = !muted;
            setMuted(next);
            soundEngine.setMuted(next);
          }}
          onPause={() => {
            engineRef.current?.setPaused(true);
            setScreen('paused');
          }}
          onSwitchRole={(idx) => engineRef.current?.switchRole(idx)}
          onReload={() => engineRef.current?.triggerReload()}
          onRepair={() => engineRef.current?.triggerRepair()}
          onToggleVehicle={() => engineRef.current?.toggleVehicleExit()}
          radioFeed={radioFeed}
          onSendRadio={(text) => {
            if (room) {
              mpRef.current?.sendRadio(playerName, text, 'info');
            } else {
              setRadioFeed((prev) => [
                ...prev.slice(-5),
                { id: `${Date.now()}`, sender: playerName, text, tone: 'info', timestamp: Date.now() },
              ]);
            }
          }}
          migratingReason={migratingReason}
          seatNotice={seatNotice}
        />
      )}

      {screen === 'paused' && (
        <PauseModal
          graphicsQuality={graphicsQuality}
          onChangeGraphicsQuality={(q) => {
            setGraphicsQuality(q);
            engineRef.current?.setGraphicsQuality(q);
            try {
              localStorage.setItem(QUALITY_KEY, q);
            } catch {
              // Ignore storage quota errors
            }
          }}
          onResume={() => {
            engineRef.current?.setPaused(false);
            setScreen('playing');
          }}
          onRestart={() => {
            if (room && room.hostId === mpRef.current?.playerId) {
              mpRef.current.startMission();
            } else {
              startMission(selectedBossId, selectedVehicleId, room ? room.players.length : squadCount);
            }
          }}
          onReturnHq={() => {
            if (room && room.hostId === mpRef.current?.playerId) {
              mpRef.current.returnToHq();
            }
            enterHq();
          }}
        />
      )}

      {screen === 'gameover' && outcomeData && (
        <OutcomeModal
          victory={outcomeData.victory}
          bossId={selectedBossId}
          snapshot={outcomeData.snapshot}
          xpEarned={outcomeData.xpEarned}
          creditsEarned={outcomeData.creditsEarned}
          unlockedSkins={outcomeData.unlockedSkins}
          unlockedTrophy={outcomeData.unlockedTrophy}
          onRetry={() => {
            if (room && room.hostId === mpRef.current?.playerId) {
              mpRef.current.startMission();
            } else {
              startMission(selectedBossId, selectedVehicleId, room ? room.players.length : squadCount);
            }
          }}
          onNextBoss={handleNextBoss}
          onReturnHq={() => {
            if (room && room.hostId === mpRef.current?.playerId) {
              mpRef.current.returnToHq();
            }
            enterHq();
          }}
        />
      )}
    </main>
  );
}
