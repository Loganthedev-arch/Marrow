import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  MAX_SIGNALING_PAYLOAD_BYTES,
  SignalingRoomManager,
  type SignalingSocket,
} from './src/server/signalingCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function wrapWebSocket(ws: WebSocket): SignalingSocket {
  return {
    send(payload: string) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    },
    close(code?: number, reason?: string) {
      ws.close(code, reason);
    },
    isOpen() {
      return ws.readyState === WebSocket.OPEN;
    },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const signaling = new SignalingRoomManager();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'p2p-signaling-only',
      rooms: signaling.rooms.size,
    });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const summary = signaling.getRoomSummary(req.params.code);
    if (!summary) {
      res.status(404).json({ ok: false, error: 'Room not found' });
      return;
    }
    res.json({ ok: true, room: summary });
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
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: MAX_SIGNALING_PAYLOAD_BYTES,
  });

  // Periodic room reaper & reconnect/host-migration grace sweep
  const sweepTimer = setInterval(() => {
    signaling.sweep();
  }, 2000);
  sweepTimer.unref();

  wss.on('connection', (ws, req) => {
    const clientIp =
      (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      'unknown';
    const adapter = wrapWebSocket(ws);

    ws.on('message', (data) => {
      signaling.handleMessage(adapter, String(data), clientIp);
    });

    ws.on('close', () => {
      signaling.handleDisconnect(adapter);
    });

    ws.on('error', () => {
      signaling.handleDisconnect(adapter);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`COLOSSAL: TITANFALL P2P signaling server listening on http://localhost:${PORT}`);
  });
}

startServer();
