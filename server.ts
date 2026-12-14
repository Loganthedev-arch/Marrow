import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import type { BossId, CrewRole, MissionPhase, RemotePlayerState, VehicleId } from './src/types/game.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS_PER_ROOM = 10;

interface ServerRoom {
  code: string;
  hostId: string;
  bossId: BossId;
  inMission: boolean;
  players: Map<string, RemotePlayerState>;
  sockets: Map<string, WebSocket>;
  bossHp: number;
  bossMaxHp: number;
  bossArmor: number;
  bossMaxArmor: number;
  skullArmor: number;
  skullMaxArmor: number;
  phase: MissionPhase;
  puzzleNodesActivated: Record<string, boolean>;
  puzzleCharge: number;
}

const rooms = new Map<string, ServerRoom>();

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? makeRoomCode() : code;
}

function serializeRoom(room: ServerRoom) {
  return {
    code: room.code,
    hostId: room.hostId,
    bossId: room.bossId,
    inMission: room.inMission,
    players: Array.from(room.players.values()),
    bossHp: room.bossHp,
    bossMaxHp: room.bossMaxHp,
    bossArmor: room.bossArmor,
    bossMaxArmor: room.bossMaxArmor,
    skullArmor: room.skullArmor,
    skullMaxArmor: room.skullMaxArmor,
    phase: room.phase,
    puzzleNodesActivated: room.puzzleNodesActivated,
    puzzleCharge: room.puzzleCharge,
  };
}

