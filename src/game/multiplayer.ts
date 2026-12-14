import type { BossId, CrewRole, MissionPhase, RadioMessage, RoomState, VehicleId } from '../types/game';

export interface MultiplayerHandlers {
  onRoomState: (room: RoomState) => void;
  onMissionLaunched: (room: RoomState) => void;
  onBossSync: (bossHp: number, bossArmor: number, skullArmor: number, phase: MissionPhase) => void;
  onPuzzleSync: (nodesActivated: Record<string, boolean>, charge: number, phase: MissionPhase) => void;
  onRadioMessage: (msg: RadioMessage) => void;
  onError: (err: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private handlers: MultiplayerHandlers;
  public readonly playerId: string;
  private reconnectTimer: number | null = null;
  private disposed = false;

  constructor(handlers: MultiplayerHandlers) {
    this.handlers = handlers;
    this.playerId = `op_${Math.random().toString(36).slice(2, 9)}`;
    this.connect();
  }

  private connect() {
    if (this.disposed || typeof window === 'undefined') return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          switch (msg.type) {
            case 'room:state':
              this.handlers.onRoomState(msg.room);
              break;
            case 'mission:launched':
              this.handlers.onMissionLaunched(msg.room);
              break;
            case 'boss:sync':
              this.handlers.onBossSync(msg.bossHp, msg.bossArmor, msg.skullArmor, msg.phase);
              break;
            case 'puzzle:sync':
              this.handlers.onPuzzleSync(msg.puzzleNodesActivated, msg.puzzleCharge, msg.phase);
              break;
            case 'radio:message':
              this.handlers.onRadioMessage({
                id: `${Date.now()}_${Math.random()}`,
                sender: msg.sender,
                text: msg.text,
                tone: msg.tone,
                timestamp: Date.now(),
              });
              break;
            case 'room:error':
              this.handlers.onError(msg.message);
              break;
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 3000);
        }
      };
    } catch {
      // Offline / solo fallback remains operational
    }
  }

  private send(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public createRoom(name: string, vehicleId: VehicleId, crewRole: CrewRole, bossId: BossId, skinColor: string) {
    this.send({ type: 'room:create', playerId: this.playerId, name, vehicleId, crewRole, bossId, skinColor });
  }

  public joinRoom(code: string, name: string, vehicleId: VehicleId, crewRole: CrewRole, skinColor: string) {
    this.send({ type: 'room:join', code, playerId: this.playerId, name, vehicleId, crewRole, skinColor });
  }

  public selectBoss(bossId: BossId, bossMaxHp: number, bossMaxArmor: number, skullMaxArmor: number) {
    this.send({ type: 'room:select_boss', bossId, bossMaxHp, bossMaxArmor, skullMaxArmor });
  }

  public startMission(bossMaxHp: number, bossMaxArmor: number, skullMaxArmor: number) {
    this.send({ type: 'mission:start', bossMaxHp, bossMaxArmor, skullMaxArmor });
  }

  public sendPlayerUpdate(data: Record<string, unknown>) {
    this.send({ type: 'player:update', ...data });
  }

  public sendBossDamage(armorDamage: number, hpDamage: number, skullDamage: number, phase: MissionPhase) {
    this.send({ type: 'boss:damage', armorDamage, hpDamage, skullDamage, phase });
  }

  public sendPuzzleInteract(nodeId: string, activated: boolean, charge: number, phase: MissionPhase) {
    this.send({ type: 'puzzle:interact', nodeId, activated, charge, phase });
  }

  public sendRadio(sender: string, text: string, tone: 'info' | 'alert' | 'critical' = 'info') {
    this.send({ type: 'radio:ping', sender, text, tone });
  }

  public dispose() {
    this.disposed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }
}
