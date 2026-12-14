import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterCustomizerOverlay } from './components/CharacterCustomizerOverlay';
import { HeadquartersOverlay, type HqStationId } from './components/HeadquartersOverlay';
import { MissionHud } from './components/MissionHud';
import { OutcomeModal, PauseModal } from './components/StatusModals';
import { TitleScreen } from './components/TitleScreen';
import { soundEngine } from './game/audio';
import { BOSSES, DEFAULT_PROGRESSION, getBossById } from './game/data';
import { ColossalEngine, type GraphicsQuality } from './game/engine';
import { MultiplayerClient } from './game/multiplayer';
import {
  calculateMissionRewards,
  getBossScaledStats,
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
  const mpRef = useRef<MultiplayerClient | null>(null);

  const [screen, setScreen] = useState<GameScreenState>('title');
  const [customizeReturnTo, setCustomizeReturnTo] = useState<'title' | 'hq'>('title');
  const [progression, setProgression] = useState<ProgressionData>(loadProgression);
  const [selectedBossId, setSelectedBossId] = useState<BossId>(() => {
    const requested = new URLSearchParams(window.location.search).get('boss');
    return requested && BOSSES.some((b) => b.id === requested) ? (requested as BossId) : 'devourer';
  });
  const [selectedVehicleId, setSelectedVehicleId] = useState<VehicleId>('titan_breaker');
  const [squadCount, setSquadCount] = useState(1);
  const [playerName, setPlayerName] = useState('Operative-1');

  const [activeStation, setActiveStation] = useState<HqStationId>(null);
  const [nearbyStation, setNearbyStation] = useState<string | null>(null);

  const [hud, setHud] = useState<MissionHudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(loadGraphicsQuality);
  const [radioFeed, setRadioFeed] = useState<RadioMessage[]>([]);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [outcomeData, setOutcomeData] = useState<{
    victory: boolean;
    snapshot: MissionHudSnapshot;
    xpEarned: number;
    creditsEarned: number;
    unlockedSkins: string[];
    unlockedTrophy: string | null;
  } | null>(null);

  // Sync document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  // Persist progression locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progression));
    } catch {
      // Ignore storage quota errors
    }
    engineRef.current?.updateProgression(progression);
  }, [progression]);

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
    room,
    startMission,
  });
  refs.current = {
    progression,
    selectedBossId,
    selectedVehicleId,
    squadCount,
    room,
    startMission,
  };

  // Mount Three.js engine & WebSocket multiplayer once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const mp = new MultiplayerClient({
      onRoomState: (r) => {
        setRoom(r);
        setRoomError(null);
        setSelectedBossId(r.bossId);
        engineRef.current?.updateSquadCount(r.players.length);
        engineRef.current?.syncRemotePlayers(r.players, mp.playerId);
      },
      onMissionLaunched: (r) => {
        setRoom(r);
        refs.current.startMission(r.bossId, refs.current.selectedVehicleId, r.players.length);
      },
      onBossSync: (bossHp, bossArmor, skullArmor, phase) => {
        engineRef.current?.applyNetworkBossSync(bossHp, bossArmor, skullArmor, phase);
      },
      onPuzzleSync: (nodesActivated, charge) => {
        engineRef.current?.applyNetworkPuzzleSync(nodesActivated, charge);
      },
      onRadioMessage: (msg) => {
        setRadioFeed((prev) => [...prev.slice(-5), msg]);
      },
      onError: (err) => setRoomError(err),
    });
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
        onPlayerSyncNetwork: (state) => {
          mpRef.current?.sendPlayerUpdate(state);
        },
      },
      refs.current.selectedBossId
    );
    engineRef.current = engine;
    engine.setGraphicsQuality(loadGraphicsQuality());

    const params = new URLSearchParams(window.location.search);
    const initialBoss = refs.current.selectedBossId;
    if (params.get('autostart') === '1') {
      refs.current.startMission(initialBoss, 'titan_breaker', 1);
    }

    const onOpenStation = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as HqStationId;
      setActiveStation(detail);
    };
    window.addEventListener('colossal:open_station', onOpenStation);

    return () => {
      window.removeEventListener('colossal:open_station', onOpenStation);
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
    const effectiveCount = room ? room.players.length : squadCount;
    if (room && room.hostId === mpRef.current?.playerId) {
      const scaled = getBossScaledStats(selectedBossId, effectiveCount);
      mpRef.current.startMission(scaled.maxHp, scaled.armorHp, scaled.skullArmorHp);
    }
    startMission(selectedBossId, selectedVehicleId, effectiveCount);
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
    startMission(nextBoss.id, selectedVehicleId, room ? room.players.length : squadCount);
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
          }}
          selectedBossId={selectedBossId}
          onSelectBoss={(id) => {
            setSelectedBossId(id);
            if (room && room.hostId === mpRef.current?.playerId) {
              const scaled = getBossScaledStats(id, room.players.length);
              mpRef.current.selectBoss(id, scaled.maxHp, scaled.armorHp, scaled.skullArmorHp);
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
          playerName={playerName}
          onChangePlayerName={setPlayerName}
          onCreateRoom={() =>
            mpRef.current?.createRoom(playerName || 'Operative-1', selectedVehicleId, 'Driver', selectedBossId, '#b91c1c')
          }
          onJoinRoom={(code) =>
            mpRef.current?.joinRoom(code, playerName || 'Operative', selectedVehicleId, 'Main Gunner', '#d97706')
          }
          roomError={roomError}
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
          onRestart={() => startMission(selectedBossId, selectedVehicleId, room ? room.players.length : squadCount)}
          onReturnHq={enterHq}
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
          onRetry={() => startMission(selectedBossId, selectedVehicleId, room ? room.players.length : squadCount)}
          onNextBoss={handleNextBoss}
          onReturnHq={enterHq}
        />
      )}
    </main>
  );
}