function broadcastRoom(room: ServerRoom, payload: unknown, excludeId?: string) {
  const raw = JSON.stringify(payload);
  for (const [pid, ws] of room.sockets.entries()) {
    if (excludeId && pid === excludeId) continue;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let currentRoomCode: string | null = null;
    let currentPlayerId: string | null = null;

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        switch (msg.type) {
          case 'room:create': {
            const code = makeRoomCode();
            const playerId = String(msg.playerId || `p_${Date.now()}`);
            currentRoomCode = code;
            currentPlayerId = playerId;

            const player: RemotePlayerState = {
              id: playerId,
              name: String(msg.name || 'Operative-1').slice(0, 20),
              vehicleId: (msg.vehicleId || 'titan_breaker') as VehicleId,
              crewRole: (msg.crewRole || 'Driver') as CrewRole,
              x: 0,
              y: 0,
              z: 140,
              yaw: 0,
              onFoot: false,
              climbHeight: 0,
              hp: 100,
              maxHp: 100,
              downed: false,
              ready: true,
              skinColor: String(msg.skinColor || '#f59e0b'),
            };

            const room: ServerRoom = {
              code,
              hostId: playerId,
              bossId: (msg.bossId || 'devourer') as BossId,
              inMission: false,
              players: new Map([[playerId, player]]),
              sockets: new Map([[playerId, ws]]),
              bossHp: 12000,
              bossMaxHp: 12000,
              bossArmor: 4500,
              bossMaxArmor: 4500,
              skullArmor: 2000,
              skullMaxArmor: 2000,
              phase: 'ground_assault',
              puzzleNodesActivated: {},
              puzzleCharge: 0,
            };
            rooms.set(code, room);
            ws.send(JSON.stringify({ type: 'room:state', room: serializeRoom(room) }));
            break;
          }

          case 'room:join': {
            const code = String(msg.code || '').trim().toUpperCase();
            const room = rooms.get(code);
            if (!room) {
              ws.send(JSON.stringify({ type: 'room:error', message: `Squad room ${code} not found.` }));
              return;
            }
            if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
              ws.send(JSON.stringify({ type: 'room:error', message: 'Squad is full (10/10 operatives).' }));
              return;
            }
            const playerId = String(msg.playerId || `p_${Date.now()}`);
            currentRoomCode = code;
            currentPlayerId = playerId;

            const player: RemotePlayerState = {
              id: playerId,
              name: String(msg.name || `Operative-${room.players.size + 1}`).slice(0, 20),
              vehicleId: (msg.vehicleId || 'storm_crawler') as VehicleId,
              crewRole: (msg.crewRole || 'Main Gunner') as CrewRole,
              x: (room.players.size - 1) * 14,
              y: 0,
              z: 145,
              yaw: 0,
              onFoot: false,
              climbHeight: 0,
              hp: 100,
              maxHp: 100,
              downed: false,
              ready: true,
              skinColor: String(msg.skinColor || '#38bdf8'),
            };
            room.players.set(playerId, player);
            room.sockets.set(playerId, ws);
            broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
            break;
          }

          case 'room:select_boss': {
            if (!currentRoomCode || !currentPlayerId) return;
            const room = rooms.get(currentRoomCode);
            if (!room || room.hostId !== currentPlayerId) return;
            room.bossId = msg.bossId as BossId;
            room.bossMaxHp = Number(msg.bossMaxHp) || 12000;
            room.bossHp = room.bossMaxHp;
            room.bossMaxArmor = Number(msg.bossMaxArmor) || 4500;
            room.bossArmor = room.bossMaxArmor;
            room.skullMaxArmor = Number(msg.skullMaxArmor) || 2000;
            room.skullArmor = room.skullMaxArmor;
            broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
            break;
          }

          case 'mission:start': {
            if (!currentRoomCode || !currentPlayerId) return;
            const room = rooms.get(currentRoomCode);
            if (!room || room.hostId !== currentPlayerId) return;
            room.inMission = true;
            room.phase = 'ground_assault';
            room.puzzleNodesActivated = {};
            room.puzzleCharge = 0;
            room.bossMaxHp = Number(msg.bossMaxHp) || room.bossMaxHp;
            room.bossHp = room.bossMaxHp;
            room.bossMaxArmor = Number(msg.bossMaxArmor) || room.bossMaxArmor;
            room.bossArmor = room.bossMaxArmor;
            room.skullMaxArmor = Number(msg.skullMaxArmor) || room.skullMaxArmor;
            room.skullArmor = room.skullMaxArmor;
            broadcastRoom(room, { type: 'mission:launched', room: serializeRoom(room) });
            break;
          }

          case 'player:update': {
            if (!currentRoomCode || !currentPlayerId) return;
            const room = rooms.get(currentRoomCode);
            if (!room) return;
            const p = room.players.get(currentPlayerId);
            if (!p) return;
            if (msg.vehicleId) p.vehicleId = msg.vehicleId;
            if (msg.crewRole) p.crewRole = msg.crewRole;
            if (typeof msg.x === 'number') p.x = msg.x;
            if (typeof msg.y === 'number') p.y = msg.y;
            if (typeof msg.z === 'number') p.z = msg.z;
            if (typeof msg.yaw === 'number') p.yaw = msg.yaw;
            if (typeof msg.onFoot === 'boolean') p.onFoot = msg.onFoot;
            if (typeof msg.climbHeight === 'number') p.climbHeight = msg.climbHeight;
            if (typeof msg.hp === 'number') p.hp = msg.hp;
            if (typeof msg.downed === 'boolean') p.downed = msg.downed;
            if (typeof msg.ready === 'boolean') p.ready = msg.ready;
            broadcastRoom(room, { type: 'player:delta', player: p }, currentPlayerId);
            break;
          }

          case 'boss:damage': {
            if (!currentRoomCode) return;
            const room = rooms.get(currentRoomCode);
            if (!room) return;
            const dmgArmor = Math.max(0, Number(msg.armorDamage) || 0);
            const dmgHp = Math.max(0, Number(msg.hpDamage) || 0);
            const dmgSkull = Math.max(0, Number(msg.skullDamage) || 0);
            room.bossArmor = Math.max(0, room.bossArmor - dmgArmor);
            room.bossHp = Math.max(0, room.bossHp - dmgHp);
            room.skullArmor = Math.max(0, room.skullArmor - dmgSkull);
            if (msg.phase) room.phase = msg.phase;
            broadcastRoom(room, {
              type: 'boss:sync',
              bossHp: room.bossHp,
              bossArmor: room.bossArmor,
              skullArmor: room.skullArmor,
              phase: room.phase,
            });
            break;
          }

          case 'puzzle:interact': {
            if (!currentRoomCode) return;
            const room = rooms.get(currentRoomCode);
            if (!room) return;
            if (msg.nodeId) {
              room.puzzleNodesActivated[String(msg.nodeId)] = Boolean(msg.activated);
            }
            if (typeof msg.charge === 'number') {
              room.puzzleCharge = Math.max(room.puzzleCharge, msg.charge);
            }
            if (msg.phase) {
              room.phase = msg.phase;
            }
            broadcastRoom(room, {
              type: 'puzzle:sync',
              puzzleNodesActivated: room.puzzleNodesActivated,
              puzzleCharge: room.puzzleCharge,
              phase: room.phase,
            });
            break;
          }

          case 'radio:ping': {
            if (!currentRoomCode) return;
            const room = rooms.get(currentRoomCode);
            if (!room) return;
            broadcastRoom(room, {
              type: 'radio:message',
              sender: String(msg.sender || 'Squad'),
              text: String(msg.text || ''),
              tone: msg.tone || 'info',
            });
            break;
          }

          case 'rescue:player': {
            if (!currentRoomCode) return;
            const room = rooms.get(currentRoomCode);
            if (!room) return;
            const target = room.players.get(String(msg.targetId));
            if (target) {
              target.downed = false;
              target.hp = Math.max(40, target.hp);
              broadcastRoom(room, { type: 'player:rescued', targetId: target.id, rescuer: msg.rescuer });
            }
            break;
          }
        }
      } catch {
        // Ignore malformed socket payloads
      }
    });

    ws.on('close', () => {
      if (currentRoomCode && currentPlayerId) {
        const room = rooms.get(currentRoomCode);
        if (room) {
          room.players.delete(currentPlayerId);
          room.sockets.delete(currentPlayerId);
          if (room.players.size === 0) {
            rooms.delete(currentRoomCode);
          } else {
            if (room.hostId === currentPlayerId) {
              room.hostId = Array.from(room.players.keys())[0];
            }
            broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
          }
        }
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`COLOSSAL: TITANFALL server listening on http://localhost:${PORT}`);
  });
}

startServer();
